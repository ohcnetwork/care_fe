import { expect, type Page, test } from "@playwright/test";
import { getInvoice, lockInvoice, unlockInvoice } from "tests/helper/billing";
import {
  addDefinitionChargeItems,
  type BillingPatient,
  chargeItemTitle,
  closeInvoiceActions,
  createBillingPatient,
  createDraftInvoice,
  invoiceHeading,
  invoiceListRow,
  invoiceSummary,
  openInvoice,
  openInvoiceActions,
  type SeededInvoice,
} from "tests/helper/invoices";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

// Lock or unlock an invoice (flows/billing/invoice/lock-or-unlock-invoice.mdx)
// and the locked case of view-invoice.mdx and print-invoice.mdx. Facility
// Admin holds Can Manage Locked Invoice; Nurse does not.

const facilityId = getFacilityId();

/** Invoices a test locked; afterEach unlocks them so no other list hides them. */
let lockedInvoices: string[] = [];

test.afterEach(async () => {
  for (const id of lockedInvoices) {
    if ((await getInvoice(facilityId, id)).locked) {
      await unlockInvoice(facilityId, id);
    }
  }
  lockedInvoices = [];
});

async function seedInvoice(): Promise<{
  patient: BillingPatient;
  invoice: SeededInvoice;
}> {
  const patient = await createBillingPatient(facilityId, "Invoice Lock");
  const [item] = await addDefinitionChargeItems(facilityId, patient, [
    { title: chargeItemTitle("Lab panel"), amount: "345" },
  ]);
  const invoice = await createDraftInvoice(facilityId, patient.account.id, [
    item.id,
  ]);
  lockedInvoices.push(invoice.id);
  return { patient, invoice };
}

/** The Total cell of the invoice's row on Invoice Management, found by number. */
async function facilityListTotal(page: Page, number: string) {
  await page.goto(
    `/facility/${facilityId}/billing/invoices?${new URLSearchParams({ search: number })}`,
  );
  const row = invoiceListRow(page, number);
  await expect(row).toHaveCount(1);
  return row.getByRole("cell").nth(4);
}

/** The Total cell of the invoice's row on the account's Invoices tab. */
async function accountListTotal(page: Page, accountId: string, number: string) {
  await page.goto(`/facility/${facilityId}/billing/account/${accountId}`);
  const row = invoiceListRow(page, number);
  await expect(row).toHaveCount(1);
  return row.getByRole("cell").nth(3);
}

test.describe("Lock or unlock an invoice", () => {
  test.use({ storageState: "tests/.auth/facilityAdmin.json" });

  test("locks and unlocks an invoice and hides its total in lists", async ({
    page,
  }) => {
    const { patient, invoice } = await seedInvoice();
    const heading = await openInvoice(
      page,
      facilityId,
      invoice.id,
      invoice.number,
    );

    await test.step("Lock Invoice locks it at once", async () => {
      const menu = await openInvoiceActions(page);
      await menu
        .getByRole("menuitem", { name: "Lock Invoice", exact: true })
        .click();
      await expectToast(page, "Invoice locked successfully");
      await expect(heading.getByText("Locked", { exact: true })).toBeVisible();
      // The lock does not change the status, and the page keeps the totals.
      await expect(heading.getByText("Draft", { exact: true })).toBeVisible();
      await expect(invoiceSummary(page)).toContainText(
        /Total Amount\s*₹345\.00/,
      );
      await expect(
        page.getByRole("button", { name: /^Issue Invoice/ }),
      ).toBeVisible();
      const menuAfter = await openInvoiceActions(page);
      await expect(
        menuAfter.getByRole("menuitem", { name: "Unlock Invoice" }),
      ).toBeVisible();
      await expect(
        menuAfter.getByRole("menuitem", { name: "Lock Invoice", exact: true }),
      ).toHaveCount(0);
      await closeInvoiceActions(page);
    });

    await test.step("Lists show Locked in place of the total", async () => {
      const facilityTotal = await facilityListTotal(page, invoice.number);
      await expect(facilityTotal).toHaveText("Locked");
      const accountTotal = await accountListTotal(
        page,
        patient.account.id,
        invoice.number,
      );
      await expect(accountTotal).toHaveText("Locked");
    });

    await test.step("Unlock Invoice unlocks it", async () => {
      await openInvoice(page, facilityId, invoice.id, invoice.number);
      const menu = await openInvoiceActions(page);
      await menu.getByRole("menuitem", { name: "Unlock Invoice" }).click();
      await expectToast(page, "Invoice unlocked successfully");
      await expect(heading.getByText("Locked", { exact: true })).toHaveCount(0);
      const facilityTotal = await facilityListTotal(page, invoice.number);
      await expect(facilityTotal).toHaveText("₹345.00");
    });

    expect((await getInvoice(facilityId, invoice.id)).locked).toBe(false);
  });
});

test.describe("Lock or unlock an invoice as a nurse", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a user without the lock permission cannot open a locked invoice", async ({
    page,
  }) => {
    const { invoice } = await seedInvoice();
    await lockInvoice(facilityId, invoice.id);

    await test.step("The invoice page shows Invoice not found", async () => {
      await page.goto(`/facility/${facilityId}/billing/invoices/${invoice.id}`);
      await expect(
        page.getByRole("heading", { name: "Invoice not found" }),
      ).toBeVisible();
      await expect(page.getByText("Invoice may not exist")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Back to invoices" }),
      ).toHaveAttribute("href", `/facility/${facilityId}/billing/invoices`);
      await expectToast(page, "Locked invoice permission denied.");
    });

    await test.step("The list shows the invoice with Locked in place of the total", async () => {
      const total = await facilityListTotal(page, invoice.number);
      await expect(total).toHaveText("Locked");
    });

    await test.step("Its print preview never renders", async () => {
      await page.goto(
        `/facility/${facilityId}/billing/invoice/${invoice.id}/print`,
      );
      await expectToast(page, "Locked invoice permission denied.");
      await expect(page.getByRole("status")).toContainText(
        "Preparing the document",
      );
      await expect(page.getByRole("button", { name: /^Print/ })).toHaveCount(0);
    });

    await test.step("Once unlocked, the nurse can open it", async () => {
      await unlockInvoice(facilityId, invoice.id);
      await openInvoice(page, facilityId, invoice.id, invoice.number);
      await expect(
        invoiceHeading(page, invoice.number).getByText("Locked", {
          exact: true,
        }),
      ).toHaveCount(0);
    });
  });

  test("a user without the lock permission cannot lock", async ({ page }) => {
    const { invoice } = await seedInvoice();
    const heading = await openInvoice(
      page,
      facilityId,
      invoice.id,
      invoice.number,
    );

    // Care offers Lock Invoice to everyone who can open the invoice.
    const menu = await openInvoiceActions(page);
    await menu
      .getByRole("menuitem", { name: "Lock Invoice", exact: true })
      .click();

    await expectToast(page, "Locked invoice permission denied.");
    await expectToast(page, "Failed to lock invoice");
    await page.reload();
    await expect(heading.getByText("Draft", { exact: true })).toBeVisible();
    await expect(heading.getByText("Locked", { exact: true })).toHaveCount(0);
    expect((await getInvoice(facilityId, invoice.id)).locked).toBe(false);
  });
});
