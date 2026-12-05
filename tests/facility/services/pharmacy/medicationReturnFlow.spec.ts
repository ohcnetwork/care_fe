import { expect, type Page, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { getInvoice } from "tests/helper/billing";
import { completeOrder } from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";

import {
  billPrescribedMedicine,
  createPharmacyPatient,
  dispenseOrdersPath,
  dispenseViaApi,
  getMedicationReturn,
  medicationReturnsOf,
  orderPath,
  type PharmacyPatient,
  returnViaApi,
  seedMedicine,
  stockOf,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

/** The id of the medication return the page shows. */
function returnIdOf(page: Page) {
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

/** The status badge in the details card of a medication return. */
function returnStatus(page: Page) {
  return page
    .locator('[data-slot="card"]')
    .filter({ hasText: "Return To" })
    .locator('[data-slot="badge"]');
}

/**
 * Clicks Mark as Completed until the backend takes it. Completing a return
 * issues its refund invoice, and the backend locks the facility's invoice
 * numbering without waiting: while another worker writes an invoice it
 * answers 423 Locked and changes nothing, so the click can be repeated.
 */
async function markReturnCompleted(page: Page, returnId: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          new URL(response.url()).pathname.endsWith(
            `/order/delivery/${returnId}/`,
          ),
      ),
      page.getByRole("button", { name: /^Mark as Completed/ }).click(),
    ]);
    if (response.status() !== 423) {
      expect(response.ok(), await response.text()).toBe(true);
      return;
    }
  }
  throw new Error("The return stayed locked after 4 attempts");
}

/** Creates the return from the Create Medication Return sheet. */
async function createReturn(page: Page, patient: PharmacyPatient) {
  const sheet = page.getByRole("dialog", { name: "Create Medication Return" });
  await expect(
    sheet.getByText(`Create a medication return order for ${patient.name}`),
  ).toBeVisible();
  await expect(sheet.getByRole("textbox", { name: "Name" })).toHaveValue(
    `Medication Return - ${patient.name}`,
  );
  await sheet.getByRole("button", { name: "Create Return" }).click();
  await expectToast(page, "Medication return created successfully");
  await expect(
    page.getByRole("heading", { name: `Medication Return - ${patient.name}` }),
  ).toBeVisible();
}

test.describe("Return dispensed medicines", () => {
  test("returns a dispensed medicine into stock with a refund invoice", async ({
    page,
  }) => {
    test.slow();
    const { patient, medicine, dispenseOrderId } = await billPrescribedMedicine(
      page,
      { tablets: 2 },
    );
    await completeOrder(patient.facilityId, dispenseOrderId);
    expect(await stockOf(medicine)).toBe(8);
    const status = returnStatus(page);

    await test.step("Start the return from the completed order", async () => {
      await page.goto(orderPath(patient, dispenseOrderId));
      await expect(page.getByText("Dispense Completed!")).toBeVisible();
      await page.getByRole("button", { name: "Medication Return" }).click();
      await createReturn(page, patient);
      await expect(page).toHaveURL(
        new RegExp(`[?&]dispenseOrderIds=${dispenseOrderId}`),
      );
      await expect(page.getByText(`Return for ${patient.name}`)).toBeVisible();
      await expect(status).toHaveText("Draft");
      await expect(
        page.getByText(
          "No items added yet. Use the selector below to add items.",
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Mark as Approved/ }),
      ).toBeDisabled();
    });

    await test.step("Load the item from the order", async () => {
      await page
        .getByRole("button", { name: /^Load from order \(1 Items\)/ })
        .click();
      const dialog = page.getByRole("dialog", { name: "Select Items to Add" });
      const row = dialog
        .getByRole("row")
        .filter({ hasText: medicine.productKnowledge.name });
      await expect(row).toContainText(`Lot: ${medicine.lotNumber}`);
      await expect(row.getByRole("cell").last()).toHaveText("2");
      const done = dialog.getByRole("button", { name: /^Done/ });
      await expect(done).toBeDisabled();
      await row.getByRole("checkbox").check();
      await done.click();
      await expect(dialog).toBeHidden();
    });

    await test.step("Return 1 of the 2 dispensed tablets", async () => {
      const quantity = page.getByRole("spinbutton");
      await expect(quantity).toHaveValue("2");
      // The quantity stops at what was dispensed
      await expect(quantity).toHaveAttribute("max", "2");
      await expect(quantity).toHaveAttribute("min", "1");
      await quantity.fill("1");
      await page.getByRole("button", { name: /^Save/ }).click();
      await expectToast(page, "Medication return completed successfully");
      const item = page
        .getByRole("row")
        .filter({ hasText: medicine.productKnowledge.name });
      // Item · Batch · Quantity · Date · Status · Condition
      const cells = item.getByRole("cell");
      await expect(cells.nth(0)).toHaveText(medicine.productKnowledge.name);
      await expect(cells.nth(1)).toHaveText(medicine.lotNumber);
      await expect(cells.nth(2)).toHaveText("1.00");
      await expect(cells.nth(4)).toHaveText("In Progress");
      await expect(cells.nth(5)).toHaveText("Normal");
    });

    await test.step("Approve the return", async () => {
      await page.getByRole("button", { name: /^Mark as Approved/ }).click();
      await expectToast(page, "Order marked as approved successfully.");
      await expect(status).toHaveText("Pending");
      // Items not yet received are ticked
      await expect(
        page
          .getByRole("row")
          .filter({ hasText: medicine.productKnowledge.name })
          .getByRole("checkbox"),
      ).toBeChecked();
      await expect(
        page.getByRole("button", { name: /^Mark as Completed/ }),
      ).toBeDisabled();
    });

    await test.step("Receive the item into stock", async () => {
      await page
        .getByRole("button", { name: /^Receive & Update Stock/ })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Receive & Update Stock",
      });
      await expect(
        dialog.getByText("Apply the following updates to 1 selected items."),
      ).toBeVisible();
      await expect(
        dialog.getByRole("radio", { name: "Completed" }),
      ).toBeChecked();
      await expect(dialog.getByRole("radio", { name: "Normal" })).toBeChecked();
      await dialog.getByRole("button", { name: /^Confirm/ }).click();
      await expectToast(page, "Supply deliveries updated successfully");
      await expect(
        page
          .getByRole("row")
          .filter({ hasText: medicine.productKnowledge.name })
          .getByRole("cell", { name: "Completed", exact: true }),
      ).toBeVisible();
      expect(await stockOf(medicine)).toBe(9);
    });

    await test.step("Complete the return", async () => {
      const returnId = returnIdOf(page);
      await markReturnCompleted(page, returnId);
      await expectToast(page, "Order successfully marked as Completed");
      await expect(status).toHaveText("Completed");
      await expect(page.getByText("Items Returned")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "View Invoice" }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Print" })).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Load from order/ }),
      ).toHaveCount(0);

      const medicationReturn = await getMedicationReturn(patient, returnId);
      expect(medicationReturn.status).toBe("completed");
      const refund = await getInvoice(
        patient.facilityId,
        medicationReturn.patient_invoice_id!,
      );
      expect(Number(refund.total_gross)).toBe(-10);
      expect(refund.status).toBe("issued");
      expect(await stockOf(medicine)).toBe(9);
    });
  });

  test("Return Medicines on the History tab attaches the ticked completed orders", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const completed = await dispenseViaApi(patient, medicine);
    await completeOrder(patient.facilityId, completed.orderId, { pay: false });
    const abandoned = await dispenseViaApi(patient, medicine);
    await apiRequest(
      "PATCH",
      `/api/v1/facility/${patient.facilityId}/order/dispense/${abandoned.orderId}/`,
      { status: "abandoned" },
    );

    await page.goto(dispenseOrdersPath(patient, "history"));
    const rows = page.getByRole("row").filter({ hasText: patient.name });
    await expect(rows).toHaveCount(2);
    const completedRow = rows.filter({ hasText: "Completed" });
    const abandonedRow = rows.filter({ hasText: "Abandoned" });
    await expect(
      abandonedRow.getByRole("checkbox", { name: "Dispense not completed" }),
    ).toBeDisabled();
    const tick = completedRow.getByRole("checkbox", {
      name: "Select dispense",
    });
    await expect(tick).toBeEnabled();
    await expect(
      page.getByRole("button", { name: /^Return Medicines/ }),
    ).toHaveCount(0);

    await tick.check();
    await page.getByRole("button", { name: "Return Medicines (1)" }).click();
    await createReturn(page, patient);
    await expect(page).toHaveURL(
      new RegExp(`[?&]dispenseOrderIds=${completed.orderId}$`),
    );
    await expect(
      page.getByRole("button", { name: /^Load from order \(1 Items\)/ }),
    ).toBeVisible();
  });

  test("a nurse without Can Write Medication Returns cannot create a return", async ({
    page,
    browser,
  }) => {
    const { patient, dispenseOrderId } = await billPrescribedMedicine(page);
    await completeOrder(patient.facilityId, dispenseOrderId);
    const context = await browser.newContext({
      storageState: "tests/.auth/nurse.json",
    });
    try {
      const nursePage = await context.newPage();
      await nursePage.goto(orderPath(patient, dispenseOrderId));
      await expect(nursePage.getByText("Dispense Completed!")).toBeVisible();
      await nursePage
        .getByRole("button", { name: "Medication Return" })
        .click();
      const sheet = nursePage.getByRole("dialog", {
        name: "Create Medication Return",
      });
      await sheet.getByRole("button", { name: "Create Return" }).click();
      await expectToast(nursePage, "Cannot write medication return orders");
      await expectToast(nursePage, "Error creating medication return");
      await expect(sheet).toBeVisible();
      await expect(nursePage).toHaveURL(
        new RegExp(`/medication_dispense/order/${dispenseOrderId}$`),
      );
      expect(await medicationReturnsOf(patient)).toHaveLength(0);
    } finally {
      await context.close();
    }
  });

  test("marking a completed return entered in error takes its items out of stock again", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const { orderId } = await dispenseViaApi(patient, medicine, {
      quantity: 2,
    });
    await completeOrder(patient.facilityId, orderId, { pay: false });
    const medicationReturn = await returnViaApi(patient, medicine, 1);
    expect(await stockOf(medicine)).toBe(9);
    expect(medicationReturn.patient_invoice_id).toBeTruthy();

    await page.goto(
      `${patient.pharmacyPath}/medication_return/order/${medicationReturn.id}`,
    );
    await expect(page.getByText("Items Returned")).toBeVisible();
    // The return's ⋮ menu: it has no accessible name, and is the page's only menu
    await page
      .getByRole("main")
      .locator('button[aria-haspopup="menu"]')
      .click();
    await page
      .getByRole("menuitem", { name: "Mark as entered in error" })
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: "Mark as entered in error",
    });
    await expect(dialog).toContainText(
      "Are you sure you want to mark this delivery order as entered in error?",
    );
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expectToast(page, "Order successfully marked as Entered in Error");
    await expect(returnStatus(page)).toHaveText("Entered in Error");
    await expect(page.getByRole("link", { name: "Print" })).toHaveCount(0);

    expect(await stockOf(medicine)).toBe(8);
    const refund = await getInvoice(
      patient.facilityId,
      medicationReturn.patient_invoice_id!,
    );
    expect(["cancelled", "entered_in_error"]).toContain(refund.status);
  });
});
