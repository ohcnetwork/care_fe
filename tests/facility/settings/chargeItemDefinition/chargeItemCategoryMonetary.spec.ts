import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  createChargeItemCategory,
  getResourceCategory,
  openCategoryMenuItem,
  setCategoryMonetaryComponents,
  taxComponent,
} from "tests/facility/settings/chargeItemDefinition/chargeItemDefinition";
import {
  createChargeItemDefinition,
  listChargeItems,
} from "tests/helper/billing";
import {
  applyChargeItemDefinitions,
  chargeItemRow,
  gotoAccountTab,
  inr,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Taxes and discounts of a charge item category (Set Monetary Components).
 * Docs: flows/definitions/charge-item-definition/set-category-taxes-and-discounts.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** The open Set Monetary Components sheet. */
function monetarySheet(page: Page): Locator {
  return page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: "Set Monetary Components" }),
  });
}

/** Picks a rate of a grouped tax (e.g. CGST 9%) in the sheet's tax picker. */
async function pickTaxRate(
  page: Page,
  sheet: Locator,
  code: string,
  rate: string,
) {
  await sheet.getByText("Add tax", { exact: true }).click();
  const picker = page.getByRole("dialog").last();
  await picker.getByRole("textbox", { name: "Search for tax code" }).fill(code);
  await picker.getByRole("radio", { name: `${rate}%`, exact: true }).click();
  await picker.getByRole("button", { name: "Done" }).click();
}

test.describe("Charge item category taxes and discounts", () => {
  test("a category's taxes and discounts save, show again, and a cleared box removes one", async ({
    page,
  }) => {
    const category = await createChargeItemCategory(
      facilityId,
      `E2E Monetary ${faker.string.alphanumeric(8)}`,
    );

    await test.step("Pick CGST 9% and an overridden discount with a condition", async () => {
      await openCategoryMenuItem(
        page,
        facilityId,
        category.title,
        "Set Monetary Components",
      );
      const sheet = monetarySheet(page);
      await expect(sheet).toContainText(category.title);
      await expect(sheet.getByText("Add tax", { exact: true })).toBeVisible();
      await expect(
        sheet.getByText("Add Discount", { exact: true }),
      ).toBeVisible();

      await pickTaxRate(page, sheet, "cgst", "9.00");
      await expect(sheet.getByText("CGST @ 9.00%")).toBeVisible();

      await sheet.getByText("Add Discount", { exact: true }).click();
      const picker = page.getByRole("dialog").last();
      await picker.getByRole("checkbox").first().click();
      await picker.getByRole("button", { name: "Done" }).click();
      await expect(
        sheet.getByText("1. Old Age Discount - 10.00%"),
      ).toBeVisible();
      await sheet
        .getByRole("switch", { name: "Use facility global value" })
        .click();
      await sheet.getByRole("button", { name: "Add Condition" }).click();
      await page
        .getByRole("combobox")
        .filter({ hasText: /^Metric|Encounter/ })
        .click();
      await page.getByRole("option", { name: "Patient Age" }).click();
      await page.getByRole("combobox").filter({ hasText: "In range" }).click();
      await page.getByRole("option", { name: "In range" }).click();
      await page.getByPlaceholder("Min").fill("60");
      await page.getByPlaceholder("Max").fill("120");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(
        sheet.getByText("Patient Age is in range 60 to 120 years"),
      ).toBeVisible();

      await sheet.getByRole("button", { name: "Save" }).click();
      await expectToast(page, "Monetary components saved successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("Reopening the sheet shows both", async () => {
      await openCategoryMenuItem(
        page,
        facilityId,
        category.title,
        "Set Monetary Components",
      );
      const sheet = monetarySheet(page);
      await expect(sheet.getByText("CGST @ 9.00%")).toBeVisible();
      await expect(
        sheet.getByText("1. Old Age Discount - 10.00%"),
      ).toBeVisible();
      await expect(sheet.getByText("Override with local value")).toBeVisible();
      await expect(
        sheet.getByText("Patient Age is in range 60 to 120 years"),
      ).toBeVisible();
    });

    await test.step("Clearing the discount's box removes it", async () => {
      const sheet = monetarySheet(page);
      await sheet.getByRole("button", { name: "1 Selected" }).click();
      const picker = page.getByRole("dialog").last();
      await expect(picker.getByRole("checkbox").first()).toBeChecked();
      await picker.getByRole("checkbox").first().click();
      await picker.getByRole("button", { name: "Done" }).click();
      await expect(sheet.getByText("Old Age Discount")).toHaveCount(0);
      await sheet.getByRole("button", { name: "Save" }).click();
      await expectToast(page, "Monetary components saved successfully");

      await openCategoryMenuItem(
        page,
        facilityId,
        category.title,
        "Set Monetary Components",
      );
      await expect(monetarySheet(page).getByText("CGST @ 9.00%")).toBeVisible();
      await expect(
        monetarySheet(page).getByText("Add Discount", { exact: true }),
      ).toBeVisible();
      const saved = await getResourceCategory(facilityId, category.slug);
      expect(
        saved.configured_monetary_components.map((component) => ({
          type: component.monetary_component_type,
          code: component.code?.code,
          factor: Number(component.factor),
        })),
      ).toEqual([{ type: "tax", code: "cgst", factor: 9 }]);
    });
  });

  test("a parent category's tax reaches charges from its subcategory; the definition's own rate of the same tax wins", async ({
    page,
  }) => {
    const token = faker.string.alphanumeric(8);
    const parent = await createChargeItemCategory(
      facilityId,
      `E2E Taxed parent ${token}`,
    );

    await test.step("Set CGST 9% on the parent", async () => {
      await openCategoryMenuItem(
        page,
        facilityId,
        parent.title,
        "Set Monetary Components",
      );
      const sheet = monetarySheet(page);
      await pickTaxRate(page, sheet, "cgst", "9.00");
      await sheet.getByRole("button", { name: "Save" }).click();
      await expectToast(page, "Monetary components saved successfully");
    });

    // A subcategory takes its parent's components when it is created. (One
    // that already exists is updated by a background task, which the local
    // test backend's worker cannot run, so it is created after the change.)
    const child = await createChargeItemCategory(
      facilityId,
      `E2E Taxed child ${token}`,
      parent.slug,
    );
    expect(
      (
        await getResourceCategory(facilityId, child.slug)
      ).calculated_monetary_components.map(({ code }) => code?.code),
    ).toEqual(["cgst"]);
    const [untaxed, ownTax] = await Promise.all([
      createChargeItemDefinition(facilityId, {
        title: `E2E Category taxed ${token}`,
        amount: "100",
        category: child.slug,
      }),
      createChargeItemDefinition(facilityId, {
        title: `E2E Own tax ${token}`,
        category: child.slug,
        priceComponents: [
          { monetary_component_type: "base", amount: "100" },
          taxComponent("cgst", "6"),
        ],
      }),
    ]);

    await test.step("Charges from the subcategory's definitions carry the tax", async () => {
      const { patientId, account } = await seedPatientAccount(
        facilityId,
        "Category tax",
      );
      await applyChargeItemDefinitions(facilityId, [
        { definitionSlug: untaxed.slug, accountId: account.id, patientId },
        { definitionSlug: ownTax.slug, accountId: account.id, patientId },
      ]);
      const panel = await gotoAccountTab(
        page,
        facilityId,
        account.id,
        "charge_items",
      );
      await expect(chargeItemRow(panel, untaxed.title)).toContainText(inr(109));
      await expect(chargeItemRow(panel, ownTax.title)).toContainText(inr(106));
      const totals = Object.fromEntries(
        (await listChargeItems(facilityId, account.id)).map((item) => [
          item.title,
          Number(item.total_price),
        ]),
      );
      expect(totals).toEqual({ [untaxed.title]: 109, [ownTax.title]: 106 });
    });
  });

  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("saving is refused and the category keeps its components", async ({
      page,
    }) => {
      const category = await createChargeItemCategory(
        facilityId,
        `E2E Nurse monetary ${faker.string.alphanumeric(8)}`,
      );
      await setCategoryMonetaryComponents(facilityId, category.slug, [
        taxComponent("cgst", "9"),
      ]);
      const sheet = monetarySheet(page);

      await test.step("Open the category's monetary components", async () => {
        await openCategoryMenuItem(
          page,
          facilityId,
          category.title,
          "Set Monetary Components",
        );
        await expect(sheet.getByText("CGST @ 9.00%")).toBeVisible();
      });

      await test.step("Add a discount and save", async () => {
        await sheet.getByText("Add Discount", { exact: true }).click();
        const picker = page.getByRole("dialog").last();
        await picker.getByRole("checkbox").first().click();
        await picker.getByRole("button", { name: "Done" }).click();
        await sheet.getByRole("button", { name: "Save" }).click();
      });

      await test.step("The save is refused and the components stay", async () => {
        await expectToast(page, "Access denied to resource category");
        await expect(sheet).toBeVisible();

        const saved = await getResourceCategory(facilityId, category.slug);
        expect(
          saved.configured_monetary_components.map(({ code }) => code?.code),
        ).toEqual(["cgst"]);
      });
    });
  });
});
