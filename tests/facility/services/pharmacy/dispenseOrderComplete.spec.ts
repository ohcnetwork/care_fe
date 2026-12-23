import { expect, test } from "@playwright/test";
import { getInvoice } from "tests/helper/billing";
import { selectPaymentLocation } from "tests/helper/payments";
import { getDispenseOrder, listOrderDispenses } from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";

import {
  billPrescribedMedicine,
  closeCollectPayment,
  createPharmacyPatient,
  dispenseOrdersPath,
  dispenseViaApi,
  orderPath,
  orderStatusBadge,
  retryLockedBillingWrites,
  seedMedicine,
  stockOf,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

/** Where the cash is received: a location of the admin's own. */
const PAYMENT_LOCATION = "Bio-Chemistry Lab";

test.describe("Collect payment and complete a dispense order", () => {
  test("collects the payment, then completes the order", async ({ page }) => {
    const { patient, medicine, dispenseOrderId, invoiceId } =
      await billPrescribedMedicine(page, { tablets: 2 });
    const invoice = await getInvoice(patient.facilityId, invoiceId);
    const footer = page.getByText(
      "Settle all pending invoices before completing the dispense.",
    );
    const completeDispense = page.getByRole("button", {
      name: "Complete Dispense",
    });

    await test.step("Before payment, the order cannot be completed", async () => {
      await closeCollectPayment(page);
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
      await expect(page.getByText("Payment Pending")).toBeVisible();
      await expect(page.getByText("Invoice Generated")).toBeVisible();
      await expect(
        page.locator(`[data-slot="monetary-value"][data-amount="20.00"]`),
      ).toHaveCount(2);
      await expect(footer).toBeVisible();
      await expect(completeDispense).toBeDisabled();
      expect(await stockOf(medicine)).toBe(8);
    });

    await test.step("Collect the payment in cash", async () => {
      await page.getByRole("button", { name: "Collect Payment" }).click();
      const sheet = page.getByRole("dialog", { name: "Collect Payment" });
      await expect(
        sheet.getByText(`Recording payment for Invoice ${invoice.number}`),
      ).toBeVisible();
      // Record Payment (its amount prefilled) is enabled once the extension
      // schemas are in; the form resets when they arrive.
      await expect(
        sheet.getByRole("button", { name: "Record Payment" }),
      ).toBeEnabled();
      await sheet.getByRole("radio", { name: "payment-method-cash" }).click();
      await selectPaymentLocation(page, sheet, PAYMENT_LOCATION);
      await expect(
        sheet.getByRole("textbox", { name: "Amount Paid" }),
      ).toHaveValue("20.00");
      await sheet.getByRole("button", { name: "Record Payment" }).click();
      await expect(
        sheet.getByText("Payment Recorded Successfully!"),
      ).toBeVisible();
      await expect(
        sheet.getByText(
          `The payment has been added to Invoice ${invoice.number}.`,
        ),
      ).toBeVisible();
      await expectToast(page, "Invoice marked as balanced");
      await sheet.locator('[data-slot="sheet-close"]').click();
      await expect(sheet).toBeHidden();
    });

    await test.step("The order shows the payment as collected", async () => {
      await expect(page.getByText("Fully Paid")).toBeVisible();
      await expect(page.getByText("Cash Collected")).toBeVisible();
      await expect(page.getByText("Payment has been collected.")).toBeVisible();
      await expect(
        page.getByText("Complete dispense to proceed."),
      ).toBeVisible();
      await expect(footer).toBeHidden();
      expect((await getInvoice(patient.facilityId, invoiceId)).status).toBe(
        "balanced",
      );
    });

    await test.step("Complete the dispense", async () => {
      await completeDispense.click();
      await expect(page.getByText("Dispense Completed!")).toBeVisible();
      await expect(page.getByText("Next pharmacy action?")).toBeVisible();
      await expect(orderStatusBadge(page)).toHaveText("Status: Completed");
      await expect(completeDispense).toBeHidden();
      // The dispense is Completed and its status can no longer be changed
      await expect(
        page.getByRole("combobox").filter({ hasText: "Completed" }),
      ).toBeDisabled();
    });

    await test.step("The order stays completed and moves to History", async () => {
      const dispenses = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      expect(dispenses.map(({ status }) => status)).toEqual(["completed"]);
      expect(
        (await getDispenseOrder(patient.facilityId, dispenseOrderId)).status,
      ).toBe("completed");
      // Completing hands over what was billed: stock is unchanged by it
      expect(await stockOf(medicine)).toBe(8);

      await page.goto(dispenseOrdersPath(patient, "pending"));
      await expect(page.getByText("No Dispense Orders Found")).toBeVisible();
      await page.getByRole("tab", { name: "History", exact: true }).click();
      const row = page.getByRole("row").filter({ hasText: patient.name });
      await expect(row).toHaveCount(1);
      await expect(
        row.getByRole("cell", { name: "Completed", exact: true }),
      ).toBeVisible();
    });
  });

  test("Mark as In Progress starts a draft order and Issue Invoice bills it", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    // A dispense from the encounter: a Draft order whose charge has no invoice
    const { orderId } = await dispenseViaApi(patient, medicine, {
      quantity: 3,
    });
    // Issue Invoice creates the invoice on the fixture facility, whose
    // numbering other specs lock while they bill.
    await retryLockedBillingWrites(page, patient.facilityId);

    await page.goto(orderPath(patient, orderId));

    await test.step("A draft order has no invoice yet", async () => {
      await expect(orderStatusBadge(page)).toHaveText("Status: Draft");
      await expect(page.getByText("Invoice Not Generated")).toBeVisible();
      await expect(page.getByText("(1 Item)")).toBeVisible();
      await expect(
        page.locator(`[data-slot="monetary-value"][data-amount="30.00"]`),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox").filter({ hasText: "Preparation" }),
      ).toBeVisible();
    });

    await test.step("Mark as In Progress", async () => {
      await page.getByRole("button", { name: "Mark as In Progress" }).click();
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
      await expect(
        page.getByRole("combobox").filter({ hasText: "In Progress" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Mark as In Progress" }),
      ).toBeHidden();
      expect((await getDispenseOrder(patient.facilityId, orderId)).status).toBe(
        "in_progress",
      );
    });

    await test.step("Issue Invoice opens the payment sheet", async () => {
      await page.getByRole("button", { name: "Issue Invoice" }).click();
      await expectToast(page, "Invoice issued successfully");
      await expect(
        page.getByRole("dialog", { name: "Collect Payment" }),
      ).toBeVisible();
      await closeCollectPayment(page);
      await expect(page.getByText("Payment Pending")).toBeVisible();
      await expect(page.getByText("Invoice Not Generated")).toBeHidden();
      const [dispense] = await listOrderDispenses(orderId, patient.pharmacy.id);
      expect(dispense.charge_item?.paid_invoice?.status).toBe("issued");
    });
  });
});
