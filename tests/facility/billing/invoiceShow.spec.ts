import { expect, test } from "@playwright/test";
import { createPayment, issueInvoice } from "tests/helper/billing";
import {
  addDefinitionChargeItems,
  chargeItemTitle,
  createBillingPatient,
  createDraftInvoice,
  invoiceHeading,
  invoiceLines,
  invoiceListRow,
  invoiceSummary,
  openAccountChargeItem,
} from "tests/helper/invoices";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Find and open an invoice (flows/billing/invoice/view-invoice.mdx). The
// locked-invoice case is in invoiceLock.spec.ts.

test.describe("Find and open an invoice", () => {
  const facilityId = getFacilityId();

  test("finds an invoice by number and shows its summary, lines and payments", async ({
    page,
  }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Show");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("X-ray"), amount: "75", quantity: "2" },
    ]);
    const invoice = await createDraftInvoice(facilityId, patient.account.id, [
      item.id,
    ]);
    await issueInvoice(facilityId, invoice.id);
    const payment = await createPayment(facilityId, {
      accountId: patient.account.id,
      amount: "60",
      reconciliationType: "payment",
      targetInvoiceId: invoice.id,
    });

    await test.step("Search Invoice Management by the invoice number", async () => {
      await page.goto(`/facility/${facilityId}/billing/invoices`);
      await page.getByPlaceholder("Search Invoices").fill(invoice.number);
      await expect(page).toHaveURL(/search=/);
      const rows = page.getByRole("rowgroup").last().getByRole("row");
      await expect(rows).toHaveCount(1);
      const cells = invoiceListRow(page, invoice.number).getByRole("cell");
      await expect(cells.nth(0)).toHaveText(invoice.number);
      await expect(cells.nth(2)).toHaveText(patient.account.name);
      await expect(cells.nth(3)).toHaveText("Issued");
      await expect(cells.nth(4)).toHaveText("₹150.00");
    });

    await test.step("A number that matches nothing shows No invoices", async () => {
      await page.getByPlaceholder("Search Invoices").fill(`${invoice.number}9`);
      await expect(page.getByText("No invoices")).toBeVisible();
      await page.getByPlaceholder("Search Invoices").fill(invoice.number);
      await expect(invoiceListRow(page, invoice.number)).toBeVisible();
    });

    await test.step("Open it with See Invoice", async () => {
      await invoiceListRow(page, invoice.number)
        .getByRole("link", { name: "See Invoice" })
        .click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/billing/invoices/${invoice.id}`,
      );
      await expect(
        invoiceHeading(page, invoice.number).getByText("Issued", {
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("The header shows the patient and the account", async () => {
      await expect(
        page.getByRole("link", { name: patient.patientName }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: patient.account.name }),
      ).toHaveAttribute(
        "href",
        `/facility/${facilityId}/billing/account/${patient.account.id}`,
      );
      await expect(page.getByText("Amount Due").locator("..")).toHaveText(
        /Amount Due\s*₹90\.00/,
      );
    });

    await test.step("Invoice Summary: total, payments received and balance due", async () => {
      const summary = invoiceSummary(page);
      await expect(summary).toContainText(/Issued/);
      await expect(summary).toContainText(/Total Amount\s*₹150\.00/);
      await expect(summary).toContainText(/Total Payments Received\s*₹60\.00/);
      await expect(summary).toContainText(/Balance Due\s*₹90\.00/);
    });

    await test.step("Tax Invoice: bill to, issue date and lines", async () => {
      await expect(page.getByText("Tax Invoice")).toBeVisible();
      await expect(
        page.getByRole("paragraph").filter({ hasText: patient.patientName }),
      ).toBeVisible();
      await expect(
        page.getByText("Issue Date:").locator("xpath=following-sibling::p"),
      ).toHaveText(/^\d{2} \w{3}, \d{4} \d{1,2}:\d{2} [AP]M$/);
      const lines = invoiceLines(page);
      await expect(lines.getByRole("columnheader")).toHaveText([
        "#",
        "Item",
        "Performer",
        "Unit Price (₹)",
        "Qty",
        "Discount",
        "Total (₹)",
      ]);
      await expect(
        lines
          .getByRole("row")
          .filter({ hasText: item.title })
          .getByRole("cell"),
      ).toHaveText(["1", item.title, "-", "75.00", "2.00", "0.00", "150.00"]);
    });

    await test.step("Payments Received Against This Invoice", async () => {
      await expect(
        page.getByText("Payments Received Against This Invoice"),
      ).toBeVisible();
      const paymentRow = page.getByRole("row").filter({ hasText: payment.id });
      await expect(paymentRow.getByRole("cell").nth(2)).toHaveText("Cash");
      await expect(paymentRow.getByRole("cell").nth(4)).toHaveText("60.00");
      await expect(
        paymentRow.getByRole("link", { name: "View" }),
      ).toHaveAttribute(
        "href",
        `/facility/${facilityId}/billing/payments/${payment.id}`,
      );
      await expect(page.getByText("Total Received").locator("..")).toHaveText(
        /Total Received\s*₹60\.00/,
      );
    });
  });

  test("opens the invoice from a charge item's invoice number", async ({
    page,
  }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Link");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Ultrasound"), amount: "300" },
    ]);
    const invoice = await createDraftInvoice(facilityId, patient.account.id, [
      item.id,
    ]);

    const row = await openAccountChargeItem(
      page,
      facilityId,
      patient.account.id,
      item.title,
    );
    await row.getByRole("link", { name: invoice.number }).click();

    await expect(page).toHaveURL(
      `/facility/${facilityId}/billing/invoices/${invoice.id}`,
    );
    await expect(
      invoiceHeading(page, invoice.number).getByText("Draft", { exact: true }),
    ).toBeVisible();
    await expect(
      invoiceLines(page).getByRole("row").filter({ hasText: item.title }),
    ).toHaveCount(1);
  });
});
