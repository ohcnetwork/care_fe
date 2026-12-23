import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  facilityDay,
  readPatient,
} from "tests/helper/appointments";
import { createLocation } from "tests/helper/locations";
import { createTestPatient } from "tests/helper/patient";
import { patientHomePath } from "tests/helper/patientHome";
import {
  expectTokenLabel,
  patientTokenCard,
  queueColumn,
  readTokenNow,
  tokenCard,
  tokenNumber,
} from "tests/helper/queueBoard";
import {
  createHealthcareService,
  ensureTokenCategory,
  type generateToken,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

type TokenRead = Awaited<ReturnType<typeof generateToken>>;
type TokenCategoryRead = Awaited<ReturnType<typeof ensureTokenCategory>>;

// Generate Token on Patient Home for a healthcare service and a location,
// as Staff, with the deployment flag that offers it turned on.
test.use({
  storageState: "tests/.auth/staff.json",
  timezoneId: FACILITY_TIME_ZONE,
  // page.route() can't intercept requests a service worker answers.
  serviceWorkers: "block",
});

/**
 * Turns on REACT_ENABLE_TOKEN_GENERATION_IN_PATIENT_HOME (off by default)
 * through runtime-env.js, keeping the deployment's other values.
 */
async function enableTokenGeneration(page: Page) {
  await page.route("**/runtime-env.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      contentType: "text/javascript",
      body: `${await response.text()}
window.__CARE_RUNTIME_ENV__ = Object.assign({}, window.__CARE_RUNTIME_ENV__, {
  REACT_ENABLE_TOKEN_GENERATION_IN_PATIENT_HOME: "true",
});`,
    });
  });
}

const RESOURCES = [
  {
    type: "healthcare_service",
    label: "Healthcare Service",
    slug: "services",
    create: async (request: Parameters<typeof createHealthcareService>[0]) =>
      createHealthcareService(request, getFacilityId(), {
        name: `Token clinic ${faker.string.alphanumeric(8)}`,
        internalType: "scheduling",
      }),
    pick: async (
      page: Page,
      sheet: ReturnType<Page["getByRole"]>,
      name: string,
    ) => {
      await sheet
        .getByRole("combobox", { name: "Select Healthcare Service" })
        .click();
      await page.getByRole("option", { name: new RegExp(name) }).click();
    },
  },
  {
    type: "location",
    label: "Location",
    slug: "locations",
    create: async (request: Parameters<typeof createLocation>[0]) =>
      createLocation(request, getFacilityId(), {
        name: `Token room ${faker.string.alphanumeric(8)}`,
      }),
    pick: async (
      page: Page,
      sheet: ReturnType<Page["getByRole"]>,
      name: string,
    ) => {
      await sheet.getByRole("combobox", { name: "Select Location" }).click();
      await page.getByRole("combobox", { name: "Search locations" }).fill(name);
      await page.getByRole("option", { name }).click();
    },
  },
] as const;

for (const resource of RESOURCES) {
  test(`creates a token for a ${resource.label.toLowerCase()} and the patient waits in its primary queue`, async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const created = await resource.create(request);
    await ensureTokenCategory(request, resource.type);
    const patientId = await createTestPatient(`Token ${resource.label}`);
    const patient = await readPatient(request, patientId);
    await enableTokenGeneration(page);

    await page.goto(patientHomePath(facilityId, { id: patientId, ...patient }));
    await expect(
      page.getByRole("heading", { name: patient.name, exact: true }),
    ).toBeVisible();
    // The sheet loads the categories of its resource type as it opens
    // (Practitioner first) and again when another type is chosen.
    const categories = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        response.url().includes("/token/category/") &&
        response.url().includes(`resource_type=${resource.type}`),
    );
    await page.getByRole("button", { name: /Generate Token/ }).click();
    const sheet = page.getByRole("dialog", { name: "Create Token" });
    await expect(sheet).toBeVisible();

    let token: TokenRead;

    await test.step(`Choose ${resource.label} and the resource, keeping the category`, async () => {
      await sheet
        .getByRole("button", { name: new RegExp(`^${resource.label}`) })
        .click();
      const { results } = (await (await categories).json()) as {
        results: TokenCategoryRead[];
      };
      const preselected =
        results.find((category) => category.default) ?? results[0];
      await expect(
        sheet.getByRole("radio", {
          name: `${preselected.name} (${preselected.shorthand})`,
          exact: true,
        }),
      ).toBeChecked();
      await resource.pick(page, sheet, created.name);
      const createButton = sheet.getByRole("button", { name: /^Create Token/ });
      await expect(createButton).toBeEnabled();
      const generated = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().includes("/token/queue/generate_token/"),
      );
      await createButton.click();
      const response = await generated;
      expect(response.ok(), await response.text()).toBe(true);
      token = (await response.json()) as TokenRead;
      expect(token.category.id).toBe(preselected.id);
      expect(token.queue.date).toBe(facilityDay());
      expect(token.queue.is_primary).toBe(true);
      const saved = (await readTokenNow(
        request,
        token,
        facilityId,
      )) as TokenRead & {
        resource_type: string;
        resource: { id: string };
      };
      expect(saved.resource_type).toBe(resource.type);
      expect(saved.resource.id).toBe(created.id);
      expect(saved.patient?.id).toBe(patientId);
      await expectToast(page, "Token created successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("Queue board on the token card opens the resource's primary queue of today", async () => {
      const number = tokenNumber(token);
      const card = patientTokenCard(page, number);
      await card.getByText(number, { exact: true }).click();
      await card.getByRole("link", { name: "Queue board" }).click();
      await expect(page).toHaveURL(
        new RegExp(
          `/facility/${facilityId}/${resource.slug}/${created.id}/queues/${token.queue.id}/ongoing`,
        ),
      );
      await expect(page.getByText("Primary", { exact: true })).toBeVisible();
      await expectTokenLabel(
        tokenCard(queueColumn(page, "Waiting"), patient.name),
        "Waiting",
        number,
      );
    });
  });
}
