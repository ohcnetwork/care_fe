import { expect, type Page, test } from "@playwright/test";
import { getInvoice } from "tests/helper/billing";
import { getDispenseOrder, listOrderDispenses } from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";

import {
  billPrescribedMedicine,
  closeCollectPayment,
  createPharmacyPatient,
  dispenseOrdersPath,
  dispenseStatusOf,
  dispenseViaApi,
  orderPath,
  orderStatusBadge,
  type PharmacyPatient,
  prescribe,
  seedMedicine,
  stockOf,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

async function openCancelDialog(
  page: Page,
  action: "Mark as Abandoned" | "Mark as entered in error",
) {
  await page.getByRole("button", { name: "More Actions" }).click();
  await page.getByRole("menuitem", { name: action }).click();
  const dialog = page.getByRole("alertdialog", { name: action });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The medicine's Dispense Status on the Prescription Preview. */
async function expectPreviewDispenseStatus(
  page: Page,
  patient: PharmacyPatient,
  prescriptionId: string,
  status: "Incomplete" | "Partial" | "Complete",
) {
  await page.goto(
    `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/prescriptions/${prescriptionId}`,
  );
  await expect(
    page.getByRole("heading", { name: "Prescription Preview" }),
  ).toBeVisible();
  await expect(page.getByText(status, { exact: true })).toBeVisible();
}

test.describe("Cancel a dispense order", () => {
  test("an issued invoice blocks cancelling; abandoning after cancelling it restores stock", async ({
    page,
  }) => {
    const { patient, medicine, prescription, dispenseOrderId, invoiceId } =
      await billPrescribedMedicine(page, { tablets: 2 });
    const invoice = await getInvoice(patient.facilityId, invoiceId);
    expect(await stockOf(medicine)).toBe(8);
    await closeCollectPayment(page);

    await test.step("The issued invoice blocks abandoning the order", async () => {
      const dialog = await openCancelDialog(page, "Mark as Abandoned");
      await expect(dialog).toContainText(
        `This dispense order cannot be cancelled because invoice ${invoice.number} is in Issued state. Cancel or revert the invoice first to proceed.`,
      );
      await expect(dialog.getByRole("button", { name: "Confirm" })).toHaveCount(
        0,
      );
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toBeHidden();
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
    });

    await test.step("Cancel the invoice", async () => {
      await page
        .getByRole("group")
        .filter({ has: page.getByRole("button", { name: /^Collect Payment/ }) })
        .getByRole("button")
        .nth(1)
        .click();
      await page.getByRole("menuitem", { name: "Cancel Invoice" }).click();
      const confirm = page.getByRole("alertdialog", { name: "Confirm" });
      await expect(
        confirm.getByText(
          "Are you sure you want to mark this invoice as cancelled?",
        ),
      ).toBeVisible();
      await confirm.getByRole("button", { name: /^Confirm/ }).click();
      await expectToast(page, "Invoice cancelled successfully");
      await expect(page.getByText("Invoice Not Generated")).toBeVisible();
      await expect(page.getByText("(1 Item)")).toBeVisible();
      expect((await getInvoice(patient.facilityId, invoiceId)).status).toBe(
        "cancelled",
      );
    });

    await test.step("Abandon the order", async () => {
      const dialog = await openCancelDialog(page, "Mark as Abandoned");
      await expect(dialog).toContainText(
        "Are you sure you want to mark this delivery order as abandoned?",
      );
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expect(dialog).toBeHidden();
      await expect(orderStatusBadge(page)).toHaveText("Status: Abandoned");
    });

    await test.step("The abandoned order offers only its next actions", async () => {
      await expect(
        page.getByRole("button", { name: /^Complete Dispense/ }),
      ).toBeHidden();
      await expect(
        page.getByRole("button", { name: /^Put on hold/ }),
      ).toBeHidden();
      await expect(page.getByRole("link", { name: "Print" })).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Prescription Queue" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Go to Dispenses" }),
      ).toBeVisible();
      await expect(page.getByText("No active dispenses")).toBeVisible();
      await expect(page.getByText("Cancelled Dispenses")).toBeVisible();
      await expect(
        page.getByRole("combobox").filter({ hasText: "Cancelled" }),
      ).toBeDisabled();
      await expect(page.getByText("Invoice Not Generated")).toBeHidden();
    });

    await test.step("The stock and the prescription are restored", async () => {
      expect(await stockOf(medicine)).toBe(10);
      const dispenses = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      expect(dispenses.map(({ status }) => status)).toEqual(["cancelled"]);
      expect(dispenses[0].charge_item?.status).toBe("aborted");
      expect(await dispenseStatusOf(patient, prescription.id)).toBe(
        "incomplete",
      );
      await expectPreviewDispenseStatus(
        page,
        patient,
        prescription.prescriptionId,
        "Incomplete",
      );
    });

    await test.step("The order is listed under History", async () => {
      await page.goto(dispenseOrdersPath(patient, "history"));
      const row = page.getByRole("row").filter({ hasText: patient.name });
      await expect(row).toHaveCount(1);
      await expect(
        row.getByRole("cell", { name: "Abandoned", exact: true }),
      ).toBeVisible();
    });
  });

  test("marks an order entered in error", async ({ page }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const prescription = await prescribe(patient, medicine, {
      frequency: "QD",
      bounds: { bounds_duration: { value: "3", unit: "d" } },
    });
    const { orderId } = await dispenseViaApi(patient, medicine, {
      quantity: 3,
      requestId: prescription.id,
    });
    expect(await stockOf(medicine)).toBe(7);
    expect(await dispenseStatusOf(patient, prescription.id)).toBe("complete");

    await page.goto(orderPath(patient, orderId));
    await expect(orderStatusBadge(page)).toHaveText("Status: Draft");

    await test.step("Mark the order entered in error", async () => {
      const dialog = await openCancelDialog(page, "Mark as entered in error");
      await expect(dialog).toContainText(
        "Are you sure you want to mark this delivery order as entered in error?",
      );
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expect(dialog).toBeHidden();
      await expect(orderStatusBadge(page)).toHaveText(
        "Status: Entered in Error",
      );
      await expect(page.getByText("No active dispenses")).toBeVisible();
      await expect(
        page.getByRole("combobox").filter({ hasText: "Entered in Error" }),
      ).toBeDisabled();
    });

    await test.step("The stock and the prescription are restored", async () => {
      expect((await getDispenseOrder(patient.facilityId, orderId)).status).toBe(
        "entered_in_error",
      );
      expect(await stockOf(medicine)).toBe(10);
      const dispenses = await listOrderDispenses(orderId, patient.pharmacy.id);
      expect(dispenses.map(({ status }) => status)).toEqual([
        "entered_in_error",
      ]);
      expect(await dispenseStatusOf(patient, prescription.id)).toBe(
        "incomplete",
      );
      await expectPreviewDispenseStatus(
        page,
        patient,
        prescription.prescriptionId,
        "Incomplete",
      );
    });
  });
});
