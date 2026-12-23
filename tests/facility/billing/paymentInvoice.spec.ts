import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { addDays, format } from "date-fns";
import { getAccount, getInvoice } from "tests/helper/billing";
import { inr, seedPatientAccount } from "tests/helper/chargeItems";
import {
  gotoPaymentPage,
  paymentRadio,
  seedIssuedInvoice,
  selectPaymentLocation,
} from "tests/helper/payments";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** A fresh account with an issued ₹500 invoice, opened on the invoice page. */
async function openIssuedInvoice(page: Page) {
  const { patientId, account } = await seedPatientAccount(
    facilityId,
    "Invoice Payment",
  );
  const invoice = await seedIssuedInvoice(facilityId, {
    patientId,
    accountId: account.id,
    title: `E2E Invoice item ${faker.string.alphanumeric(8)}`,
    amount: "500",
  });
  await gotoPaymentPage(
    page,
    `/facility/${facilityId}/billing/invoices/${invoice.id}`,
    () =>
      expect(
        page.getByText(`Invoice: ${invoice.number}`, { exact: true }),
      ).toBeVisible(),
  );
  return { account, invoice };
}

/** The Invoice Summary bar of the invoice page. */
function invoiceSummary(page: Page) {
  return page.getByText("Invoice Summary", { exact: true }).locator("../..");
}

/** The Close button in the footer of the payment success view. */
function closeButton(sheet: Locator) {
  // The sheet's header X is also named "Close"; the footer button comes last.
  return sheet.getByRole("button", { name: "Close", exact: true }).last();
}

async function openCollectPayment(page: Page) {
  await page.getByRole("button", { name: /^Record Payment/ }).click();
  const sheet = page.getByRole("dialog", { name: "Collect Payment" });
  // Enabled once the form has its prefilled amount.
  await expect(
    sheet.getByRole("button", { name: "Record Payment" }),
  ).toBeEnabled();
  return sheet;
}

test.describe("Record a payment for an invoice", () => {
  test("a full cash payment balances the invoice", async ({ page }) => {
    const { account, invoice } = await openIssuedInvoice(page);
    await expect(invoiceSummary(page)).toContainText("Issued");
    const sheet = await openCollectPayment(page);

    await test.step("The form shows the invoice total and prefills the payment", async () => {
      await expect(
        sheet.getByText(`Recording payment for invoice ${invoice.number}`),
      ).toBeVisible();
      await expect(sheet.getByText("Invoice Total:")).toContainText(inr(500));
      await expect(sheet.getByText("Amount Due").locator("..")).toContainText(
        inr(500),
      );
      await expect(sheet.getByLabel("Amount Paid")).toHaveValue("500.00");
      await expect(
        paymentRadio(sheet, "payment-type", "payment"),
      ).toBeChecked();
      await expect(paymentRadio(sheet, "issuer-type", "patient")).toBeChecked();
    });

    await test.step("Pay cash with change to return", async () => {
      await paymentRadio(sheet, "payment-method", "cash").click();
      await selectPaymentLocation(page, sheet);
      await sheet.getByLabel("Amount Received").fill("600");
      await expect(sheet.getByText("Change to return:")).toContainText(
        inr(100),
      );
      await sheet.getByRole("button", { name: "Record Payment" }).click();
    });

    await test.step("Care records the payment and balances the invoice", async () => {
      await expect(
        sheet.getByText("Payment Recorded Successfully!"),
      ).toBeVisible();
      await expect(
        sheet.getByText(
          `The payment has been added to Invoice ${invoice.number}.`,
        ),
      ).toBeVisible();
      await expect(
        sheet.getByText("Amount Received").locator(".."),
      ).toContainText(inr(500));
      await expectToast(page, "Invoice marked as balanced");
      await closeButton(sheet).click();
      await expect(sheet).toBeHidden();
    });

    await test.step("The invoice is Balanced and lists the payment", async () => {
      await expect(invoiceSummary(page)).toContainText("Balanced");
      await expect(invoiceSummary(page)).toContainText(`Balance Due${inr(0)}`);
      await expect(
        page.getByText("Payments Received Against This Invoice"),
      ).toBeVisible();
      const paymentRow = page
        .getByRole("row")
        .filter({ has: page.getByRole("link", { name: "View" }) });
      await expect(paymentRow).toHaveCount(1);
      await expect(paymentRow).toContainText("Cash");
      await expect(paymentRow).toContainText("500.00");
      await expect(
        page.getByRole("button", { name: /^Record Payment/ }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Mark as balanced/ }),
      ).toHaveCount(0);
    });

    await test.step("The invoice and account are saved as paid", async () => {
      const saved = await getInvoice(facilityId, invoice.id);
      expect(saved.status).toBe("balanced");
      expect(Number(saved.total_payments)).toBe(500);
      expect(
        Number((await getAccount(facilityId, account.id)).total_paid),
      ).toBe(500);
    });
  });

  test("a partial card payment keeps the invoice issued and lists the payment", async ({
    page,
  }) => {
    const { account, invoice } = await openIssuedInvoice(page);
    const reference = `REF-${faker.string.alphanumeric(8).toUpperCase()}`;
    const sheet = await openCollectPayment(page);

    await test.step("Pay part of the invoice by credit card", async () => {
      await paymentRadio(sheet, "payment-method", "ccca").click();
      await expect(sheet.getByLabel("Amount Received")).toHaveCount(0);
      await selectPaymentLocation(page, sheet);
      await sheet.getByLabel("Amount Paid").fill("200");
      await sheet.getByLabel(/^Reference Number/).fill(reference);
      await sheet.getByRole("button", { name: "Record Payment" }).click();
    });

    await test.step("Care records the payment without balancing the invoice", async () => {
      await expect(
        sheet.getByText("Payment Recorded Successfully!"),
      ).toBeVisible();
      await expect(
        sheet.getByText(`Payment Method: Credit Card`),
      ).toBeVisible();
      await expect(
        sheet.getByText(`Reference Number #${reference}`),
      ).toBeVisible();
      // The invoice still has a balance, so it can't be marked balanced here.
      await expect(
        sheet.getByRole("button", { name: /Mark as balanced|Processing/ }),
      ).toHaveCount(0);
      await closeButton(sheet).click();
    });

    await test.step("The invoice stays Issued and lists the payment", async () => {
      await expect(invoiceSummary(page)).toContainText("Issued");
      await expect(invoiceSummary(page)).toContainText(
        `Total Payments Received${inr(200)}`,
      );
      await expect(invoiceSummary(page)).toContainText(
        `Balance Due${inr(300)}`,
      );
      const paymentRow = page
        .getByRole("row")
        .filter({ has: page.getByRole("link", { name: "View" }) });
      await expect(paymentRow).toContainText("Credit Card");
      await expect(paymentRow).toContainText(reference);
      await expect(paymentRow).toContainText("200.00");
      await expect(
        page.getByRole("button", { name: /^Record Payment/ }),
      ).toBeVisible();
      expect((await getInvoice(facilityId, invoice.id)).status).toBe("issued");
      expect(
        Number((await getAccount(facilityId, account.id)).total_paid),
      ).toBe(200);
    });
  });

  test("refuses a payment date in the future", async ({ page }) => {
    const { invoice } = await openIssuedInvoice(page);
    let posts = 0;
    page.on("request", (sent) => {
      if (
        sent.method() === "POST" &&
        sent.url().endsWith("/payment_reconciliation/")
      )
        posts++;
    });
    const sheet = await openCollectPayment(page);
    const paymentDate = sheet.getByLabel("Payment Date");

    await test.step("Record a cash payment dated tomorrow", async () => {
      await paymentRadio(sheet, "payment-method", "cash").click();
      await selectPaymentLocation(page, sheet);
      await paymentDate.fill(
        format(addDays(new Date(), 1), "yyyy-MM-dd'T'HH:mm"),
      );
      await sheet.getByRole("button", { name: "Record Payment" }).click();
    });

    await test.step("The date input blocks the submit", async () => {
      // The date input's max (now) blocks the submit before the form's own
      // "Payment date cannot be in the future" check runs.
      expect(
        await paymentDate.evaluate(
          (input: HTMLInputElement) => input.validity.rangeOverflow,
        ),
      ).toBe(true);
      await expect(
        sheet.getByRole("button", { name: "Record Payment" }),
      ).toBeVisible();
      await expect(
        sheet.getByText("Payment Recorded Successfully!"),
      ).toHaveCount(0);
      expect(posts).toBe(0);
      expect((await getInvoice(facilityId, invoice.id)).payments).toHaveLength(
        0,
      );
    });
  });
});
