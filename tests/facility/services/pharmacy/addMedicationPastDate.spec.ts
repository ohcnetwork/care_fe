import { expect, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test("Add Medication warns about past dates but still adds the medicine", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();
  const locationsResponse = await request.get(
    `${getApiUrl()}/api/v1/facility/${facilityId}/location/?mode=kind&limit=100`,
    { headers: getApiHeaders() },
  );
  expect(locationsResponse.ok()).toBe(true);
  const locations = (await locationsResponse.json()) as {
    results: { id: string; name: string }[];
  };
  const pharmacy = locations.results.find(
    (location) => location.name === "Pharmacy",
  );
  expect(pharmacy, "The seeded facility must have a Pharmacy").toBeDefined();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  await page.goto(
    `/facility/${facilityId}/locations/${pharmacy!.id}/medication_requests/patient/${patientId}/bill/dispense/${encounterId}`,
  );

  await page
    .getByRole("combobox")
    .filter({ hasText: "Add Medication" })
    .click();
  await page.getByRole("option", { name: "Medications", exact: true }).click();
  await page.getByRole("option", { name: "Paracetamol", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Add Medication" });

  await test.step("Give it a frequency", async () => {
    await sheet
      .locator('button[role="combobox"]')
      .filter({ hasText: "SOS" })
      .click();
    await page.getByPlaceholder("Type eg. 1-0-1").fill("1-0-1");
    await page.getByRole("option", { name: "1-0-1 (Twice a day)" }).click();
  });

  const pastDates = sheet.getByText("These dates are in the past");
  await expect(pastDates).toHaveCount(0);

  await test.step("Pick the 3rd to the 12th of last month", async () => {
    await sheet.getByRole("textbox", { name: "Duration" }).click();
    const popover = page.locator('[data-slot="popover-content"]');
    await popover
      .getByRole("button", { name: "Set fixed start & end dates" })
      .click();
    await popover.getByRole("button", { name: "Previous month" }).click();
    const now = new Date();
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prefix = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}`;
    for (const day of ["03", "12"]) {
      await popover.locator(`[data-day="${prefix}-${day}"] button`).click();
    }
    await popover.getByRole("button", { name: "Apply" }).click();
  });

  await expect(pastDates).toBeVisible();
  await expect(
    sheet.getByRole("textbox", { name: "Duration" }),
  ).toHaveAccessibleDescription("These dates are in the past");

  await sheet.getByRole("button", { name: /^Add Medication/ }).click();
  await expect(sheet).toHaveCount(0);
});
