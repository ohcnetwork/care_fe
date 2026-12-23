import { expect, test } from "@playwright/test";
import {
  getDispenseOrder,
  listOrderDispenses,
  payInvoiceInFull,
} from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";

import {
  billPrescribedMedicine,
  closeCollectPayment,
  dispenseOrdersPath,
  orderPath,
  orderStatusBadge,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Put a dispense order on hold and resume it", () => {
  test("puts an order on hold and resumes its preparation", async ({
    page,
  }) => {
    const { patient, dispenseOrderId } = await billPrescribedMedicine(page);
    const holdDialog = page.getByRole("alertdialog", {
      name: "Put this dispense on hold?",
    });

    await test.step("Stay on this page keeps the order in progress", async () => {
      await closeCollectPayment(page);
      await page.getByRole("button", { name: /^Put on hold/ }).click();
      await expect(holdDialog).toBeVisible();
      await expect(
        holdDialog.getByText(
          "This will pause the dispense order. In-progress items will be marked as on hold. You can resume from the prescriptions queue.",
        ),
      ).toBeVisible();
      await holdDialog
        .getByRole("button", { name: /^Stay on this page/ })
        .click();
      await expect(holdDialog).toBeHidden();
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
      expect(
        (await getDispenseOrder(patient.facilityId, dispenseOrderId)).status,
      ).toBe("in_progress");
    });

    await test.step("Put on hold returns to the prescription queue", async () => {
      await page.getByRole("button", { name: /^Put on hold/ }).click();
      await holdDialog.getByRole("button", { name: /^Put on hold/ }).click();
      await expect(
        page.getByRole("heading", { name: "Prescription Queue" }),
      ).toBeVisible();
      await expect(page).toHaveURL(
        new RegExp(`/locations/${patient.pharmacy.id}/medication_requests`),
      );
      expect(
        (await getDispenseOrder(patient.facilityId, dispenseOrderId)).status,
      ).toBe("draft");
      const dispenses = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      expect(dispenses.map(({ status }) => status)).toEqual(["on_hold"]);
    });

    await test.step("The held order is a Draft under Pending", async () => {
      await page.goto(dispenseOrdersPath(patient, "pending"));
      const row = page.getByRole("row").filter({ hasText: patient.name });
      await expect(row).toHaveCount(1);
      await expect(
        row.getByRole("cell", { name: "Draft", exact: true }),
      ).toBeVisible();
      await row.getByRole("link", { name: "View Order" }).click();
      await expect(
        page.getByRole("heading", { name: "Dispense Medicines" }),
      ).toBeVisible();
      await expect(orderStatusBadge(page)).toHaveText("Status: Draft");
      await expect(
        page.getByRole("combobox").filter({ hasText: "On Hold" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Put on hold/ }),
      ).toBeHidden();
    });

    await test.step("Put in Preparation resumes the order", async () => {
      await page.getByRole("button", { name: "Put in Preparation" }).click();
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
      await expect(
        page.getByRole("combobox").filter({ hasText: "In Progress" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Put on hold/ }),
      ).toBeEnabled();
      await expect(
        page.getByRole("button", { name: "Put in Preparation" }),
      ).toBeHidden();
      const dispenses = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      expect(dispenses.map(({ status }) => status)).toEqual(["in_progress"]);
    });
  });

  test("a fully paid order cannot be put on hold", async ({ page }) => {
    const { patient, dispenseOrderId, invoiceId } =
      await billPrescribedMedicine(page);

    await test.step("Pay the invoice in full", async () => {
      await payInvoiceInFull(patient.facilityId, invoiceId);
      await page.goto(orderPath(patient, dispenseOrderId));
      await expect(page.getByText("Fully Paid")).toBeVisible();
    });

    await test.step("Put on hold is disabled and Complete Dispense is offered", async () => {
      const putOnHold = page.getByRole("button", { name: /^Put on hold/ });
      await expect(putOnHold).toBeDisabled();
      await expect(putOnHold).toHaveAttribute(
        "title",
        "Cannot put on hold once an invoice has been fully paid.",
      );
      await expect(
        page.getByRole("button", { name: /^Complete Dispense/ }),
      ).toBeEnabled();
    });
  });

  test("a nurse without Pharmacist in Care cannot put an order on hold", async ({
    page,
    browser,
  }) => {
    const { patient, dispenseOrderId } = await billPrescribedMedicine(page);
    const dispenseStatuses = async () =>
      (await listOrderDispenses(dispenseOrderId, patient.pharmacy.id)).map(
        ({ status }) => status,
      );
    const statusesBefore = await dispenseStatuses();
    const context = await browser.newContext({
      storageState: "tests/.auth/nurse.json",
    });
    try {
      const nursePage = await context.newPage();
      const holdDialog = nursePage.getByRole("alertdialog", {
        name: "Put this dispense on hold?",
      });

      await test.step("The nurse's Put on hold is refused", async () => {
        await nursePage.goto(orderPath(patient, dispenseOrderId));
        await expect(orderStatusBadge(nursePage)).toHaveText(
          "Status: In Progress",
        );
        await nursePage.getByRole("button", { name: /^Put on hold/ }).click();
        await holdDialog.getByRole("button", { name: /^Put on hold/ }).click();
        await expectToast(
          nursePage,
          "You do not have permission to update dispense order",
        );
      });

      await test.step("The dialog stays open on the unchanged order", async () => {
        await expect(holdDialog).toBeVisible();
        await expect(nursePage).toHaveURL(
          new RegExp(`/medication_dispense/order/${dispenseOrderId}`),
        );
        await nursePage.reload();
        await expect(orderStatusBadge(nursePage)).toHaveText(
          "Status: In Progress",
        );
        expect(
          (await getDispenseOrder(patient.facilityId, dispenseOrderId)).status,
        ).toBe("in_progress");
        expect(await dispenseStatuses()).toEqual(statusesBefore);
        expect(statusesBefore).not.toContain("on_hold");
      });
    } finally {
      await context.close();
    }
  });
});
