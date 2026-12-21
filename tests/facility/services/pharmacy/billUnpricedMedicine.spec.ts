import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createAccount } from "tests/helper/billing";
import { getDispenseOrder, listOrderDispenses } from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";

import {
  createPharmacyPatient,
  orderStatusBadge,
  prescribe,
  retryLockedBillingWrites,
  seedMedicine,
  stockOf,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Bill a medicine that has no price", () => {
  // retryLockedBillingWrites answers billing writes with route.fetch(); wait
  // for one still in flight so it can't fail the test after it ends.
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
  });

  test("the order opens without an invoice and completes at once", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    await createAccount(patient.facilityId, patient.id, {
      name: `E2E Pharmacy account ${faker.string.alphanumeric(8)}`,
    });
    // A lot with no charge item definition
    const medicine = await seedMedicine({ price: null });
    const order = await prescribe(patient, medicine, {
      frequency: "QD",
      bounds: { bounds_duration: { value: "2", unit: "d" } },
    });
    // Billing still writes stock under Care's nowait locks.
    await retryLockedBillingWrites(page, patient.facilityId);
    const invoiceCreates: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname ===
          `/api/v1/facility/${patient.facilityId}/invoice/`
      ) {
        invoiceCreates.push(request.url());
      }
    });
    const completeDispense = page.getByRole("button", {
      name: "Complete Dispense",
    });

    const dispenseOrderId =
      await test.step("Bill Selected bills the unpriced lot", async () => {
        await page.goto(
          `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/bill/prescriptions/${order.prescriptionId}`,
        );
        await expect(
          page.getByRole("heading", { name: "Bill Medications" }),
        ).toBeVisible();
        await expect(page.getByTitle(medicine.lotNumber)).toBeVisible();
        await expect(page.getByRole("spinbutton")).toHaveValue("2");
        await page.getByRole("button", { name: /^Bill Selected/ }).click();
        await expectToast(page, "Medications billed successfully");
        await page.waitForURL(
          new RegExp(
            `/locations/${patient.pharmacy.id}/medication_dispense/order/[0-9a-f-]{36}`,
          ),
        );
        return new URL(page.url()).pathname.split("/").at(-1)!;
      });

    await test.step("The order is In Progress with no invoice to pay", async () => {
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
      await expect(
        page.getByText(medicine.productKnowledge.name, { exact: true }),
      ).toBeVisible();
      await expect(completeDispense).toBeEnabled();
      await expect(page.getByText("Payment has been collected.")).toBeVisible();
      await expect(
        page.getByRole("dialog", { name: "Collect Payment" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Collect Payment" }),
      ).toHaveCount(0);
      await expect(page.getByText("Invoice Not Generated")).toHaveCount(0);
      await expect(page.getByText("Payment Pending")).toHaveCount(0);
      await expect(
        page.getByText(
          "Settle all pending invoices before completing the dispense.",
        ),
      ).toHaveCount(0);
      expect(invoiceCreates).toHaveLength(0);
      const [dispense] = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      expect(Number(dispense.quantity)).toBe(2);
      expect(dispense.charge_item?.paid_invoice ?? null).toBeNull();
      expect(await stockOf(medicine)).toBe(8);
    });

    await test.step("Complete Dispense completes the order", async () => {
      await completeDispense.click();
      await expect(page.getByText("Dispense Completed!")).toBeVisible();
      await expect(orderStatusBadge(page)).toHaveText("Status: Completed");
      expect(
        (await getDispenseOrder(patient.facilityId, dispenseOrderId)).status,
      ).toBe("completed");
      const dispenses = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      expect(dispenses.map(({ status }) => status)).toEqual(["completed"]);
    });
  });
});
