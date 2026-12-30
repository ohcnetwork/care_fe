import {
  createChargeItemDefinition,
  getInvoice,
  listChargeItems,
} from "tests/helper/billing";
import { searchAndPickDefinition } from "tests/helper/chargeItems";
import { navigateInApp } from "tests/helper/history";
import {
  addDefinitionChargeItems,
  chargeItemTitle,
  createBillingPatient,
  createDraftInvoice,
  invoiceHeading,
  invoiceLines,
  openAccountChargeItem,
  openInvoice,
} from "tests/helper/invoices";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Page, test } from "tests/test";

// Change the items of a draft invoice
// (flows/billing/invoice/edit-invoice-items.mdx): add account items, remove a
// line, and edit prices with Edit Items.

const facilityId = getFacilityId();

/** A draft invoice with the first item; the others stay Billable on the account. */
async function seedDraft(items: { title: string; amount: string }[]) {
  const patient = await createBillingPatient(facilityId, "Invoice Items");
  const chargeItems = await addDefinitionChargeItems(
    facilityId,
    patient,
    items,
  );
  const invoice = await createDraftInvoice(facilityId, patient.account.id, [
    chargeItems[0].id,
  ]);
  return { patient, chargeItems, invoice };
}

/** Opens Add Charge Items to Invoice from the page of a draft invoice. */
async function openAddItems(page: Page) {
  await page.getByRole("button", { name: /^Add Charge Item/ }).click();
  const sheet = page.getByRole("dialog", {
    name: "Add Charge Items to Invoice",
  });
  await expect(sheet).toBeVisible();
  const addSelected = sheet.getByRole("button", {
    name: /^Add Selected Items/,
  });
  const checkbox = (title: string) =>
    sheet.getByRole("row").filter({ hasText: title }).getByRole("checkbox");
  return { sheet, addSelected, checkbox };
}

/** The Total line under the invoice lines. */
function invoiceTotal(page: Page) {
  return page.getByText("Total", { exact: true }).locator("..");
}

test.describe("Change the items of a draft invoice", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("adds account charge items to a draft invoice", async ({ page }) => {
    const {
      patient,
      chargeItems: [first, added, skipped],
      invoice,
    } = await seedDraft([
      { title: chargeItemTitle("Room"), amount: "500" },
      { title: chargeItemTitle("Nursing"), amount: "150" },
      { title: chargeItemTitle("Laundry"), amount: "40" },
    ]);
    await openInvoice(page, facilityId, invoice.id, invoice.number);
    const sheet = page.getByRole("dialog", {
      name: "Add Charge Items to Invoice",
    });

    await test.step("Press a: the account's billable items, all selected", async () => {
      await page.keyboard.press("a");
      await expect(sheet).toBeVisible();
      for (const item of [added, skipped]) {
        await expect(
          sheet
            .getByRole("row")
            .filter({ hasText: item.title })
            .getByRole("checkbox"),
        ).toBeChecked();
      }
      // An item already on the invoice is not offered again.
      await expect(sheet.getByText(first.title)).toHaveCount(0);
    });

    await test.step("Other Charge Items opens Add Charge Items", async () => {
      await sheet.getByRole("button", { name: /^Other Charge Items/ }).click();
      const other = page.getByRole("dialog", {
        name: "Add Charge Items",
        exact: true,
      });
      await expect(other).toBeVisible();
      await other.getByRole("button", { name: "Close" }).click();
      await expect(other).toBeHidden();
    });

    await test.step("Add only the selected item", async () => {
      await sheet
        .getByRole("row")
        .filter({ hasText: skipped.title })
        .getByRole("checkbox")
        .click();
      await sheet.getByRole("button", { name: /^Add Selected Items/ }).click();
      await expect(sheet).toBeHidden();
    });

    await test.step("The invoice has the new line and a new total", async () => {
      const lines = invoiceLines(page);
      await expect(
        lines
          .getByRole("row")
          .filter({ hasText: added.title })
          .getByRole("cell"),
      ).toHaveText([
        "2",
        added.title,
        "-",
        "150.00",
        "1.00",
        "0.00",
        "150.00",
        "",
      ]);
      await expect(lines.getByText(skipped.title)).toHaveCount(0);
      await expect(invoiceTotal(page)).toHaveText(/Total\s*₹650\.00/);
    });

    await test.step("The added item is Billed, the skipped one stays Billable", async () => {
      const items = await listChargeItems(facilityId, patient.account.id);
      const status = (id: string) => items.find((item) => item.id === id);
      expect(status(added.id)).toMatchObject({
        status: "billed",
        paid_invoice: { id: invoice.id },
      });
      expect(status(skipped.id)).toMatchObject({ status: "billable" });
      expect(status(skipped.id)?.paid_invoice ?? null).toBeNull();
      const row = await openAccountChargeItem(
        page,
        facilityId,
        patient.account.id,
        added.title,
      );
      await expect(row).toContainText("Billed");
      await expect(
        row.getByRole("link", { name: invoice.number }),
      ).toBeVisible();
    });
  });

  test("does not show another patient's charge items", async ({ page }) => {
    const other = await seedDraft([
      { title: chargeItemTitle("Room"), amount: "500" },
      { title: chargeItemTitle("Nursing"), amount: "150" },
    ]);
    const own = await seedDraft([
      { title: chargeItemTitle("Consultation"), amount: "300" },
    ]);
    const otherItem = other.chargeItems[1];

    await test.step("List the other patient's items on their invoice", async () => {
      const { id, number } = other.invoice;
      await openInvoice(page, facilityId, id, number);
      const { sheet } = await openAddItems(page);
      await expect(sheet.getByText(otherItem.title)).toBeVisible();
      await sheet.getByRole("button", { name: /^Cancel/ }).click();
      await expect(sheet).toBeHidden();
    });

    // Holds this patient's list back, so a list kept from the other invoice
    // would stay on screen.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const isOwnList = (url: URL) =>
      url.pathname === `/api/v1/facility/${facilityId}/charge_item/` &&
      url.searchParams.get("account") === own.patient.account.id;
    await page.route(isOwnList, async (route) => {
      await held;
      await route.continue();
    });

    // A page load would empty the query cache, so move within the app.
    await navigateInApp(
      page,
      `/facility/${facilityId}/billing/invoices/${own.invoice.id}`,
    );
    await expect(invoiceHeading(page, own.invoice.number)).toBeVisible();
    const listRequest = page.waitForRequest((request) =>
      isOwnList(new URL(request.url())),
    );
    const { sheet, addSelected } = await openAddItems(page);

    await test.step("While this patient's items load, nothing is offered", async () => {
      await listRequest;
      await expect(sheet.getByText(otherItem.title)).toHaveCount(0);
      await expect(addSelected).toBeDisabled();
    });

    await test.step("This patient has no more items to add", async () => {
      release();
      await expect(sheet.getByText("No charge items found")).toBeVisible();
      await expect(addSelected).toBeDisabled();
    });
  });

  test("cannot add items that a search leaves out", async ({ page }) => {
    const {
      chargeItems: [, selected, deselected],
      invoice,
    } = await seedDraft([
      { title: chargeItemTitle("Room"), amount: "500" },
      { title: chargeItemTitle("Nursing"), amount: "150" },
      { title: chargeItemTitle("Laundry"), amount: "40" },
    ]);
    await openInvoice(page, facilityId, invoice.id, invoice.number);
    const { sheet, addSelected, checkbox } = await openAddItems(page);
    const search = sheet.getByPlaceholder("Search Charge Items");
    await checkbox(deselected.title).click();
    await expect(checkbox(deselected.title)).not.toBeChecked();
    await expect(addSelected).toBeEnabled();

    await test.step("A search with no match leaves nothing to add", async () => {
      await search.fill(chargeItemTitle("No match"));
      await expect(sheet.getByText("No charge items found")).toBeVisible();
      await expect(addSelected).toBeDisabled();
    });

    await test.step("Clearing the search brings the selection back", async () => {
      await search.clear();
      await expect(checkbox(selected.title)).toBeChecked();
      await expect(checkbox(deselected.title)).not.toBeChecked();
      await expect(addSelected).toBeEnabled();
    });

    await test.step("The header checkbox changes only the items found", async () => {
      const all = sheet.getByRole("columnheader").getByRole("checkbox");
      await search.fill(selected.title);
      await expect(checkbox(deselected.title)).toBeHidden();
      await all.click();
      await expect(checkbox(selected.title)).not.toBeChecked();
      await all.click();
      await expect(checkbox(selected.title)).toBeChecked();
      await search.clear();
      await expect(checkbox(deselected.title)).not.toBeChecked();
      await expect(checkbox(selected.title)).toBeChecked();
    });

    await test.step("Adding an item found leaves out the hidden one", async () => {
      await search.fill(deselected.title);
      await expect(checkbox(selected.title)).toBeHidden();
      await checkbox(deselected.title).click();
      await expect(checkbox(deselected.title)).toBeChecked();
      await addSelected.click();
      await expect(sheet).toBeHidden();
      const lines = invoiceLines(page);
      await expect(lines.getByText(deselected.title)).toBeVisible();
      await expect(lines.getByText(selected.title)).toHaveCount(0);
    });
  });

  test("Other Charge Items selects the new item and keeps the others as they were", async ({
    page,
  }) => {
    const {
      chargeItems: [, deselected],
      invoice,
    } = await seedDraft([
      { title: chargeItemTitle("Room"), amount: "500" },
      { title: chargeItemTitle("Laundry"), amount: "40" },
    ]);
    const added = await createChargeItemDefinition(facilityId, {
      title: chargeItemTitle("Oxygen"),
      amount: "90",
    });
    await openInvoice(page, facilityId, invoice.id, invoice.number);
    const { sheet, addSelected, checkbox } = await openAddItems(page);
    await checkbox(deselected.title).click();
    await expect(checkbox(deselected.title)).not.toBeChecked();
    await expect(addSelected).toBeDisabled();

    await test.step("Add an item with Other Charge Items", async () => {
      await sheet.getByRole("button", { name: /^Other Charge Items/ }).click();
      const other = page.getByRole("dialog", {
        name: "Add Charge Items",
        exact: true,
      });
      await searchAndPickDefinition(page, other, added.title);
      await other.getByRole("button", { name: /^Add Items/ }).click();
      await expect(other).toBeHidden();
      await expect(checkbox(added.title)).toBeChecked();
      await expect(checkbox(deselected.title)).not.toBeChecked();
    });

    await test.step("Only the new item goes on the invoice", async () => {
      await addSelected.click();
      await expect(sheet).toBeHidden();
      const lines = invoiceLines(page);
      await expect(lines.getByText(added.title)).toBeVisible();
      await expect(lines.getByText(deselected.title)).toHaveCount(0);
    });
  });

  test("removes a line and returns the item to Billable", async ({ page }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Remove");
    const [kept, removed] = await addDefinitionChargeItems(
      facilityId,
      patient,
      [
        { title: chargeItemTitle("Bed"), amount: "400" },
        { title: chargeItemTitle("Oxygen"), amount: "90" },
      ],
    );
    const invoice = await createDraftInvoice(facilityId, patient.account.id, [
      kept.id,
      removed.id,
    ]);
    await openInvoice(page, facilityId, invoice.id, invoice.number);
    const row = invoiceLines(page)
      .getByRole("row")
      .filter({ hasText: removed.title });
    await expect(invoiceTotal(page)).toHaveText(/Total\s*₹490\.00/);

    await test.step("Cancel keeps the line", async () => {
      await row.getByRole("button", { name: "Remove" }).click();
      const confirm = page.getByRole("alertdialog", {
        name: "Remove Charge Item",
      });
      await expect(
        confirm.getByText(
          "Are you sure you want to remove this charge item from the invoice?",
        ),
      ).toBeVisible();
      await confirm.getByRole("button", { name: /^Cancel/ }).click();
      await expect(confirm).toBeHidden();
      await expect(row).toBeVisible();
    });

    await test.step("Remove the line", async () => {
      await row.getByRole("button", { name: "Remove" }).click();
      await page
        .getByRole("alertdialog", { name: "Remove Charge Item" })
        .getByRole("button", { name: /^Remove/ })
        .click();
      await expectToast(page, "Charge item removed successfully");
      await expect(row).toHaveCount(0);
      await expect(
        invoiceLines(page).getByRole("row").filter({ hasText: kept.title }),
      ).toBeVisible();
      await expect(invoiceTotal(page)).toHaveText(/Total\s*₹400\.00/);
    });

    await test.step("The item is Billable again and on no invoice", async () => {
      const accountRow = await openAccountChargeItem(
        page,
        facilityId,
        patient.account.id,
        removed.title,
      );
      await expect(accountRow).toContainText("Billable");
      await expect(accountRow.getByRole("link")).toHaveCount(0);
      const items = await listChargeItems(facilityId, patient.account.id);
      const item = items.find(({ id }) => id === removed.id);
      expect(item?.status).toBe("billable");
      expect(item?.paid_invoice ?? null).toBeNull();
    });
  });

  test("edits line prices and quantities and recalculates the invoice", async ({
    page,
  }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Edit");
    const [priced, counted] = await addDefinitionChargeItems(
      facilityId,
      patient,
      [
        { title: chargeItemTitle("Procedure"), amount: "120" },
        { title: chargeItemTitle("Syringe"), amount: "80" },
      ],
    );
    const invoice = await createDraftInvoice(facilityId, patient.account.id, [
      priced.id,
      counted.id,
    ]);
    await openInvoice(page, facilityId, invoice.id, invoice.number);
    const dialog = page.getByRole("dialog", { name: "Edit Invoice Items" });
    const editRow = (title: string) =>
      dialog.getByRole("row").filter({ hasText: title });

    await test.step("Press e: Edit Invoice Items lists every line", async () => {
      await page.keyboard.press("e");
      await expect(dialog).toBeVisible();
      await expect(editRow(priced.title).getByRole("textbox")).toHaveValue(
        "120.00",
      );
      await expect(editRow(counted.title).getByRole("spinbutton")).toHaveValue(
        "1.00",
      );
    });

    await test.step("Change a unit price and a quantity, then save", async () => {
      await editRow(priced.title).getByRole("textbox").fill("150");
      await editRow(counted.title).getByRole("spinbutton").fill("3");
      await dialog.getByRole("button", { name: /^Save/ }).click();
      await expectToast(page, "Invoice updated successfully");
      await expect(dialog).toBeHidden();
    });

    await test.step("The lines and the invoice total are recalculated", async () => {
      const lines = invoiceLines(page);
      await expect(
        lines
          .getByRole("row")
          .filter({ hasText: priced.title })
          .getByRole("cell"),
      ).toHaveText([
        "1",
        priced.title,
        "-",
        "150.00",
        "1.00",
        "0.00",
        "150.00",
        "",
      ]);
      await expect(
        lines
          .getByRole("row")
          .filter({ hasText: counted.title })
          .getByRole("cell"),
      ).toHaveText([
        "2",
        counted.title,
        "-",
        "80.00",
        "3.00",
        "0.00",
        "240.00",
        "",
      ]);
      await expect(invoiceTotal(page)).toHaveText(/Total\s*₹390\.00/);
      expect(
        Number((await getInvoice(facilityId, invoice.id)).total_gross),
      ).toBe(390);
    });

    await test.step("A line's edit icon opens only that line", async () => {
      await invoiceLines(page)
        .getByRole("row")
        .filter({ hasText: counted.title })
        .getByRole("button", { name: "Edit" })
        .click();
      await expect(dialog).toBeVisible();
      await expect(editRow(counted.title)).toHaveCount(1);
      await expect(editRow(priced.title)).toHaveCount(0);
      await dialog.getByRole("button", { name: /^Cancel/ }).click();
      await expect(dialog).toBeHidden();
    });
  });
});

test.describe("Change the items of a draft invoice as a nurse", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("nurse cannot save Edit Items", async ({ page }) => {
    const {
      chargeItems: [item],
      invoice,
    } = await seedDraft([
      { title: chargeItemTitle("Injection"), amount: "70" },
    ]);
    await openInvoice(page, facilityId, invoice.id, invoice.number);

    // Care shows Edit Items to everyone; saving needs Can Update Charge Item.
    await page.getByRole("button", { name: /^Edit Items/ }).click();
    const dialog = page.getByRole("dialog", { name: "Edit Invoice Items" });
    await dialog
      .getByRole("row")
      .filter({ hasText: item.title })
      .getByRole("textbox")
      .fill("99");
    await dialog.getByRole("button", { name: /^Save/ }).click();

    await expectToast(page, "Failed to update invoice");
    await expect(dialog).toBeVisible();
    await page.reload();
    await expect(
      invoiceLines(page).getByRole("row").filter({ hasText: item.title }),
    ).toContainText("70.00");
    expect(Number((await getInvoice(facilityId, invoice.id)).total_gross)).toBe(
      70,
    );
  });
});
