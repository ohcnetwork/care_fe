import { expect, type Locator, type Page, test } from "@playwright/test";
import { SEEDED_MEDICINES } from "tests/helper/inventory";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// A fixture pharmacy product.
const PRODUCT = SEEDED_MEDICINES.paracetamol;

// A dose on the chart is a button named by its time, such as "9:41 AM".
const DOSE_TIME = /^\d{1,2}:\d{2} [AP]M$/;

async function openAdministrationChart(page: Page, encounterUrl: string) {
  await page.goto(`${encounterUrl}/medicines`);
  await page.getByRole("tab", { name: "Administration", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Administer", exact: true }),
  ).toBeVisible();
}

async function openAdministerDialog(page: Page) {
  await page.getByRole("button", { name: "Administer", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("heading", { name: PRODUCT.name }),
  ).toBeVisible();
}

async function closeAdministerDialog(page: Page) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
}

// Saves the dose in the open Administer dialog with the given status.
async function saveDose(
  page: Page,
  status: "Completed" | "Not Done" | "In Progress",
) {
  const dialog = page.getByRole("dialog");
  if (status !== "Completed") {
    await dialog.getByRole("combobox").filter({ hasText: "Completed" }).click();
    await page.getByRole("option", { name: status, exact: true }).click();
  }
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes("/medication/administration/upsert/") &&
      response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Administer Medicine" }).click();
  expect((await saved).ok()).toBe(true);
  await expectAndDismissToast(page, "Medicine Administration saved");
  await expect(dialog).toBeHidden();
}

// The dialog's line reads "Last administered … ago · Recorded by <name>".
async function getRecorder(lastAdministeredLine: Locator) {
  const text = await lastAdministeredLine.textContent();
  return text?.split(" · Recorded by ")[1];
}

test("Last administered counts completed and in-progress doses, and the chart shows every dose", async ({
  page,
  browser,
  baseURL,
}) => {
  const facilityId = getFacilityId();
  // An encounter of its own keeps this order the only one on the chart.
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;

  const doses = page.getByRole("button", { name: DOSE_TIME });
  const rowLastAdministered = page.getByText(/^Last administered: /);
  const dialogLastAdministered = page
    .getByRole("dialog")
    .getByText(/^Last administered /);
  let nurseName: string | undefined;

  await test.step("Admin prescribes a pharmacy product", async () => {
    await page.goto(`${encounterUrl}/questionnaire/medication_request`);
    await page.getByText("Add Medication").click();
    await page.getByRole("tab", { name: "Product" }).click();
    await page.getByPlaceholder("Search products").fill(PRODUCT.search);
    await page.getByRole("option", { name: PRODUCT.name }).click();

    await page.getByText("eg. 1-0-1").first().click();
    await page.getByPlaceholder("Type eg. 1-0-1").fill("Q1H");
    await page.getByRole("option", { name: "Q1H (Every 1 hour)" }).click();

    await submitAndExpectSuccess(page);
  });

  await test.step("A refused dose shows on the chart, but not as the last administered dose", async () => {
    await openAdministrationChart(page, encounterUrl);
    await openAdministerDialog(page);
    await saveDose(page, "Not Done");

    await expect(doses).toHaveCount(1);
    await expect(rowLastAdministered).toHaveCount(0);

    await openAdministerDialog(page);
    await expect(dialogLastAdministered).toHaveCount(0);
    await closeAdministerDialog(page);
  });

  await test.step("Nurse records a completed dose", async () => {
    const nurseContext = await browser.newContext({
      baseURL,
      storageState: "tests/.auth/nurse.json",
    });
    try {
      const nursePage = await nurseContext.newPage();
      await openAdministrationChart(nursePage, encounterUrl);
      await openAdministerDialog(nursePage);
      await saveDose(nursePage, "Completed");
      await expect(
        nursePage.getByRole("button", { name: DOSE_TIME }),
      ).toHaveCount(2);
    } finally {
      await nurseContext.close();
    }
  });

  await test.step("A newer refused dose does not replace the completed dose", async () => {
    await openAdministrationChart(page, encounterUrl);
    await expect(doses).toHaveCount(2);
    await expect(rowLastAdministered).toHaveText(/^Last administered: .+ ago$/);

    await openAdministerDialog(page);
    await expect(dialogLastAdministered).toHaveText(/ · Recorded by .+$/);
    nurseName = await getRecorder(dialogLastAdministered);
    await saveDose(page, "Not Done");

    await expect(doses).toHaveCount(3);
    await expect(rowLastAdministered).toHaveText(/^Last administered: .+ ago$/);

    await openAdministerDialog(page);
    await expect(dialogLastAdministered).toBeVisible();
    expect(await getRecorder(dialogLastAdministered)).toBe(nurseName);
    await closeAdministerDialog(page);
  });

  await test.step("A newer dose in progress counts as the last administered dose", async () => {
    await openAdministerDialog(page);
    await saveDose(page, "In Progress");
    await expect(rowLastAdministered).toHaveText(/^Last administered: .+ ago$/);

    // The admin recorded the dose in progress, so the dialog no longer names
    // the nurse.
    await openAdministerDialog(page);
    await expect(dialogLastAdministered).toHaveText(/ · Recorded by .+$/);
    await expect
      .poll(() => getRecorder(dialogLastAdministered))
      .not.toBe(nurseName);
    await closeAdministerDialog(page);
  });
});
