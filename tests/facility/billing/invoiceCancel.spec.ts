import { expect, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import {
  createPayment,
  getAccount,
  getInvoice,
  issueInvoice,
  listChargeItems,
  setInvoiceStatus,
} from "tests/helper/billing";
import {
  addDefinitionChargeItems,
  chargeItemTitle,
  createBillingPatient,
  createDraftInvoice,
  invoiceActionsTrigger,
  openAccountChargeItem,
  openInvoice,
  openInvoiceActions,
} from "tests/helper/invoices";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

// Cancel an invoice (flows/billing/invoice/cancel-invoice.mdx): Mark as
// Cancelled and Mark as entered in error in the invoice's ⋮ menu.

const facilityId = getFacilityId();

test.describe("Cancel an invoice", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("cancels a draft invoice and frees its items", async ({ page }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Cancel");
    const items = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Endoscopy"), amount: "900" },
      { title: chargeItemTitle("Sedation"), amount: "300" },
    ]);
    const invoice = await createDraftInvoice(
      facilityId,
      patient.account.id,
      items.map(({ id }) => id),
    );
    const heading = await openInvoice(
      page,
      facilityId,
      invoice.id,
      invoice.number,
    );
    const confirm = page.getByRole("alertdialog", { name: "Confirm" });

    await test.step("Cancel in the confirmation keeps the invoice", async () => {
      const menu = await openInvoiceActions(page);
      await menu.getByRole("menuitem", { name: "Mark as Cancelled" }).click();
      await expect(
        confirm.getByText(
          "Are you sure you want to mark this invoice as cancelled?",
        ),
      ).toBeVisible();
      await confirm.getByRole("button", { name: /^Cancel/ }).click();
      await expect(confirm).toBeHidden();
      await expect(heading.getByText("Draft", { exact: true })).toBeVisible();
    });

    await test.step("Mark as Cancelled and confirm", async () => {
      const menu = await openInvoiceActions(page);
      await menu.getByRole("menuitem", { name: "Mark as Cancelled" }).click();
      await confirm.getByRole("button", { name: /^Confirm/ }).click();
      await expectToast(page, "Invoice cancelled successfully");
    });

    await test.step("The invoice is Cancelled and offers no more actions", async () => {
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await expect(
          heading.getByText("Cancelled", { exact: true }),
        ).toBeVisible();
        await expect(invoiceActionsTrigger(page)).toHaveCount(0);
        for (const name of [/^Issue Invoice/, /^Edit Details/, /^Edit Items/]) {
          await expect(page.getByRole("button", { name })).toHaveCount(0);
        }
      }
    });

    await test.step("Its items are Billable again and on no invoice", async () => {
      for (const item of items) {
        const row = await openAccountChargeItem(
          page,
          facilityId,
          patient.account.id,
          item.title,
        );
        await expect(row).toContainText("Billable");
        await expect(row.getByRole("link")).toHaveCount(0);
      }
      const after = await listChargeItems(facilityId, patient.account.id);
      expect(
        after.map(({ status, paid_invoice }) => ({
          status,
          invoice: paid_invoice ?? null,
        })),
      ).toEqual([
        { status: "billable", invoice: null },
        { status: "billable", invoice: null },
      ]);
      // The account totals no longer include the invoice.
      const account = await getAccount(facilityId, patient.account.id);
      expect(Number(account.total_gross)).toBe(0);
    });
  });

  test("warns about active payments before marking a balanced invoice entered in error", async ({
    page,
  }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Error");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("MRI"), amount: "2000" },
    ]);
    const invoice = await createDraftInvoice(facilityId, patient.account.id, [
      item.id,
    ]);
    await issueInvoice(facilityId, invoice.id);
    const payment = await createPayment(facilityId, {
      accountId: patient.account.id,
      amount: "500",
      reconciliationType: "payment",
      targetInvoiceId: invoice.id,
    });
    await setInvoiceStatus(facilityId, invoice.id, "balanced");
    expect(
      (await listChargeItems(facilityId, patient.account.id))[0].status,
    ).toBe("paid");
    const heading = await openInvoice(
      page,
      facilityId,
      invoice.id,
      invoice.number,
    );
    await expect(heading.getByText("Balanced", { exact: true })).toBeVisible();

    await test.step("Mark as Cancelled warns first; Cancel stops", async () => {
      const menu = await openInvoiceActions(page);
      await menu.getByRole("menuitem", { name: "Mark as Cancelled" }).click();
      const warning = page.getByRole("alertdialog", {
        name: "Cancel Invoice with Active Payments",
      });
      await expect(warning).toBeVisible();
      await warning.getByRole("button", { name: /^Cancel/ }).click();
      await expect(warning).toBeHidden();
      await expect(
        heading.getByText("Balanced", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Mark as entered in error lists the active payment", async () => {
      const menu = await openInvoiceActions(page);
      await menu
        .getByRole("menuitem", { name: "Mark as entered in error" })
        .click();
      const warning = page.getByRole("alertdialog", {
        name: "Mark as Entered in Error with Active Payments",
      });
      await expect(
        warning.getByText(
          "This invoice has active payments or credit notes. Cancelling this invoice will not automatically cancel those transactions. You may need to cancel the payments or issue refunds as needed.",
        ),
      ).toBeVisible();
      await expect(
        warning.getByText("Active Payments", { exact: true }),
      ).toBeVisible();
      await expect(warning).toContainText(
        new RegExp(`1\\.\\s*${payment.id}\\s*-\\s*Cash\\s*₹500\\.00`),
      );
      await expect(warning).toContainText(/Total\s*₹500\.00/);
      await warning.getByRole("button", { name: /^Proceed/ }).click();
    });

    await test.step("Confirm marks it Entered in Error", async () => {
      const confirm = page.getByRole("alertdialog", { name: "Confirm" });
      await expect(
        confirm.getByText(
          "Are you sure you want to mark this invoice as entered in error?",
        ),
      ).toBeVisible();
      await confirm.getByRole("button", { name: /^Confirm/ }).click();
      await expectToast(page, "Invoice cancelled successfully");
      await expect(
        heading.getByText("Entered in Error", { exact: true }),
      ).toBeVisible();
      await expect(invoiceActionsTrigger(page)).toHaveCount(0);
    });

    await test.step("The Paid item is Billable again; the payment stays active", async () => {
      const row = await openAccountChargeItem(
        page,
        facilityId,
        patient.account.id,
        item.title,
      );
      await expect(row).toContainText("Billable");
      expect(
        (await listChargeItems(facilityId, patient.account.id))[0],
      ).toMatchObject({ status: "billable" });
      const saved = await apiRequest<{ status: string }>(
        "GET",
        `/api/v1/facility/${facilityId}/payment_reconciliation/${payment.id}/`,
      );
      expect(saved.status).toBe("active");
      expect((await getInvoice(facilityId, invoice.id)).status).toBe(
        "entered_in_error",
      );
    });
  });
});

test.describe("Cancel an invoice as a nurse", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("nurse cannot cancel an invoice", async ({ page }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Nurse");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Dialysis"), amount: "1500" },
    ]);
    const invoice = await createDraftInvoice(facilityId, patient.account.id, [
      item.id,
    ]);
    const heading = await openInvoice(
      page,
      facilityId,
      invoice.id,
      invoice.number,
    );

    await test.step("Mark as Cancelled is refused", async () => {
      const menu = await openInvoiceActions(page);
      await menu.getByRole("menuitem", { name: "Mark as Cancelled" }).click();
      await page
        .getByRole("alertdialog", { name: "Confirm" })
        .getByRole("button", { name: /^Confirm/ })
        .click();
      await expectToast(page, "Cannot cancel invoice");
      await expectToast(page, "Failed to cancel invoice");
    });

    await test.step("The invoice stays a draft with its item billed", async () => {
      await page.reload();
      await expect(heading.getByText("Draft", { exact: true })).toBeVisible();
      expect((await getInvoice(facilityId, invoice.id)).status).toBe("draft");
      expect(
        (await listChargeItems(facilityId, patient.account.id))[0].status,
      ).toBe("billed");
    });
  });
});
