import { faker } from "@faker-js/faker";
import { expect, test } from "tests/test";

import type { TokenRead } from "@/types/tokens/token/token";
import type { TokenCategoryRead } from "@/types/tokens/tokenCategory/tokenCategory";

import {
  appointmentStatus,
  createPractitioner,
  FACILITY_TIME_ZONE,
  type Practitioner,
} from "tests/helper/appointments";
import { createLocation } from "tests/helper/locations";
import {
  expectTokenLabel,
  queueColumn,
  tokenCard,
  tokenNumber,
} from "tests/helper/queueBoard";
import {
  createTestAppointment,
  ensureTokenCategory,
  setAppointmentStatus,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

// Generating the token of an appointment from Appointment Details
// (flows/scheduling/token/generate-token-for-appointment.mdx) on the real
// backend. Each appointment belongs to a new practitioner, so the queue the
// token goes in is the test's own.
test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

let practitioner: Practitioner;

test.beforeAll(async () => {
  practitioner = await createPractitioner();
});

test("generates a token with the default category, in the practitioner's Primary Queue of the day", async ({
  page,
  request,
}) => {
  // A facility-wide setting: made only when practitioners have no default.
  await ensureTokenCategory(request, "practitioner", { default: true });
  const fixture = await createTestAppointment(request, {
    resourceId: practitioner.id,
    patientNamePrefix: "Token generate",
    name: `Token generate ${faker.string.alphanumeric(8)}`,
  });
  const patientName = fixture.appointment.patient.name;
  const day = fixture.schedule.day;

  await page.goto(fixture.path);
  const generateButton = page.getByRole("button", { name: /^Generate Token/ });

  await test.step("The Token section offers Generate Token", async () => {
    await expect(
      page.getByText("Token not generated", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Click below to generate a token", { exact: true }),
    ).toBeVisible();
    await expect(generateButton).toBeEnabled();
  });

  const sheet = page.getByRole("dialog", { name: "Generate Token" });
  let defaultCategory: TokenCategoryRead | undefined;

  await test.step("T opens the form with the default category selected", async () => {
    const categories = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        response.url().includes("/token/category/") &&
        response.url().includes("resource_type=practitioner"),
    );
    await page.keyboard.press("t");
    await expect(sheet).toBeVisible();
    // Read the default from the list the form got: another test may change
    // the facility's default meanwhile.
    const { results } = (await (await categories).json()) as {
      results: TokenCategoryRead[];
    };
    defaultCategory = results.find((category) => category.default);
    expect(defaultCategory, "The form's list has the default").toBeDefined();
    await expect(sheet.getByRole("combobox").first()).toHaveText(
      `${defaultCategory!.name} (Default)`,
    );
    await expect(
      sheet.getByRole("button", { name: /^Generate Token/ }),
    ).toBeEnabled();
  });

  let token: TokenRead;
  const note = `Token note ${faker.string.alphanumeric(8)}`;

  await test.step("Generating shows the token card", async () => {
    await sheet.getByRole("textbox", { name: "Note" }).fill(note);
    const generated = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().includes("/generate_token/"),
    );
    await sheet.getByRole("button", { name: /^Generate Token/ }).click();
    token = (await (await generated).json()) as TokenRead;
    expect(token.category.id).toBe(defaultCategory!.id);
    expect(token.note).toBe(note);
    // A new queue counts each category from 1.
    expect(token.number).toBe(1);
    await expectToast(page, "Token generated successfully");
    await expect(sheet).toBeHidden();
    await expect(
      page.getByText("Token not generated", { exact: true }),
    ).toHaveCount(0);
    const tokenNo = page
      .getByText("Token No.", { exact: true })
      .locator("xpath=following-sibling::p[1]");
    await expect(tokenNo).toHaveText(tokenNumber(token));
    await expect(page.getByRole("link", { name: "Queue board" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Print Token/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Token actions", exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(tokenNo).toHaveText(tokenNumber(token));
    await expect(generateButton).toHaveCount(0);
  });

  await test.step("Queue board opens the token's queue with the patient waiting", async () => {
    await page.getByRole("link", { name: "Queue board" }).click();
    await expect(page).toHaveURL(
      new RegExp(
        `/practitioner/${practitioner.id}/queues/${token.queue.id}/ongoing`,
      ),
    );
    await expect(
      page.getByText(`${practitioner.name}'s Queue`, { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Primary", { exact: true })).toBeVisible();
    await expectTokenLabel(
      tokenCard(queueColumn(page, "Waiting"), patientName),
      "Waiting",
      tokenNumber(token),
    );
  });

  await test.step("The queue list of that day shows it as the Primary Queue", async () => {
    await page.goto(
      `/facility/${fixture.facilityId}/queues?${new URLSearchParams({
        date: day,
        resource_id: practitioner.id,
      })}`,
    );
    const row = page.getByRole("row").filter({ hasText: "Primary Queue" });
    await expect(row).toHaveCount(1);
    await expect(row.getByText("Primary", { exact: true })).toBeVisible();
  });

  await test.step("The appointment list shows the token number", async () => {
    await page.goto(
      `/facility/${fixture.facilityId}/appointments?${new URLSearchParams({
        practitioners: practitioner.id,
        date_from: day,
        date_to: day,
      })}`,
    );
    await page.getByRole("tab", { name: "List", exact: true }).click();
    await expect(
      page.getByRole("row").filter({ hasText: patientName }),
    ).toContainText(tokenNumber(token));
  });
});

test("a location's appointment doesn't take over the practitioners' token category", async ({
  page,
  request,
}) => {
  const category = await ensureTokenCategory(request, "practitioner", {
    default: true,
  });
  const visit = await createTestAppointment(request, {
    resourceId: practitioner.id,
    patientNamePrefix: "Token category",
    name: `Token category ${faker.string.alphanumeric(8)}`,
  });
  const location = await createLocation(request, visit.facilityId);
  const locationVisit = await createTestAppointment(request, {
    resourceType: "location",
    resourceId: location.id,
    patientId: visit.patientId,
    name: `Token category ${faker.string.alphanumeric(8)}`,
  });
  // Other tests can add location categories to the facility, so answer for a
  // facility that has none.
  await page.route(
    (url) =>
      url.pathname.endsWith("/token/category/") &&
      url.searchParams.get("resource_type") === "location",
    (route) => route.fulfill({ json: { count: 0, results: [] } }),
  );

  const sheet = page.getByRole("dialog", { name: "Generate Token" });
  const selected = sheet.getByRole("combobox").first();
  const generateButton = page.getByRole("button", { name: /^Generate Token/ });

  await page.goto(visit.path);
  await generateButton.click();
  await expect(selected).toContainText("(Default)");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toBeHidden();

  // Go to the other appointment without a page load, which keeps the cache.
  await page.evaluate((path) => {
    history.pushState({}, "", path);
    dispatchEvent(new PopStateEvent("popstate"));
  }, locationVisit.path);
  await expect(page.getByText(location.name).first()).toBeVisible();
  await generateButton.click();
  await expect(selected).toHaveText("Select token category");
  await expect(selected).not.toContainText(category.name);
  await expect(
    sheet.getByRole("button", { name: /^Generate Token/ }),
  ).toBeDisabled();
});

test("an appointment in a final status offers no Generate Token", async ({
  page,
  request,
}) => {
  for (const [status, label] of [
    ["cancelled", "Cancelled"],
    ["noshow", "No-show"],
  ] as const) {
    await test.step(label, async () => {
      const fixture = await createTestAppointment(request, {
        resourceId: practitioner.id,
        patientNamePrefix: "Token final",
        name: `Token final ${faker.string.alphanumeric(8)}`,
      });
      await setAppointmentStatus(request, fixture.appointment.id, status, {
        facilityId: fixture.facilityId,
      });
      await page.goto(fixture.path);
      await expect(appointmentStatus(page)).toHaveText(label);
      await expect(
        page.getByText("Token not generated", { exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Generate Token/ }),
      ).toHaveCount(0);
      // The shortcut does nothing either.
      await page.keyboard.press("t");
      await expect(
        page.getByRole("dialog", { name: "Generate Token" }),
      ).toHaveCount(0);
    });
  }
});
