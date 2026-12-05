import { expect, test } from "@playwright/test";
import {
  getEncounterCreateDialog,
  openCreateEncounterDialog,
  selectRandomEncounterClass,
} from "tests/facility/patient/encounter/encounterFormHelpers";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Encounter past date warning", () => {
  test("a past date shows a warning but the encounter is still created", async ({
    page,
  }) => {
    await openCreateEncounterDialog(page);
    await selectRandomEncounterClass(page);
    const pastDate = page.getByText("This date is in the past");
    await expect(pastDate).toHaveCount(0);

    await test.step("Pick a day of last month", async () => {
      await page
        .locator('[data-slot="form-item"]')
        .filter({ hasText: "Date and Time" })
        .locator('[data-slot="popover-trigger"]')
        .click();
      await page
        .getByRole("button", { name: "Go to the Previous Month" })
        .click();
      await page
        .getByRole("gridcell")
        .filter({ hasText: /^15$/ })
        .getByRole("button")
        .click();
    });

    await expect(pastDate).toBeVisible();
    const dialog = getEncounterCreateDialog(page);
    await expect(
      dialog.getByRole("group", { name: "Date and Time" }),
    ).toHaveAccessibleDescription("This date is in the past");
    await expect(
      dialog.locator('input[type="time"]'),
    ).toHaveAccessibleDescription("This date is in the past");

    await dialog.getByRole("button", { name: /^Create Encounter/ }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Encounter Actions" }),
    ).toBeVisible();
  });
});
