import { expect, type Page, test } from "@playwright/test";
import { getInvoice } from "tests/helper/billing";
import { paymentRadio, selectPaymentLocation } from "tests/helper/payments";
import { getDispenseOrder } from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";

import {
  billPrescribedMedicine,
  orderStatusBadge,
  retryLockedBillingWrites,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

/** Where the cash is received: a location of the admin's own. */
const PAYMENT_LOCATION = "Bio-Chemistry Lab";

const monetary = (page: Page, amount: string) =>
  page.locator(`[data-slot="monetary-value"][data-amount="${amount}"]`);

test.describe("Settle a partly paid dispense order", () => {
  test("a partial payment keeps the order unpaid; Mark as balanced lets it complete", async ({
    page,
  }) => {
    await retryLockedBillingWrites(page);
    // 2 tablets at 10: an invoice of 20
    const { patient, dispenseOrderId, invoiceId } =
      await billPrescribedMedicine(page, { tablets: 2 });
    const invoice = await getInvoice(patient.facilityId, invoiceId);
    const sheet = page.getByRole("dialog", { name: "Collect Payment" });
    const completeDispense = page.getByRole("button", {
      name: "Complete Dispense",
    });
    const collectPayment = page.getByRole("button", {
      name: "Collect Payment",
    });

    await test.step("Record a partial cash payment of 5", async () => {
      await expect(
        sheet.getByText(`Recording payment for Invoice ${invoice.number}`),
      ).toBeVisible();
      await expect(
        sheet.getByRole("button", { name: "Record Payment" }),
      ).toBeEnabled();
      await paymentRadio(sheet, "payment-method", "cash").click();
      await selectPaymentLocation(page, sheet, PAYMENT_LOCATION);
      await sheet.getByLabel("Amount Paid").fill("5");
      await sheet.getByLabel("Amount Received").fill("5");
      await sheet.getByRole("button", { name: "Record Payment" }).click();
      await expect(
        sheet.getByText("Payment Recorded Successfully!"),
      ).toBeVisible();
      // Still owed, so the sheet offers no Mark as balanced
      await expect(
        sheet.getByRole("button", { name: /Mark as balanced/ }),
      ).toHaveCount(0);
      await sheet
        .getByRole("button", { name: "Close", exact: true })
        .last()
        .click();
      await expect(sheet).toBeHidden();
    });

    await test.step("The order shows Payment Pending with 15 due", async () => {
      await expect(page.getByText("Payment Pending")).toBeVisible();
      await expect(page.getByText("Amount Paid:")).toBeVisible();
      await expect(monetary(page, "5.00")).toBeVisible();
      await expect(page.getByText("Amount Due:")).toBeVisible();
      await expect(monetary(page, "15.00")).toBeVisible();
      await expect(
        page.getByText(
          "Settle all pending invoices before completing the dispense.",
        ),
      ).toBeVisible();
      await expect(completeDispense).toBeDisabled();
      const saved = await getInvoice(patient.facilityId, invoiceId);
      expect(saved.status).toBe("issued");
      expect(Number(saved.total_payments)).toBe(5);
    });

    await test.step("Mark the invoice as balanced from the arrow next to Collect Payment", async () => {
      await page
        .getByRole("group")
        .filter({ has: collectPayment })
        .locator('[aria-haspopup="menu"]')
        .click();
      await page.getByRole("menuitem", { name: "Mark as balanced" }).click();
      const confirm = page.getByRole("alertdialog", { name: "Confirm" });
      await expect(confirm).toBeVisible();
      await confirm.getByRole("button", { name: "Confirm" }).click();
      await expectToast(page, "Invoice marked as balanced");
      await expect(confirm).toBeHidden();
    });

    await test.step("The order is Balanced and can be completed", async () => {
      await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
      await expect(page.getByText("Payment Pending")).toHaveCount(0);
      await expect(collectPayment).toHaveCount(0);
      await expect(completeDispense).toBeEnabled();
      expect((await getInvoice(patient.facilityId, invoiceId)).status).toBe(
        "balanced",
      );

      await completeDispense.click();
      await expect(page.getByText("Dispense Completed!")).toBeVisible();
      await expect(orderStatusBadge(page)).toHaveText("Status: Completed");
      expect(
        (await getDispenseOrder(patient.facilityId, dispenseOrderId)).status,
      ).toBe("completed");
    });
  });
});
