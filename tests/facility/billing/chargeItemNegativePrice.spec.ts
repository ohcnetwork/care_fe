import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createChargeItemDefinition,
  listChargeItems,
  type SeededDefinition,
} from "tests/helper/billing";
import {
  chargeItemRow,
  expectRowCells,
  gotoAccountTab,
  inr,
  searchAndPickDefinition,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

const facilityId = getFacilityId();

/** A definition with a Base Price of -100: a concession. */
function createConcession(): Promise<SeededDefinition> {
  return createChargeItemDefinition(facilityId, {
    title: `E2E Concession ${faker.string.alphanumeric(8)}`,
    amount: "-100",
  });
}

/** Opens a new account's Charge Items tab and adds `definition` with Add Charge Items. */
async function addOnNewAccount(page: Page, definition: SeededDefinition) {
  const { account } = await seedPatientAccount(facilityId, "Concession");
  const panel = await gotoAccountTab(
    page,
    facilityId,
    account.id,
    "charge_items",
  );
  await panel.getByRole("button", { name: "Add Charge Items" }).click();
  const sheet = page.getByRole("dialog", { name: "Add Charge Items" });
  await searchAndPickDefinition(page, sheet, definition.title);
  await expect(
    chargeItemRow(sheet, definition.title).getByRole("spinbutton"),
  ).toHaveValue("1");
  return { account, panel, sheet };
}

test.describe("Charge items with a negative price", () => {
  test.describe("as a Facility Admin", () => {
    test.use({ storageState: "tests/.auth/facilityAdmin.json" });

    test("a concession is added as a negative billable item", async ({
      page,
    }) => {
      const definition = await createConcession();
      const { account, panel, sheet } = await addOnNewAccount(page, definition);

      await test.step("Add Items adds it", async () => {
        const added = expectToast(page, "Charge Items added successfully");
        await sheet.getByRole("button", { name: /^Add Items/ }).click();
        await added;
        await expect(sheet).toBeHidden();
      });

      await test.step("The account lists it as Billable at -₹100.00", async () => {
        await expectRowCells(
          panel.getByRole("table"),
          chargeItemRow(panel, definition.title),
          { Total: inr(-100), Status: "Billable" },
        );
        const [item] = await listChargeItems(facilityId, account.id);
        expect(item).toMatchObject({
          title: definition.title,
          status: "billable",
        });
        expect(Number(item.total_price)).toBe(-100);
      });
    });
  });

  test.describe("as Staff", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("a concession is refused and nothing is added", async ({ page }) => {
      const definition = await createConcession();
      const { account, panel, sheet } = await addOnNewAccount(page, definition);

      await test.step("Add Items is refused", async () => {
        const refused = page.waitForResponse(
          (response) =>
            response.request().method() === "POST" &&
            response.url().endsWith("/charge_item/apply_charge_item_defs/"),
        );
        await sheet.getByRole("button", { name: /^Add Items/ }).click();
        expect((await refused).status()).toBe(400);
        await expectToast(page, "Total price is less than 0");
      });

      await test.step("Nothing is added", async () => {
        await expect(sheet).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(sheet).toBeHidden();
        await expect(panel.getByText("No charge items found")).toBeVisible();
        expect(await listChargeItems(facilityId, account.id)).toEqual([]);
      });
    });
  });
});
