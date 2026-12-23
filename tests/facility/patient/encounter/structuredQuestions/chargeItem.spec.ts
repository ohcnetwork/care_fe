import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  createChargeItemDefinition,
  createResourceCategory,
  listChargeItems,
} from "tests/helper/billing";
import {
  chargeItemRow,
  expectRowCells,
  gotoAccountTab,
  inr,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import { createTestEncounter } from "tests/helper/encounter";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Charge Item Questionnaire", () => {
  test("creates a charge item on the patient's account from the encounter", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const stamp = faker.string.alphanumeric(8);
    const category = await createResourceCategory(facilityId, {
      title: `E2E Encounter charges ${stamp}`,
      resourceType: "charge_item_definition",
    });
    const definition = await createChargeItemDefinition(facilityId, {
      title: `E2E Nebulisation ${stamp}`,
      amount: "215",
      category: category.slug,
    });
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Charge Questionnaire",
    );
    const encounterId = await createTestEncounter(facilityId, patientId);

    await test.step("Fill the charge item questionnaire", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/charge_item`,
      );
      await page
        .getByRole("combobox")
        .filter({ hasText: "Select charge item definition" })
        .click();
      await page.getByRole("option", { name: category.title }).click();
      await page.getByRole("option", { name: definition.title }).click();
      const row = page.getByRole("row").filter({ hasText: definition.title });
      await expect(row).toBeVisible();
      await row.getByRole("spinbutton").fill("2");
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(page.getByText("Questionnaire submitted")).toBeVisible();
    });

    await test.step("The account lists the billable charge item", async () => {
      const items = await listChargeItems(facilityId, account.id);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        title: definition.title,
        status: "billable",
      });
      expect(Number(items[0].quantity)).toBe(2);
      expect(Number(items[0].total_price)).toBe(430);
      expect(items[0].charge_item_definition?.slug).toBe(definition.slug);

      const panel = await gotoAccountTab(
        page,
        facilityId,
        account.id,
        "charge_items",
      );
      await expectRowCells(
        panel.getByRole("table"),
        chargeItemRow(panel, definition.title),
        {
          "Unit Price": inr(215),
          Quantity: "2.00",
          Total: inr(430),
          Status: "Billable",
        },
      );
    });
  });
});
