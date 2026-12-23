import { faker } from "@faker-js/faker";
import {
  expect,
  type Page,
  type Request,
  type Response,
  test,
} from "@playwright/test";
import { createAccount } from "tests/helper/billing";
import type { SeededStock } from "tests/helper/inventory";
import { TABLET } from "tests/helper/medication";
import { listOrderDispenses } from "tests/helper/pharmacy";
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

const MILLILITER = {
  system: "http://unitsofmeasure.org",
  code: "mL",
  display: "milliliter",
};

/** A 2 → 4 tablets dose range (taper & titrate), 1-0-1 for 3 days. */
const DOSE_RANGE_INSTRUCTION = {
  as_needed_boolean: false,
  timing: {
    code: {
      system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      code: "BID",
      display: "Two times a day",
    },
    repeat: {
      frequency: 2,
      period: "1",
      period_unit: "d",
      bounds_duration: { value: "3", unit: "d" },
    },
  },
  dose_and_rate: {
    type: "ordered",
    dose_range: {
      low: { value: "2", unit: TABLET },
      high: { value: "4", unit: TABLET },
    },
  },
};

/**
 * The response to the invoice that billing creates last, after the
 * dispenses. retryLockedBillingWrites may send its lock-refused writes again
 * first, so it can come well after the click; the test timeout bounds it.
 */
function billingInvoiceResponse(page: Page, facilityId: string) {
  return new Promise<Response | null>((resolve) => {
    const onRequest = (request: Request) => {
      if (
        request.method() !== "POST" ||
        new URL(request.url()).pathname !==
          `/api/v1/facility/${facilityId}/invoice/`
      )
        return;
      page.off("request", onRequest);
      resolve(request.response());
    };
    page.on("request", onRequest);
  });
}

/**
 * A medicine's line on the bill: its grid cells, wrapped in a
 * `display: contents` element.
 */
function lineItem(page: Page, medicine: SeededStock) {
  return page.locator("div.contents.group").filter({
    has: page.getByText(medicine.productKnowledge.name, { exact: true }),
  });
}

/** Picks the medicine's lot in the line's Select Lot and sets its quantity. */
async function pickLot(page: Page, medicine: SeededStock, quantity: string) {
  const line = lineItem(page, medicine);
  await line.getByRole("button", { name: "Select stock" }).click();
  const lots = page.locator('[data-slot="popover-content"]');
  await lots
    .getByRole("row")
    .filter({ hasText: `#${medicine.lotNumber}` })
    .click();
  // The picked lot replaces the empty picker, which closes its list.
  await expect(line.getByTitle(medicine.lotNumber)).toBeVisible();
  await expect(line.getByRole("spinbutton")).toHaveValue("1");
  if ((await lots.count()) > 0) await page.keyboard.press("Escape");
  await expect(lots).toHaveCount(0);
  await line.getByRole("spinbutton").fill(quantity);
}

test.describe("Lots the bill picks from the dosage", () => {
  // retryLockedBillingWrites answers billing writes with route.fetch(); wait
  // for one still in flight so it can't fail the test after it ends.
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
  });

  test("only a countable dose gets a lot; the others need one picked", async ({
    page,
  }) => {
    // Seeds three stocked medicines and their prescriptions before billing.
    test.slow();
    const patient = await createPharmacyPatient();
    await createAccount(patient.facilityId, patient.id, {
      name: `E2E Pharmacy account ${faker.string.alphanumeric(8)}`,
    });
    const sos = await seedMedicine();
    const syrup = await seedMedicine();
    const ranged = await seedMedicine();
    // 1 tablet SOS (as needed)
    const sosOrder = await prescribe(patient, sos, { asNeeded: true });
    // 5 milliliter 1-0-1 for 3 days
    const syrupOrder = await prescribe(patient, syrup, {
      frequency: "BID",
      dose: { value: "5", unit: MILLILITER },
      bounds: { bounds_duration: { value: "3", unit: "d" } },
    });
    // 2 -> 4 tablets
    const rangedOrder = await prescribe(patient, ranged, {
      dosageInstruction: [DOSE_RANGE_INSTRUCTION],
    });
    await retryLockedBillingWrites(page, patient.facilityId);
    const lotRequired = page.getByText("At least one lot is required");
    const billSelected = page.getByRole("button", { name: /^Bill Selected/ });

    await test.step("Only the SOS medicine gets a lot and 1 tablet", async () => {
      await page.goto(
        `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/bill/prescriptions/${[
          sosOrder.prescriptionId,
          syrupOrder.prescriptionId,
          rangedOrder.prescriptionId,
        ].join(",")}`,
      );
      await expect(
        page.getByRole("heading", { name: "Bill Medications" }),
      ).toBeVisible();
      await expect(lineItem(page, sos).getByTitle(sos.lotNumber)).toBeVisible();
      await expect(lineItem(page, sos).getByRole("spinbutton")).toHaveValue(
        "1",
      );
      for (const medicine of [syrup, ranged]) {
        const line = lineItem(page, medicine);
        await expect(
          line.getByRole("button", { name: "Select stock" }),
        ).toBeVisible();
        await expect(line.getByRole("spinbutton")).toHaveCount(0);
        await expect(line.getByTitle(medicine.lotNumber)).toHaveCount(0);
      }
      await expect(page.getByRole("spinbutton")).toHaveCount(1);
    });

    await test.step("Bill Selected asks for a lot for each of the others", async () => {
      await billSelected.click();
      await expect(lotRequired).toHaveCount(2);
      await expect(page).toHaveURL(/\/bill\/prescriptions\//);
    });

    await test.step("With a lot picked for one, Bill Selected asks only for the other", async () => {
      await pickLot(page, syrup, "3");
      await billSelected.click();
      await expect(lotRequired).toHaveCount(1);
      await expect(page).toHaveURL(/\/bill\/prescriptions\//);
      await expect(lineItem(page, ranged)).toContainText(
        "At least one lot is required",
      );
    });

    await test.step("With lots for all, the three are billed with their quantities", async () => {
      await pickLot(page, ranged, "6");
      const invoiced = billingInvoiceResponse(page, patient.facilityId);
      await billSelected.click();
      const invoice = await invoiced;
      expect(invoice?.ok(), await invoice?.text()).toBe(true);
      await expectToast(page, "Medications billed successfully");
      await page.waitForURL(
        new RegExp(
          `/locations/${patient.pharmacy.id}/medication_dispense/order/[0-9a-f-]{36}`,
        ),
      );
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
      const dispenseOrderId = new URL(page.url()).pathname.split("/").at(-1)!;
      const dispenses = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      const quantityOf = (medicine: SeededStock) =>
        Number(
          dispenses.find(({ item }) => item.product.id === medicine.productId)
            ?.quantity,
        );
      expect(dispenses).toHaveLength(3);
      expect(quantityOf(sos)).toBe(1);
      expect(quantityOf(syrup)).toBe(3);
      expect(quantityOf(ranged)).toBe(6);
      expect(await stockOf(sos)).toBe(9);
      expect(await stockOf(syrup)).toBe(7);
      expect(await stockOf(ranged)).toBe(4);
    });
  });
});
