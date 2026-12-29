import {
  createProductKnowledgeCategory,
  pickerOption,
  seedProductKnowledge,
} from "tests/helper/productKnowledge";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Locator, type Page, test } from "tests/test";

import {
  atTime,
  chartNow,
  chartRow,
  installChartClock,
  MEDICINES,
  openAdministrationChart,
  saveDialog,
} from "./administrationHelpers";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Give something that is not prescribed", () => {
  let encounterUrl: string;
  // The browser's clock: 14:30, so the current slot is 12 PM – 6 PM.
  let now: Date;

  test.beforeEach(async ({ page }) => {
    now = chartNow();
    const facilityId = getFacilityId();
    const { patientId, encounterId } = await createQuestionnaireEncounter(
      facilityId,
      { start: atTime(now, 8, 0, -1) },
    );
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
    await installChartClock(page, now);
  });

  async function openPicker(page: Page, sheet: Locator, placeholder: string) {
    await sheet.getByRole("combobox").filter({ hasText: placeholder }).click();
  }

  /** Saves the sheet with its button, and waits for the toast. */
  async function saveSheet(
    page: Page,
    sheet: Locator,
    buttonName: string,
    toast: string,
  ) {
    const saved = page.waitForResponse(
      (response) =>
        response.url().includes("/medication/administration/upsert/") &&
        response.request().method() === "POST",
    );
    await sheet.getByRole("button", { name: buttonName, exact: true }).click();
    expect((await saved).ok()).toBe(true);
    await expectAndDismissToast(page, toast);
    await expect(sheet).toBeHidden();
  }

  test("gives a medicine by code, repeats it, and does not count a voided dose", async ({
    page,
  }) => {
    const name = MEDICINES.senna.display;
    const sheet = page.getByRole("dialog", { name: "Administer Medicines" });
    const submit = sheet.getByRole("button", {
      name: "Administer Medicines (1)",
      exact: true,
    });
    const row = chartRow(page, name);

    await test.step("The dose is required", async () => {
      await openAdministrationChart(page, encounterUrl);
      await page.getByRole("button", { name: "Administer Medicine" }).click();
      await openPicker(page, sheet, "Add Medication");
      await page.getByRole("tab", { name: "Medication", exact: true }).click();
      await page.getByPlaceholder("Search Medications").fill(name);
      await page.getByRole("option", { name, exact: true }).first().click();

      // Named once, not again as a heading of its form.
      await expect(sheet.getByText(name, { exact: true })).toHaveCount(1);
      await expect(sheet.getByText("Not prescribed")).toHaveCount(1);
      await expect(
        sheet.getByText("Enter the dose that was given"),
      ).toBeVisible();
      await expect(submit).toBeDisabled();

      await sheet.getByPlaceholder("Enter a number").fill("2");
      await page.getByRole("option", { name: "2 tablets" }).click();
      await expect(
        sheet.getByText("Enter the dose that was given"),
      ).toBeHidden();
      await saveSheet(
        page,
        sheet,
        "Administer Medicines (1)",
        "Medicine Administration saved",
      );
    });

    await test.step("The chart shows it, with no active-medicine message", async () => {
      await expect(row.getByText("Not prescribed")).toBeVisible();
      await expect(row.getByText("2 tablets")).toBeVisible();
      await expect(row.getByText(/^Last administered: /)).toBeVisible();
      await expect(
        page.getByText("No Active Medication Recorded"),
      ).toBeHidden();
    });

    await test.step("Administer starts from the last dose given", async () => {
      await row
        .getByRole("button", { name: "Administer", exact: true })
        .click();
      const dialog = page.getByRole("dialog", { name: "Administer Medicine" });
      await expect(dialog.getByPlaceholder("Enter a number")).toHaveValue("2");
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("A voided dose stays on the chart but was not given", async () => {
      const dose = row.getByRole("button", { name: /^\d{1,2}:\d{2} PM$/ });
      await dose.click();
      const dialog = page.getByRole("dialog", { name: "Edit Administration" });
      const status = dialog.getByRole("combobox").filter({
        hasText: "Completed",
      });
      await status.click();
      await page
        .getByRole("option", { name: "Entered in Error", exact: true })
        .click();
      await saveDialog(page, dialog, "Update");

      await expect(dose).toHaveClass(/bg-red-50/);
      await expect(row.getByText(/^Last administered: /)).toHaveCount(0);
      await expect(row.getByText("2 tablets")).toHaveCount(0);
    });
  });

  test("gives a medicine from product knowledge, in the product's unit", async ({
    page,
  }) => {
    const category = await createProductKnowledgeCategory();
    const [medicine, consumable] = await Promise.all([
      seedProductKnowledge({ category: category.slug }),
      seedProductKnowledge({
        category: category.slug,
        productType: "consumable",
      }),
    ]);
    const sheet = page.getByRole("dialog", { name: "Administer Medicines" });

    await openAdministrationChart(page, encounterUrl);
    await page.getByRole("button", { name: "Administer Medicine" }).click();
    await openPicker(page, sheet, "Add Medication");
    await page.getByRole("tab", { name: "Product", exact: true }).click();
    const search = page.getByPlaceholder("Search Products");
    // The search is fuzzy, so other medicines can match a consumable's name.
    const searched = page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.get("alternate_names") ===
        consumable.name,
    );
    await search.fill(consumable.name);
    const { results } = (await (await searched).json()) as {
      results: { product_type: string }[];
    };
    expect(results.every((r) => r.product_type === "medication")).toBe(true);
    await expect(pickerOption(page, consumable.name)).toHaveCount(0);
    await search.fill(medicine.name);
    await pickerOption(page, medicine.name).click();

    await expect(sheet.getByText("tablets", { exact: true })).toBeVisible();
    await sheet.getByPlaceholder("Enter a number").fill("1");
    await page.keyboard.press("Tab");
    await saveSheet(
      page,
      sheet,
      "Administer Medicines (1)",
      "Medicine Administration saved",
    );

    const row = chartRow(page, medicine.name);
    await expect(row.getByText("Not prescribed")).toBeVisible();
    await expect(row.getByText("1 tablets")).toBeVisible();
  });

  test("records a nutritional product in its own unit", async ({ page }) => {
    const category = await createProductKnowledgeCategory();
    const feed = await seedProductKnowledge({
      category: category.slug,
      productType: "nutritional_product",
    });
    const sheet = page.getByRole("dialog", { name: "Record Intake" });

    await page.goto(`${encounterUrl}/medicines`);
    await page.getByRole("tab", { name: "Nutrition", exact: true }).click();
    await page.getByRole("button", { name: "Record Intake" }).click();
    await openPicker(page, sheet, "Add Nutritional Product");
    await page.getByPlaceholder("Search Product Knowledge").fill(feed.name);
    await pickerOption(page, feed.name).click();

    // The unit is there before the amount, and stays when it is cleared.
    const dose = sheet.getByPlaceholder("Enter a number");
    await expect(sheet.getByText("milliliter", { exact: true })).toBeVisible();
    await dose.fill("20");
    await dose.fill("");
    await expect(sheet.getByText("milliliter", { exact: true })).toBeVisible();
    await dose.fill("200");
    await page.keyboard.press("Tab");
    await saveSheet(
      page,
      sheet,
      "Record Intake (1)",
      "Nutritional Product Administration saved",
    );

    const row = chartRow(page, feed.name);
    await expect(row.getByText("200 milliliter")).toBeVisible();
    await expect(
      row.getByRole("button", { name: "Record Intake", exact: true }),
    ).toBeVisible();
  });
});
