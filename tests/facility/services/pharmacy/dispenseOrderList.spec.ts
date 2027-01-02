import { completeOrder } from "tests/helper/pharmacy";
import {
  printCalls,
  readPrintedText,
  stubWindowPrint,
} from "tests/helper/printPdf";
import { expect, test } from "tests/test";

import {
  billPrescribedMedicine,
  closeCollectPayment,
  createPharmacyPatient,
  dispenseOrdersPath,
  orderPath,
  orderStatusBadge,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Find and print a dispense order", () => {
  test("lists an open order under Pending and opens it", async ({ page }) => {
    const { patient, dispenseOrderId } = await billPrescribedMedicine(page);
    await closeCollectPayment(page);
    const row = page.getByRole("row").filter({ hasText: patient.name });

    await test.step("The Pending tab lists the order", async () => {
      await page.goto(dispenseOrdersPath(patient, "pending"));
      await expect(
        page.getByRole("heading", { name: "Dispense Orders" }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: "Pending", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        page.getByRole("columnheader").filter({ hasText: /\S/ }),
      ).toHaveText(["Patient Name", "Status", "Location", "Action"]);
      await expect(row).toHaveCount(1);
      const cells = row.getByRole("cell");
      await expect(cells.nth(0)).toContainText(`${patient.name}Created At:`);
      await expect(cells.nth(1)).toHaveText("In Progress");
      await expect(cells.nth(2)).toContainText(patient.pharmacy.name);
      // Pending orders cannot be ticked for a return
      await expect(row.getByRole("checkbox")).toHaveCount(0);
    });

    await test.step("View Order opens the order", async () => {
      await row.getByRole("link", { name: "View Order" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/medication_dispense/order/${dispenseOrderId}$`),
      );
      await expect(
        page.getByRole("heading", { name: "Dispense Medicines" }),
      ).toBeVisible();
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
      await expect(
        page.getByRole("heading", { name: patient.name }),
      ).toBeVisible();
    });

    await test.step("Back returns to the list", async () => {
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(page).toHaveURL(dispenseOrdersPath(patient, "pending"));
      await expect(row).toHaveCount(1);
    });
  });

  test("prints a completed order", async ({ page }) => {
    const { patient, medicine, dispenseOrderId } = await billPrescribedMedicine(
      page,
      { tablets: 2 },
    );
    const print = page.getByRole("button", { name: /^print/i });

    await test.step("Pay and complete the order", async () => {
      await completeOrder(patient.facilityId, dispenseOrderId);
    });

    await test.step("Print on the completed order opens the preview", async () => {
      await stubWindowPrint(page, { canShare: false });
      await page.goto(orderPath(patient, dispenseOrderId));
      await expect(page.getByText("Dispense Completed!")).toBeVisible();
      await page.getByRole("link", { name: "Print", exact: true }).click();
      await expect(page).toHaveURL(
        new RegExp(`/medication_dispense/order/${dispenseOrderId}/print$`),
      );
    });

    await test.step("The PDF lists the order and its medicine", async () => {
      await expect(print).toBeEnabled();
      const text = await readPrintedText(page);
      for (const expected of [
        "DISPENSE ORDER",
        `Patient : ${patient.name}`,
        `Location : ${patient.pharmacy.name}`,
        "Medication Dispenses",
        "Medicine Dosage Frequency Quantity Lot/Batch Number Expiry Date Prepared date",
        `${medicine.productKnowledge.name} 1 tablets QD (Once a day) 2.00`,
      ]) {
        expect(text).toContain(expected);
      }
      // The PDF breaks the lot number across its column
      expect(text.replace(/\s/g, "")).toContain(medicine.lotNumber);
    });

    await test.step("Print hands the PDF to the browser", async () => {
      await print.click();
      await expect.poll(() => printCalls(page)).toHaveLength(1);
    });
  });

  test("a patient with no dispense orders shows No Dispense Orders Found", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();

    for (const tab of ["pending", "history"] as const) {
      await test.step(`The ${tab} tab has no orders`, async () => {
        await page.goto(dispenseOrdersPath(patient, tab));
        await expect(page.getByText("No Dispense Orders Found")).toBeVisible();
        await expect(
          page.getByText("No dispense orders match your search criteria"),
        ).toBeVisible();
        await expect(page.getByRole("table")).toHaveCount(0);
      });
    }
  });
});
