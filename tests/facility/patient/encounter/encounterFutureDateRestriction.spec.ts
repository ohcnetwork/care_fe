import { expect, type Page, type Response, test } from "@playwright/test";
import {
  getEncounterCreateDialog as getEncounterDialog,
  getFutureDateButtonFromCalendar,
  openCalendarAndGetNextMonthButton,
  openCreateEncounterDialog,
  selectRandomEncounterClass,
} from "tests/facility/patient/encounter/encounterFormHelpers";
import { selectDepartment } from "tests/helper/departmentSelect";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Chooses a department, which Create Encounter needs. The form may preselect
 * one (the user's preferred or only department), but whether it does depends
 * on the user's departments, which other specs change.
 */
async function chooseDepartment(page: Page) {
  await selectDepartment(page, getEncounterDialog(page), "General Medicine", {
    multiple: true,
  });
}

test.describe("Encounter Future Date Restriction", () => {
  test.beforeEach(async ({ page }) => {
    await openCreateEncounterDialog(page);
  });

  test("should disable future dates when status is In Progress", async ({
    page,
  }) => {
    // Change status to In Progress
    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "In Progress" }).click();

    const nextMonthButton = await openCalendarAndGetNextMonthButton(page);

    if (await nextMonthButton.isEnabled()) {
      await nextMonthButton.click();
      await expect(getFutureDateButtonFromCalendar(page)).toBeDisabled();
      return;
    }

    // If navigation itself is blocked, future date selection is restricted.
    await expect(nextMonthButton).toBeDisabled();
  });

  test("should disable future dates when status is On Hold", async ({
    page,
  }) => {
    // Change status to On Hold
    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "On Hold" }).click();

    const nextMonthButton = await openCalendarAndGetNextMonthButton(page);

    if (await nextMonthButton.isEnabled()) {
      await nextMonthButton.click();
      await expect(getFutureDateButtonFromCalendar(page)).toBeDisabled();
      return;
    }

    // If navigation itself is blocked, future date selection is restricted.
    await expect(nextMonthButton).toBeDisabled();
  });

  test("should allow future dates when status is Planned", async ({ page }) => {
    // Select a random encounter class
    await selectRandomEncounterClass(page);
    await chooseDepartment(page);

    // Set status to Planned
    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "Planned" }).click();

    // Select a future date
    const nextMonthButton = await openCalendarAndGetNextMonthButton(page);
    await expect(nextMonthButton).toBeEnabled();
    await nextMonthButton.click();

    const futureDayButton = getFutureDateButtonFromCalendar(page);
    await expect(futureDayButton).toBeEnabled();
    await futureDayButton.click();

    // Submit and verify future-date restriction is not shown for Planned status.
    // Care creates one encounter at a time per facility and refuses the
    // others with "try again after a while" (specs running in parallel create
    // encounters there): save again after a pause then.
    const encounterDialog = getEncounterDialog(page);
    const locked = "Encounter creation failed, try again after a while";
    let created: Response | undefined;
    await expect(async () => {
      const response = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/v1/encounter/",
      );
      await encounterDialog
        .getByRole("button", { name: /^Create Encounter/ })
        .click();
      created = await response;
      if (!created.ok()) {
        expect(await created.text()).not.toContain(locked);
      }
    }).toPass({ intervals: [500, 1_000, 2_000], timeout: 30_000 });
    expect(created!.status(), "encounter create response").toBe(200);

    // Wait for encounter to be created and dialog to close
    await expect(encounterDialog).toBeHidden();

    // Verify Encounter Actions button is visible after encounter creation
    await expect(
      page.getByRole("button", { name: "Encounter Actions" }),
    ).toBeVisible();
  });

  test("should show validation error when switching from Planned to In Progress with future date", async ({
    page,
  }) => {
    // Select a random encounter class
    await selectRandomEncounterClass(page);
    await chooseDepartment(page);

    // Set status to Planned first (allows future dates)
    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "Planned" }).click();

    // Select a future date while Planned
    const nextMonthButton = await openCalendarAndGetNextMonthButton(page);
    await expect(nextMonthButton).toBeEnabled();
    await nextMonthButton.click();

    const futureDayButton = getFutureDateButtonFromCalendar(page);
    await expect(futureDayButton).toBeEnabled();
    await futureDayButton.click();

    // Switch status to In Progress (future date now becomes invalid)
    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "In Progress" }).click();

    // Try to submit — zod refine should block with validation error
    const encounterDialog = getEncounterDialog(page);
    await encounterDialog
      .getByRole("button", { name: /^Create Encounter/ })
      .click();

    await expect(
      page.getByText("Future date is only allowed for planned encounters"),
    ).toBeVisible();
  });
});
