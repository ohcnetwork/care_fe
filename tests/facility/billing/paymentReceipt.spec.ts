import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { seedPatientAccount } from "tests/helper/chargeItems";
import { createPaymentRecord, seedIssuedInvoice } from "tests/helper/payments";
import {
  printCalls,
  readPrintedText,
  stubWindowPrint,
} from "tests/helper/printPdf";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

function receiptUrl(paymentId: string) {
  return new RegExp(`/billing/payments/${paymentId}/print$`);
}

async function expectReceiptPreview(page: Page, title: string) {
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
}

test.describe("Print a payment receipt", () => {
  test("opens the receipt preview from the payment and from the invoice", async ({
    page,
  }) => {
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Receipt Patient",
    );
    const patient = await apiRequest<{ name: string }>(
      "GET",
      `/api/v1/patient/${patientId}/`,
    );
    const invoice = await seedIssuedInvoice(facilityId, {
      patientId,
      accountId: account.id,
      title: `E2E Receipt item ${faker.string.alphanumeric(8)}`,
      amount: "450",
    });
    const payment = await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "450",
      tendered: "500",
      reconciliationType: "payment",
      targetInvoiceId: invoice.id,
    });
    await stubWindowPrint(page, { canShare: false });

    await test.step("Print Receipt on the payment opens the preview", async () => {
      await page.goto(`/facility/${facilityId}/billing/payments/${payment.id}`);
      await page
        .getByRole("link", { name: /^Print Receipt/ })
        .first()
        .click();
      await expect(page).toHaveURL(receiptUrl(payment.id));
      await expectReceiptPreview(page, "Payment Receipt");
    });

    await test.step("The receipt names the patient, payment and invoice", async () => {
      const text = await readPrintedText(page);
      // The receipt prints its title in capitals.
      expect(text).toContain("PAYMENT RECEIPT");
      expect(text).toContain(patient.name);
      // A long id can wrap onto two lines of the PDF.
      expect(text.replace(/\s+/g, "")).toContain(payment.id);
      expect(text).toContain("Cash");
      expect(text).toContain(invoice.number);
    });

    await test.step("Print prints and Back returns to the payment", async () => {
      await page.getByRole("button", { name: /^Print/ }).click();
      await expect.poll(() => printCalls(page)).toHaveLength(1);
      await page.getByRole("button", { name: /^Back/ }).click();
      await expect(page).toHaveURL(
        new RegExp(`/billing/payments/${payment.id}$`),
      );
      await expect(
        page.getByText(`Payment ID: ${payment.id}`, { exact: true }),
      ).toBeVisible();
    });

    await test.step("Print in the invoice's payments row opens the same preview", async () => {
      await page.goto(`/facility/${facilityId}/billing/invoices/${invoice.id}`);
      await page
        .getByRole("row")
        .filter({ hasText: payment.id })
        .getByRole("link", { name: "Print" })
        .click();
      await expect(page).toHaveURL(receiptUrl(payment.id));
      await expectReceiptPreview(page, "Payment Receipt");
    });
  });

  test("a credit note opens a Refund Receipt", async ({ page }) => {
    const { account } = await seedPatientAccount(facilityId, "Receipt Patient");
    const creditNote = await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "75",
      isCreditNote: true,
    });
    await stubWindowPrint(page, { canShare: false });

    await test.step("P on the refund opens its receipt", async () => {
      await page.goto(
        `/facility/${facilityId}/billing/payments/${creditNote.id}`,
      );
      await expect(
        page.getByRole("heading", { name: "Refund", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("p");
      await expect(page).toHaveURL(receiptUrl(creditNote.id));
    });

    await test.step("The receipt is a Refund Receipt", async () => {
      await expectReceiptPreview(page, "Refund Receipt");
      const text = await readPrintedText(page);
      expect(text).toContain("REFUND RECEIPT");
      expect(text).not.toContain("PAYMENT RECEIPT");
    });
  });
});
