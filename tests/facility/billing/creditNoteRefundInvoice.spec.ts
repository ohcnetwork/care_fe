import { expect, test } from "@playwright/test";
import {
  createPharmacyPatient,
  dispenseViaApi,
  returnViaApi,
  seedMedicine,
} from "tests/facility/services/pharmacy/pharmacySetup";
import { getInvoice } from "tests/helper/billing";
import { inr } from "tests/helper/chargeItems";
import { invoiceHeading, invoiceSummary } from "tests/helper/invoices";
import {
  gotoPaymentPage,
  paymentRadio,
  selectPaymentLocation,
} from "tests/helper/payments";
import { completeOrder } from "tests/helper/pharmacy";

test.use({ storageState: "tests/.auth/staff.json" });

test("a credit note settles the refund invoice of a medication return", async ({
  page,
}) => {
  // A completed return of 1 of 2 dispensed ₹10 tablets issues a ₹10 refund.
  const patient = await createPharmacyPatient();
  const medicine = await seedMedicine();
  const { orderId } = await dispenseViaApi(patient, medicine, { quantity: 2 });
  await completeOrder(patient.facilityId, orderId, { pay: false });
  const medicationReturn = await returnViaApi(patient, medicine, 1);
  const refundId = medicationReturn.patient_invoice_id!;
  expect(refundId).toBeTruthy();
  const { facilityId } = patient;
  const refund = await getInvoice(facilityId, refundId);
  expect(refund.status).toBe("issued");
  expect(Number(refund.total_gross)).toBe(-10);
  const heading = invoiceHeading(page, refund.number);
  const sheet = page.getByRole("dialog", { name: "Record Credit Note" });
  const record = sheet.getByRole("button", { name: "Record Credit Note" });

  await test.step("Record Credit Note prefills the refund", async () => {
    await gotoPaymentPage(
      page,
      `/facility/${facilityId}/billing/invoices/${refundId}`,
      () => expect(heading).toBeVisible(),
    );
    await expect(heading.getByText("Issued", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /^Record Credit Note/ }).click();
    await expect(
      sheet.getByText(`Recording refund for invoice ${refund.number}`),
    ).toBeVisible();
    await expect(sheet.getByText("Refund Given").locator("..")).toContainText(
      inr(10),
    );
    await expect(sheet.getByLabel("Refund Amount")).toHaveValue("10.00");
  });

  await test.step("Record a cash refund", async () => {
    await selectPaymentLocation(page, sheet);
    await expect(async () => {
      // A checked radio ignores a click; pick others first, in case the
      // form reset after loading.
      await paymentRadio(sheet, "payment-method", "ddpo").click();
      await paymentRadio(sheet, "payment-method", "cash").click();
      await paymentRadio(sheet, "payment-type", "advance").click();
      await paymentRadio(sheet, "payment-type", "payment").click();
      const posted = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname.endsWith("/payment_reconciliation/"),
        { timeout: 5_000 },
      );
      await record.click();
      const response = await posted;
      expect(response.ok(), await response.text()).toBe(true);
    }).toPass({ timeout: 30_000 });
    await expect(
      sheet.getByText("Credit Note Recorded Successfully!"),
    ).toBeVisible();
    await sheet
      .getByRole("button", { name: "Close", exact: true })
      .last()
      .click();
    await expect(sheet).toBeHidden();
  });

  await test.step("The invoice shows the credit note and nothing due", async () => {
    const summary = invoiceSummary(page);
    // A refund invoice totals a negative amount; its credit notes match it.
    await expect(summary).toContainText(/Total Amount\s*-₹10\.00/);
    await expect(summary).toContainText(/Total Credit Notes\s*-₹10\.00/);
    await expect(summary).toContainText(/Balance Due\s*₹0\.00/);
    // The refund invoice lists its credit notes in a table of their own.
    const creditNotes = page.getByRole("table").filter({
      has: page.getByRole("columnheader", { name: "Payment Method" }),
    });
    await expect(
      page.getByText("Credit Notes Issued Against This Invoice"),
    ).toBeVisible();
    const row = creditNotes
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: "View" }) });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Cash");
    await expect(row).toContainText("10.00");
    const saved = await getInvoice(facilityId, refundId);
    expect(Number(saved.total_credit_notes)).toBe(10);
    expect(saved.credit_notes).toHaveLength(1);
  });
});
