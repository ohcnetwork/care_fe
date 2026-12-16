import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import {
  createChargeItem,
  createChargeItemDefinition,
  createInvoice,
  listChargeItems,
} from "tests/helper/billing";
import {
  applyChargeItemDefinitions,
  chargeItemRow,
  expectRowCells,
  gotoAccountTab,
  inr,
  openChargeItemMenu,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import { userDisplayName } from "tests/helper/files";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** Opens Edit from the row menu and returns the Edit Charge Item dialog. */
async function openEditDialog(page: Page, title: string) {
  const panel = page.getByRole("tabpanel", { name: "Charge Items" });
  const menu = await openChargeItemMenu(page, chargeItemRow(panel, title));
  await menu.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Charge Item" });
  await expect(dialog).toBeVisible();
  return { dialog, row: chargeItemRow(dialog, title) };
}

/**
 * A patient account with one billable charge item made from a new ₹100
 * definition, as the Add Charge Items sheet makes it.
 */
async function seedDefinitionItem(prefix: string) {
  const definition = await createChargeItemDefinition(facilityId, {
    title: `${prefix} ${faker.string.alphanumeric(8)}`,
    amount: "100",
  });
  const { patientId, account } = await seedPatientAccount(
    facilityId,
    "Charge Edit",
  );
  await applyChargeItemDefinitions(facilityId, [
    { definitionSlug: definition.slug, accountId: account.id, patientId },
  ]);
  return { title: definition.title, account };
}

test.describe("Edit a charge item", () => {
  test("edits the price, quantity and note of a billable item", async ({
    page,
  }) => {
    const note = `Edited note ${faker.string.alphanumeric(6)}`;
    const { title, account } = await seedDefinitionItem("E2E Edit");
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "charge_items",
    );
    const table = panel.getByRole("table");

    const { dialog, row } = await openEditDialog(page, title);
    const unitPrice = row.getByRole("textbox");
    const quantity = row.getByRole("spinbutton");

    await test.step("The dialog opens with the current price and quantity", async () => {
      await expect(unitPrice).toHaveValue("100.00");
      await expect(quantity).toHaveValue("1.00");
    });

    await test.step("Change the unit price, quantity and note and save", async () => {
      await unitPrice.fill("250");
      await quantity.fill("3");
      await row.getByRole("button", { name: "Note" }).click();
      await page.getByRole("textbox", { name: "Note" }).fill(note);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: /^Save/ }).click();
      await expectToast(page, "Invoice updated successfully");
      await expect(dialog).toBeHidden();
    });

    await test.step("The row shows the recalculated total and keeps it after a reload", async () => {
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await expectRowCells(table, chargeItemRow(panel, title), {
          "Unit Price": inr(250),
          Quantity: "3.00",
          Total: inr(750),
          Status: "Billable",
        });
      }
      // The expand toggle is the row's first button.
      await chargeItemRow(panel, title).getByRole("button").first().click();
      await expect(
        panel.getByRole("row").filter({ hasText: note }),
      ).toContainText("Note");
    });

    const [saved] = await listChargeItems(facilityId, account.id);
    expect(Number(saved.total_price)).toBe(750);
    expect(Number(saved.quantity)).toBe(3);
    expect(saved.status).toBe("billable");
  });

  test("Edit is disabled for billed and cancelled charge items", async ({
    page,
  }) => {
    const suffix = faker.string.alphanumeric(6);
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Charge Edit",
    );
    const item = (title: string, status?: string) =>
      createChargeItem(facilityId, {
        patientId,
        accountId: account.id,
        title: `${title} ${suffix}`,
        status,
      });
    await item("Open item");
    const billed = await item("Invoiced item");
    await createInvoice(facilityId, {
      accountId: account.id,
      chargeItemIds: [billed.id],
    });
    await item("Voided item", "not_billable");
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "charge_items",
    );
    await expect(chargeItemRow(panel, `Open item ${suffix}`)).toBeVisible();

    const expectEdit = async (title: string, enabled: boolean) => {
      const menu = await openChargeItemMenu(page, chargeItemRow(panel, title));
      const edit = menu.getByRole("menuitem", { name: "Edit", exact: true });
      if (enabled) await expect(edit).toBeEnabled();
      else await expect(edit).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    };

    await test.step("A billable item can be edited", async () => {
      await expectEdit(`Open item ${suffix}`, true);
    });

    await test.step("Billed and cancelled items cannot", async () => {
      await expectEdit(`Invoiced item ${suffix}`, false);
      await expectEdit(`Voided item ${suffix}`, false);
    });
  });

  test("a definition without Can Edit Charge Item locks the price but not the performer", async ({
    page,
  }) => {
    const definition = await createChargeItemDefinition(facilityId, {
      title: `E2E Fixed price ${faker.string.alphanumeric(8)}`,
      amount: "80",
      canEditChargeItem: false,
    });
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Charge Edit",
    );
    await applyChargeItemDefinitions(facilityId, [
      { definitionSlug: definition.slug, accountId: account.id, patientId },
    ]);
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "charge_items",
    );
    const { dialog, row } = await openEditDialog(page, definition.title);

    await test.step("Unit Price, Quantity and Note are disabled", async () => {
      await expect(row.getByRole("textbox")).toBeDisabled();
      await expect(row.getByRole("spinbutton")).toBeDisabled();
      await row.getByRole("button", { name: "Note" }).click();
      await expect(page.getByRole("textbox", { name: "Note" })).toBeDisabled();
      await page.keyboard.press("Escape");
    });

    await test.step("The performer can still be changed and saved", async () => {
      const performer = userDisplayName(
        await apiRequest<Parameters<typeof userDisplayName>[0]>(
          "GET",
          "/api/v1/users/care-doctor/",
        ),
      );
      const selector = row
        .getByRole("combobox")
        .filter({ hasText: "Select performer" });
      await expect(selector).toBeEnabled();
      await selector.click();
      await page
        .getByPlaceholder("Search", { exact: true })
        .fill("care-doctor");
      await page.getByRole("option", { name: /care-doctor/ }).click();
      await dialog.getByRole("button", { name: /^Save/ }).click();
      await expectToast(page, "Invoice updated successfully");
      await expect(dialog).toBeHidden();
      await expectRowCells(
        panel.getByRole("table"),
        chargeItemRow(panel, definition.title),
        {
          "Unit Price": inr(80),
          Quantity: "1.00",
          Total: inr(80),
          Performer: performer,
        },
      );
    });
  });
});

test.describe("Edit a charge item without a definition", () => {
  test.fixme(
    "opens Edit for a charge item that has no definition",
    // Expected the Edit Charge Item dialog; actual "Couldn't Load the Page":
    // EditInvoiceTable reads the tax components of a null
    // charge_item_definition (src/components/Billing/Invoice/EditInvoiceTable.tsx:219-221).
    async ({ page }) => {
      const title = `E2E No definition ${faker.string.alphanumeric(8)}`;
      const { patientId, account } = await seedPatientAccount(
        facilityId,
        "Charge Edit",
      );
      await createChargeItem(facilityId, {
        patientId,
        accountId: account.id,
        title,
        amount: "100",
      });
      await gotoAccountTab(page, facilityId, account.id, "charge_items");
      const { row } = await openEditDialog(page, title);
      await expect(row.getByRole("textbox")).toHaveValue("100.00");
    },
  );
});

test.describe("Edit a charge item without Can Update Charge Item", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse cannot save a charge item edit", async ({ page }) => {
    const { title, account } = await seedDefinitionItem("E2E Nurse edit");
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "charge_items",
    );
    const { dialog, row } = await openEditDialog(page, title);

    await test.step("Saving a new price is refused", async () => {
      await row.getByRole("textbox").fill("10");
      await dialog.getByRole("button", { name: /^Save/ }).click();
      await expectToast(page, "Failed to update invoice");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: /^Cancel/ }).click();
    });

    await test.step("The item keeps its price", async () => {
      await page.reload();
      await expectRowCells(
        panel.getByRole("table"),
        chargeItemRow(panel, title),
        {
          "Unit Price": inr(100),
          Total: inr(100),
        },
      );
      const [saved] = await listChargeItems(facilityId, account.id);
      expect(Number(saved.total_price)).toBe(100);
    });
  });
});
