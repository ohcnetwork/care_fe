import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { getAccount, getInvoice, setInvoiceStatus } from "tests/helper/billing";
import { inr, seedPatientAccount } from "tests/helper/chargeItems";
import {
  createPaymentRecord,
  getPayment,
  seedIssuedInvoice,
} from "tests/helper/payments";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

async function openPayment(page: Page, paymentId: string) {
  await page.goto(`/facility/${facilityId}/billing/payments/${paymentId}`);
  await expect(
    page.getByText(`Payment ID: ${paymentId}`, { exact: true }),
  ).toBeVisible();
}

/** The status, outcome, method and type badges under the payment heading. */
function headerBadges(page: Page) {
  return page.getByText(/^Payment ID:/).locator("..");
}

test.describe("Cancel a payment", () => {
  test("cancels a payment after typing the confirmation and updates totals", async ({
    page,
  }) => {
    const { account } = await seedPatientAccount(facilityId, "Payment Cancel");
    const payment = await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "400",
    });
    await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "100",
    });
    expect(Number((await getAccount(facilityId, account.id)).total_paid)).toBe(
      500,
    );
    await openPayment(page, payment.id);
    await expect(headerBadges(page)).toContainText("Active");

    const dialog = page.getByRole("alertdialog", {
      name: "Confirm Cancel Payment",
    });
    const proceed = dialog.getByRole("button", { name: "Proceed" });

    await test.step("C opens the confirmation; Proceed needs the exact text", async () => {
      await page.keyboard.press("c");
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(
        "Are you sure you want to mark this payment as cancelled? This will permanently update the payment status and cannot be reversed.",
      );
      await expect(dialog).toContainText("This action cannot be undone.");
      const confirmation = dialog.getByRole("textbox");
      await expect(proceed).toBeDisabled();
      await confirmation.fill("cancel payment");
      await expect(proceed).toBeDisabled();
      await confirmation.fill("Cancel Payment");
      await expect(proceed).toBeEnabled();
    });

    await test.step("Proceed cancels the payment", async () => {
      await proceed.click();
      await expectToast(page, "Payment status updated");
      await expect(dialog).toBeHidden();
      await expect(headerBadges(page)).toContainText("Cancelled");
      await expect(page.getByText("Payment Cancelled")).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Mark as Cancelled/ }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Mark as entered in error/ }),
      ).toHaveCount(0);
    });

    await test.step("The account's Total Paid drops by the payment", async () => {
      await page.getByRole("link", { name: /^View Account/ }).click();
      await expect(page).toHaveURL(
        new RegExp(`/billing/account/${account.id}`),
      );
      await expect(
        page.getByText("Total Paid", { exact: true }).locator(".."),
      ).toContainText(inr(100));
    });

    expect((await getPayment(facilityId, payment.id)).status).toBe("cancelled");
    expect(Number((await getAccount(facilityId, account.id)).total_paid)).toBe(
      100,
    );
  });

  test("marks an invoice payment entered in error; the invoice stays balanced", async ({
    page,
  }) => {
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Payment Cancel",
    );
    const invoice = await seedIssuedInvoice(facilityId, {
      patientId,
      accountId: account.id,
      title: `E2E Balanced item ${faker.string.alphanumeric(8)}`,
      amount: "300",
    });
    const payment = await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "300",
      reconciliationType: "payment",
      targetInvoiceId: invoice.id,
    });
    await setInvoiceStatus(facilityId, invoice.id, "balanced");
    await openPayment(page, payment.id);

    await test.step("E marks the payment entered in error", async () => {
      const dialog = page.getByRole("alertdialog", {
        name: "Confirm Mark as Entered in Error",
      });
      await page.keyboard.press("e");
      await expect(dialog).toContainText(
        "Are you sure you want to mark this payment as entered in error?",
      );
      await dialog.getByRole("textbox").fill("Mark as Error");
      await dialog.getByRole("button", { name: "Proceed" }).click();
      await expectToast(page, "Payment status updated");
      await expect(headerBadges(page)).toContainText("Entered in Error");
      await expect(
        page.getByRole("button", { name: /^Mark as Cancelled/ }),
      ).toHaveCount(0);
    });

    await test.step("The invoice stays balanced without the payment", async () => {
      await page
        .getByRole("link", { name: /^View Invoice/ })
        .first()
        .click();
      await expect(
        page.getByText(`Invoice: ${invoice.number}`, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Invoice Summary", { exact: true }).locator("../.."),
      ).toContainText("Balanced");
      await expect(
        page.getByText("Payments Received Against This Invoice"),
      ).toHaveCount(0);
      expect((await getInvoice(facilityId, invoice.id)).status).toBe(
        "balanced",
      );
      expect(
        Number((await getAccount(facilityId, account.id)).total_paid),
      ).toBe(0);
    });
  });
});

test.describe("Cancel a payment without Can Destroy Payment Reconciliation", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse cannot cancel a payment", async ({ page }) => {
    const { account } = await seedPatientAccount(facilityId, "Payment Cancel");
    const payment = await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "250",
    });
    await openPayment(page, payment.id);

    await test.step("Mark as Cancelled is refused", async () => {
      await page.getByRole("button", { name: /^Mark as Cancelled/ }).click();
      const dialog = page.getByRole("alertdialog", {
        name: "Confirm Cancel Payment",
      });
      await dialog.getByRole("textbox").fill("Cancel Payment");
      await dialog.getByRole("button", { name: "Proceed" }).click();
      await expectToast(
        page,
        "User does not have permission to cancel payment reconciliation",
      );
    });

    await test.step("The payment stays active", async () => {
      await page.reload();
      await expect(headerBadges(page)).toContainText("Active");
      await expect(
        page.getByRole("button", { name: /^Mark as Cancelled/ }),
      ).toBeVisible();
      expect((await getPayment(facilityId, payment.id)).status).toBe("active");
    });
  });
});
