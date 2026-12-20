import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { format, parseISO } from "date-fns";

import type { TokenRead } from "@/types/tokens/token/token";
import type { TokenCategoryRead } from "@/types/tokens/tokenCategory/tokenCategory";

import {
  createPractitioner,
  FACILITY_TIME_ZONE,
  facilityDay,
  type Practitioner,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import { openPatientHome } from "tests/helper/patientHome";
import {
  createWalkInToken,
  expectTokenLabel,
  patientTokenCard,
  patientTokensCount,
  patientTokensHeading,
  queueColumn,
  tokenCard,
  tokenNumber,
  updateToken,
} from "tests/helper/queueBoard";
import { guardRoute } from "tests/helper/route";
import {
  createHealthcareService,
  createServicePoint,
  createTokenCategory,
  ensureTokenCategory,
  type SchedulableResource,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

// A patient's tokens on Patient Home (flows/scheduling/token/
// view-patient-tokens.mdx) and Generate Token there, without an appointment
// (flows/scheduling/token/create-token.mdx), on the real backend.
test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/** A new scheduling healthcare service and a token category for services. */
async function createServiceWithCategory(
  request: Parameters<typeof createHealthcareService>[0],
) {
  const facilityId = getFacilityId();
  const service = await createHealthcareService(request, facilityId, {
    name: `Token service ${faker.string.alphanumeric(6)}`,
    internalType: "scheduling",
  });
  const category = await createTokenCategory(request, {
    facilityId,
    resourceType: "healthcare_service",
  });
  const resource: SchedulableResource = {
    resourceType: "healthcare_service",
    resourceId: service.id,
  };
  return { service, category, resource };
}

/** Picks a day (`yyyy-MM-dd`) in the token list's date picker. */
async function pickTokenDay(page: Page, day: string) {
  await patientTokensHeading(page)
    .locator("xpath=../..")
    .locator('[data-slot="popover-trigger"]')
    .click();
  await expect(page.getByRole("grid").first()).toBeVisible();
  const label = format(parseISO(day), "PPPP");
  const dayButton = page.getByRole("button", {
    name: new RegExp(`^(Today, )?${label}(, selected)?$`),
  });
  if (!(await dayButton.isVisible())) {
    await page.getByRole("button", { name: "Go to the Next Month" }).click();
  }
  await dayButton.click();
  await expect(page.getByRole("grid")).toHaveCount(0);
}

// Stop route handlers before the page closes. "wait" would hang on a route a
// handler leaves unanswered on purpose, so errors after the test are ignored.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.describe("A patient's tokens", () => {
  test("lists the patient's tokens of a day with their status", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Token list");
    const first = await createServiceWithCategory(request);
    const second = await createServiceWithCategory(request);
    const created = await createWalkInToken(request, first.resource, {
      categoryId: first.category.id,
      patientId,
    });
    const cancelled = await updateToken(
      request,
      await createWalkInToken(request, second.resource, {
        categoryId: second.category.id,
        patientId,
      }),
      { status: "CANCELLED" },
    );
    const recall = await updateToken(
      request,
      await createWalkInToken(request, second.resource, {
        categoryId: second.category.id,
        patientId,
      }),
      { status: "UNFULFILLED" },
    );
    // A category of its own, so its number differs from today's tokens'.
    const tomorrowCategory = await createTokenCategory(request, {
      facilityId,
      resourceType: "healthcare_service",
    });
    const tomorrow = await createWalkInToken(request, first.resource, {
      categoryId: tomorrowCategory.id,
      patientId,
      date: facilityDay(1),
    });

    await openPatientHome(page, facilityId, patientId);

    await test.step("Today's tokens show with their resource and status", async () => {
      await expect(patientTokensHeading(page)).toBeVisible();
      await expect(patientTokensCount(page)).toHaveText("3");
      await expect(
        patientTokensHeading(page)
          .locator("xpath=../..")
          .locator('[data-slot="popover-trigger"]'),
      ).toContainText("Today (");
      const createdCard = patientTokenCard(page, tokenNumber(created));
      await expect(createdCard).toContainText(first.service.name);
      await expect(
        createdCard.getByText("Created", { exact: true }),
      ).toBeVisible();
      const cancelledCard = patientTokenCard(page, tokenNumber(cancelled));
      await expect(cancelledCard).toContainText(second.service.name);
      await expect(
        cancelledCard.getByText("Cancelled", { exact: true }),
      ).toBeVisible();
      await expect(
        patientTokenCard(page, tokenNumber(recall)).getByText(
          "Awaiting Re-Call",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByText(tokenNumber(tomorrow), { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Another day shows that day's tokens", async () => {
      await pickTokenDay(page, facilityDay(1));
      await expect(patientTokensCount(page)).toHaveText("1");
      await expect(
        patientTokenCard(page, tokenNumber(tomorrow)).getByText("Created", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText(tokenNumber(cancelled), { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("A day without tokens says so", async () => {
      await pickTokenDay(page, facilityDay(2));
      await expect(patientTokensCount(page)).toHaveText("0");
      await expect(
        page.getByText("No tokens available", { exact: true }),
      ).toBeVisible();
    });
  });

  test("a token card prints the token and opens its queue board", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Token card");
    const { service, category, resource } =
      await createServiceWithCategory(request);
    const token = await createWalkInToken(request, resource, {
      categoryId: category.id,
      patientId,
    });
    const number = tokenNumber(token);

    await openPatientHome(page, facilityId, patientId);
    const card = patientTokenCard(page, number);
    await card.getByText(number, { exact: true }).click();

    await expect(card.getByText(category.name, { exact: true })).toBeVisible();
    await expect(
      card.getByText(token.queue.date, { exact: true }),
    ).toBeVisible();
    await expect(card.getByText("Token No.", { exact: true })).toBeVisible();

    await test.step("Print prints the token", async () => {
      await page.evaluate(() => {
        const counted = window as Window & { printed?: number };
        counted.printed = 0;
        window.print = () => {
          counted.printed! += 1;
        };
      });
      await card.getByRole("button", { name: /^Print/ }).click();
      expect(
        await page.evaluate(
          () => (window as Window & { printed?: number }).printed,
        ),
      ).toBe(1);
    });

    await test.step("Queue board opens the token's queue", async () => {
      await card.getByRole("link", { name: "Queue board" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/services/${service.id}/queues/${token.queue.id}/ongoing`),
      );
      await expectTokenLabel(
        tokenCard(queueColumn(page, "Waiting"), token.patient!.name),
        "Waiting",
        number,
      );
    });
  });

  test("small screens list the tokens on a Tokens tab", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Token tab");
    const { category, resource } = await createServiceWithCategory(request);
    const token = await createWalkInToken(request, resource, {
      categoryId: category.id,
      patientId,
    });

    await page.setViewportSize({ width: 800, height: 1000 });
    await openPatientHome(page, facilityId, patientId);
    await expect(patientTokensHeading(page)).toHaveCount(0);
    await page.getByRole("tab", { name: "Tokens", exact: true }).click();
    await expect(patientTokensCount(page)).toHaveText("1");
    await expect(
      patientTokenCard(page, tokenNumber(token)).getByText("Created", {
        exact: true,
      }),
    ).toBeVisible();
  });
});

test.describe("Generate Token on Patient Home", () => {
  // page.route() can't intercept requests a service worker answers.
  test.use({ serviceWorkers: "block" });

  let practitioner: Practitioner;

  test.beforeAll(async ({ request }) => {
    practitioner = await createPractitioner();
    // The practitioner picker offers users with a schedule, queue or service
    // point in the facility. A service point adds no queue.
    await createServicePoint(request, {
      resourceType: "practitioner",
      resourceId: practitioner.id,
    });
  });

  /**
   * Sets REACT_ENABLE_TOKEN_GENERATION_IN_PATIENT_HOME (off by default)
   * through runtime-env.js, keeping the deployment's other values.
   */
  async function setTokenGeneration(page: Page, enabled: boolean) {
    await page.route(
      "**/runtime-env.js",
      guardRoute(async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          contentType: "text/javascript",
          body: `${await response.text()}
window.__CARE_RUNTIME_ENV__ = Object.assign({}, window.__CARE_RUNTIME_ENV__, {
  REACT_ENABLE_TOKEN_GENERATION_IN_PATIENT_HOME: "${enabled}",
});`,
        });
      }),
    );
  }

  const generateTokenAction = (page: Page) =>
    page.getByRole("button", { name: /Generate Token/ });

  test("is not offered unless the deployment turns it on", async ({ page }) => {
    const patientId = await createTestPatient("Token off");
    await setTokenGeneration(page, false);
    await openPatientHome(page, getFacilityId(), patientId);
    await expect(
      page.getByRole("button", { name: /Schedule Appointment/ }),
    ).toBeVisible();
    await expect(generateTokenAction(page)).toHaveCount(0);
  });

  test("creates a walk-in token for today in the practitioner's primary queue", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    await ensureTokenCategory(request, "practitioner");
    const patientId = await createTestPatient("Token walk-in");
    await setTokenGeneration(page, true);

    const categories = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        response.url().includes("/token/category/") &&
        response.url().includes("resource_type=practitioner"),
    );
    await openPatientHome(page, facilityId, patientId);
    await generateTokenAction(page).click();
    const sheet = page.getByRole("dialog", { name: "Create Token" });
    await expect(sheet).toBeVisible();

    let preselected: TokenCategoryRead;

    await test.step("The form starts on Practitioner with the default category", async () => {
      await expect(sheet.getByText("Create a new token for")).toBeVisible();
      const { results } = (await (await categories).json()) as {
        results: TokenCategoryRead[];
      };
      // The default category, or the first one when there is no default.
      preselected = results.find((category) => category.default) ?? results[0];
      await expect(
        sheet.getByRole("radio", {
          name: `${preselected.name} (${preselected.shorthand})`,
          exact: true,
        }),
      ).toBeChecked();
      await expect(
        sheet.getByRole("button", { name: /^Create Token/ }),
      ).toBeDisabled();
    });

    let token: TokenRead;

    await test.step("Choosing the practitioner lets the token be created", async () => {
      // The picker starts on the admin's own departments; the new
      // practitioner is in none of them.
      const field = sheet.getByRole("combobox", {
        name: "Select Practitioner",
      });
      await field.click();
      await page.getByRole("button", { name: "My Dept.", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "All Dept.", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await page
        .getByRole("combobox", { name: "Search departments and practitioners" })
        .fill(practitioner.name);
      await page
        .getByRole("option")
        .filter({ hasText: practitioner.name })
        .click();
      await expect(field).toContainText(practitioner.name);
      const createButton = sheet.getByRole("button", { name: /^Create Token/ });
      await expect(createButton).toBeEnabled();
      const generated = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().includes("/token/queue/generate_token/"),
      );
      await createButton.click();
      token = (await (await generated).json()) as TokenRead;
      expect(token.category.id).toBe(preselected.id);
      expect(token.queue.date).toBe(facilityDay());
      await expectToast(page, "Token created successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("The patient's token list shows it as Created", async () => {
      await expect(page).toHaveURL(new RegExp(`token_id=${token.id}`));
      const card = patientTokenCard(page, tokenNumber(token));
      await expect(card).toContainText(practitioner.name);
      await expect(card.getByText("Created", { exact: true })).toBeVisible();
    });

    await test.step("It went in the practitioner's Primary Queue of today", async () => {
      await page.goto(
        `/facility/${facilityId}/queues?${new URLSearchParams({
          date: facilityDay(),
          resource_id: practitioner.id,
        })}`,
      );
      const row = page.getByRole("row").filter({ hasText: "Primary Queue" });
      await expect(row).toHaveCount(1);
      await expect(row.getByText("Primary", { exact: true })).toBeVisible();
    });
  });

  test("a resource type without token categories cannot get a token", async ({
    page,
  }) => {
    const patientId = await createTestPatient("Token no category");
    await setTokenGeneration(page, true);
    // Other tests add categories for every resource type, so the list is
    // emptied here for one resource type only.
    await page.route(
      /\/token\/category\/\?.*resource_type=healthcare_service/,
      (route) => route.fulfill({ json: { count: 0, results: [] } }),
    );
    await openPatientHome(page, getFacilityId(), patientId);
    await generateTokenAction(page).click();
    const sheet = page.getByRole("dialog", { name: "Create Token" });
    await sheet.getByRole("button", { name: /^Healthcare Service/ }).click();
    await expect(
      sheet.getByText("No categories found for this resource type", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(sheet.getByRole("radio")).toHaveCount(0);
    await expect(
      sheet.getByRole("button", { name: /^Create Token/ }),
    ).toBeDisabled();
  });
});
