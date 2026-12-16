import { expect, type Page, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createInvoice, getInvoice } from "tests/helper/billing";
import { listOrderDispenses } from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";

import {
  addMedicationPicker,
  billPrescribedMedicine,
  closeCollectPayment,
  createPharmacyPatient,
  dispenseViaApi,
  openAccountsOf,
  orderPath,
  orderStatusBadge,
  pickProduct,
  seedMedicine,
  stockOf,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * An order with a Preparation dispense of 2 tablets of one medicine and an On
 * Hold dispense of 1 tablet of another (so their Status columns differ), both
 * charged on a draft invoice of 30.
 */
async function orderWithDraftInvoice() {
  const patient = await createPharmacyPatient();
  const first = await seedMedicine();
  const second = await seedMedicine();
  const cancelledDispense = await dispenseViaApi(patient, first, {
    quantity: 2,
  });
  const keptDispense = await dispenseViaApi(patient, second, {
    quantity: 1,
    orderId: cancelledDispense.orderId,
  });
  await apiRequest("POST", `/api/v1/medication/dispense/upsert/`, {
    datapoints: [
      {
        id: keptDispense.id,
        status: "on_hold",
        category: "outpatient",
        dosage_instruction: [],
      },
    ],
  });
  const [account] = await openAccountsOf(patient);
  const invoice = await createInvoice(patient.facilityId, {
    accountId: account.id,
    chargeItemIds: [
      cancelledDispense.chargeItemId!,
      keptDispense.chargeItemId!,
    ],
  });
  return {
    patient,
    first,
    second,
    keptDispense,
    orderId: cancelledDispense.orderId,
    invoiceId: invoice.id,
  };
}

/** Shows only the dispenses of one medicine. */
async function searchOrder(page: Page, medicine: string) {
  await page.getByPlaceholder("Search", { exact: true }).fill(medicine);
}

const monetary = (page: Page, amount: string) =>
  page.locator(`[data-slot="monetary-value"][data-amount="${amount}"]`);

test.describe("Change items in an open dispense order", () => {
  test("editing a dispense's quantity replaces the dispense", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const { id: originalId, orderId } = await dispenseViaApi(
      patient,
      medicine,
      { quantity: 1 },
    );
    expect(await stockOf(medicine)).toBe(9);

    await page.goto(orderPath(patient, orderId));
    await expect(orderStatusBadge(page)).toHaveText("Status: Draft");
    await expect(monetary(page, "10.00")).toBeVisible();

    const sheet = page.getByRole("dialog", { name: "Edit Dispense" });
    const quantity = sheet.getByRole("spinbutton", { name: "Quantity" });
    const save = sheet.getByRole("button", { name: "Save Changes" });

    await test.step("The sheet shows the dispense being edited", async () => {
      await page.getByRole("button", { name: "Edit Dispense" }).click();
      await expect(
        sheet.getByText("Change the lot or quantity for this dispensed item."),
      ).toBeVisible();
      await expect(
        sheet.getByText(medicine.productKnowledge.name).first(),
      ).toBeVisible();
      await expect(sheet.getByText(medicine.lotNumber).first()).toBeVisible();
      await expect(quantity).toHaveValue("1");
    });

    await test.step("A quantity above the stock cannot be saved", async () => {
      // The 9 tablets in stock plus the 1 the edit gives back
      await expect(quantity).toHaveAttribute("max", "10");
      await quantity.fill("11");
      await expect(sheet.getByText("Insufficient stock")).toBeVisible();
      await expect(save).toBeDisabled();
      await quantity.fill("0");
      await expect(
        sheet.getByText("Quantity must be greater than 0"),
      ).toBeVisible();
      await expect(save).toBeDisabled();
    });

    await test.step("Save a new quantity", async () => {
      await quantity.fill("3");
      await save.click();
      await expectToast(page, "Dispense updated successfully");
      await expect(sheet).toBeHidden();
      await expect(monetary(page, "30.00")).toBeVisible();
    });

    await test.step("The original dispense is cancelled and replaced", async () => {
      const cancelled = page.getByRole("button", {
        name: /^Cancelled Dispenses/,
      });
      await expect(cancelled).toContainText("1");
      await cancelled.click();
      await expect(
        page.getByRole("combobox").filter({ hasText: "Cancelled" }),
      ).toBeDisabled();
      await expect(
        page.getByRole("combobox").filter({ hasText: "Preparation" }),
      ).toBeEnabled();

      const dispenses = await listOrderDispenses(orderId, patient.pharmacy.id);
      const original = dispenses.find(({ id }) => id === originalId);
      const replacement = dispenses.find(({ id }) => id !== originalId);
      expect(original?.status).toBe("cancelled");
      expect(Number(original?.quantity)).toBe(1);
      expect(replacement?.status).toBe("preparation");
      expect(Number(replacement?.quantity)).toBe(3);
      expect(await stockOf(medicine)).toBe(7);
    });
  });

  test("cancelling a dispense returns its stock and takes its charge off the draft invoice", async ({
    page,
  }) => {
    const { patient, first, second, keptDispense, orderId, invoiceId } =
      await orderWithDraftInvoice();
    expect(await stockOf(first)).toBe(8);

    await page.goto(orderPath(patient, orderId));
    await expect(page.getByText("Draft Invoice")).toBeVisible();
    await expect(monetary(page, "30.00")).toBeVisible();

    await test.step("Cancel one dispense from its Status column", async () => {
      await page
        .getByRole("combobox")
        .filter({ hasText: "Preparation" })
        .click();
      await page.getByRole("option", { name: "Cancelled" }).click();
      await expectToast(page, "Medication dispense status updated");
      await expect(
        page.getByRole("button", { name: /^Cancelled Dispenses/ }),
      ).toContainText("1");
    });

    await test.step("Its stock is back and the draft invoice drops its charge", async () => {
      expect(await stockOf(first)).toBe(10);
      expect(await stockOf(second)).toBe(9);
      const draft = await getInvoice(patient.facilityId, invoiceId);
      expect(draft.status).toBe("draft");
      expect(Number(draft.total_gross)).toBe(10);
      expect(draft.charge_items.map(({ id }) => id)).toEqual([
        keptDispense.chargeItemId,
      ]);
      // The banner shows the new total once the page loads again; see
      // "the draft invoice total updates when a dispense is cancelled"
      await page.reload();
      await expect(page.getByText("Draft Invoice")).toBeVisible();
      await expect(monetary(page, "10.00")).toBeVisible();
      await expect(monetary(page, "30.00")).toHaveCount(0);
    });
  });

  // The Status select refreshes only the dispenses, not the invoice, so the
  // Draft Invoice banner keeps the old total until a reload. Expected ₹10.00
  // right after cancelling; actual ₹30.00 (DispenseStatusSelect's onSuccess
  // invalidates only "medication_dispense":
  // src/pages/Facility/services/pharmacy/components/DispenseGroupCard.tsx:274-277).
  test.fixme("the draft invoice total updates when a dispense is cancelled", async ({
    page,
  }) => {
    const { patient, orderId } = await orderWithDraftInvoice();

    await page.goto(orderPath(patient, orderId));
    await expect(monetary(page, "30.00")).toBeVisible();
    await page.getByRole("combobox").filter({ hasText: "Preparation" }).click();
    await page.getByRole("option", { name: "Cancelled" }).click();
    await expectToast(page, "Medication dispense status updated");
    await expect(
      page.getByRole("button", { name: /^Cancelled Dispenses/ }),
    ).toContainText("1");

    await expect(monetary(page, "10.00")).toBeVisible();
    await expect(monetary(page, "30.00")).toHaveCount(0);
  });

  test("adds a medicine to an open order", async ({ page }) => {
    const patient = await createPharmacyPatient();
    const prescribed = await seedMedicine();
    const added = await seedMedicine();
    const { orderId } = await dispenseViaApi(patient, prescribed);

    await test.step("The order has one charge", async () => {
      await page.goto(orderPath(patient, orderId));
      await expect(monetary(page, "10.00")).toBeVisible();
    });

    await test.step("Add a medicine", async () => {
      await pickProduct(
        page,
        addMedicationPicker(page),
        added.productKnowledge.name,
      );
      const sheet = page.getByRole("dialog", { name: "Add Medication" });
      await expect(sheet.getByRole("spinbutton")).toHaveValue("1");
      await sheet.getByRole("button", { name: /^Add Medication/ }).click();
      await expectToast(page, "Medication added successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("Both charges wait for an invoice", async () => {
      await expect(page.getByText("(2 Items)")).toBeVisible();
      await expect(monetary(page, "20.00")).toBeVisible();
      await searchOrder(page, added.productKnowledge.name);
      await expect(
        page.getByRole("combobox").filter({ hasText: "Preparation" }),
      ).toBeVisible();
      expect(await stockOf(added)).toBe(9);
      const dispenses = await listOrderDispenses(orderId, patient.pharmacy.id);
      expect(dispenses).toHaveLength(2);
    });
  });

  test("an issued invoice locks the lot, the quantity and the cancelling statuses", async ({
    page,
  }) => {
    await test.step("Bill the medicine and leave the payment", async () => {
      await billPrescribedMedicine(page);
      await closeCollectPayment(page);
      await expect(page.getByText("Payment Pending")).toBeVisible();
    });

    await test.step("The dispense cannot be edited", async () => {
      await expect(
        page.getByRole("button", { name: "Edit Dispense" }),
      ).toHaveCount(0);
    });

    await test.step("The status offers no cancelling status", async () => {
      await page
        .getByRole("combobox")
        .filter({ hasText: /Preparation|In Progress/ })
        .click();
      const options = page.getByRole("option");
      await expect(options).toHaveText([
        "Preparation",
        "In Progress",
        "On Hold",
        "Completed",
      ]);
      await page.keyboard.press("Escape");
    });
  });
});
