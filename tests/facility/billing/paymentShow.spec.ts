import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { inr, seedPatientAccount } from "tests/helper/chargeItems";
import { createPaymentRecord, seedIssuedInvoice } from "tests/helper/payments";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** The value next to a label of the payment page, e.g. "Amount Tendered". */
function infoItem(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator("..");
}

async function openPayment(page: Page, paymentId: string) {
  await page.goto(`/facility/${facilityId}/billing/payments/${paymentId}`);
  await expect(
    page.getByText(`Payment ID: ${paymentId}`, { exact: true }),
  ).toBeVisible();
}

test.describe("View a payment", () => {
  test("shows an invoice payment with its cash details and links to its invoice and account", async ({
    page,
  }) => {
    const note = `Paid at the counter ${faker.string.alphanumeric(6)}`;
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Payment Show",
    );
    const patient = await apiRequest<{ name: string }>(
      "GET",
      `/api/v1/patient/${patientId}/`,
    );
    const invoice = await seedIssuedInvoice(facilityId, {
      patientId,
      accountId: account.id,
      title: `E2E Shown item ${faker.string.alphanumeric(8)}`,
      amount: "450",
    });
    const payment = await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "450",
      tendered: "500",
      reconciliationType: "payment",
      targetInvoiceId: invoice.id,
      note,
    });
    await openPayment(page, payment.id);

    await test.step("Heading, badges and amounts", async () => {
      await expect(
        page.getByRole("heading", { name: "Payment", exact: true }),
      ).toBeVisible();
      const badges = page
        .getByText(/^Payment ID:/)
        .locator("xpath=following-sibling::div[1]");
      for (const badge of ["Active", "Complete", "Cash", "Payment"]) {
        await expect(badges.getByText(badge, { exact: true })).toBeVisible();
      }
      await expect(infoItem(page, "Patient Name")).toContainText(patient.name);
      await expect(infoItem(page, "Payment Amount")).toContainText(inr(450));
    });

    await test.step("Cash Transaction Details and notes", async () => {
      await expect(page.getByText("Cash Transaction Details")).toBeVisible();
      await expect(infoItem(page, "Amount Tendered")).toContainText(inr(500));
      await expect(infoItem(page, "Change Returned")).toContainText(inr(50));
      await expect(page.getByText(note)).toBeVisible();
      await expect(
        page.getByText("Payment Recorded", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Payment Cancelled")).toHaveCount(0);
    });

    await test.step("The Related Invoice section", async () => {
      await expect(page.getByText("Related Invoice")).toBeVisible();
      await expect(
        page.getByText(`${invoice.number} (#${invoice.id})`),
      ).toBeVisible();
      await expect(infoItem(page, "Invoice Amount")).toContainText(inr(450));
    });

    await test.step("V opens the invoice and A opens the account", async () => {
      await page.keyboard.press("v");
      await expect(page).toHaveURL(
        new RegExp(`/billing/invoices/${invoice.id}$`),
      );
      await expect(
        page.getByText(`Invoice: ${invoice.number}`, { exact: true }),
      ).toBeVisible();

      await openPayment(page, payment.id);
      await page.keyboard.press("a");
      await expect(page).toHaveURL(
        new RegExp(`/billing/account/${account.id}`),
      );
      await expect(page.getByText(account.name, { exact: true })).toBeVisible();
    });
  });

  test("shows a credit note as a refund", async ({ page }) => {
    const { account } = await seedPatientAccount(facilityId, "Payment Show");
    const creditNote = await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "75",
      isCreditNote: true,
    });
    await openPayment(page, creditNote.id);

    await test.step("The page shows the refund amounts only", async () => {
      await expect(
        page.getByRole("heading", { name: "Refund", exact: true }),
      ).toBeVisible();
      await expect(infoItem(page, "Refund Amount")).toContainText(inr(75));
      await expect(infoItem(page, "Amount Tendered")).toContainText(inr(75));
      await expect(page.getByText("Change Returned")).toHaveCount(0);
      await expect(page.getByText("Payment Amount")).toHaveCount(0);
      await expect(page.getByText("Related Invoice")).toHaveCount(0);
    });
  });
});
