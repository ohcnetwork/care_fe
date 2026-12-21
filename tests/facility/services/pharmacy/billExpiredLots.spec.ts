import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  addDrawerItem,
  createDispensary,
  openDispenseDrawer,
  openDispenseHistory,
} from "tests/facility/patient/encounter/medicine/dispenseDrawer";
import { apiRequest } from "tests/helper/api";
import { createAccount } from "tests/helper/billing";
import {
  createSupplier,
  locationStock,
  seedStock,
  setDeliveryOrderStatus,
} from "tests/helper/inventory";
import { getFacilityId } from "tests/support/facilityId";

import {
  createPharmacyPatient,
  dispenseStatusOf,
  type PharmacyPatient,
  prescribe,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Noon on the last day of this month. The pharmacy treats a lot that expires
 * by the end of this month as expired and never dispenses it.
 */
function expiringThisMonth() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 0, 12).toISOString();
}

/** Mid-June next year. */
function expiringNextYear() {
  return new Date(new Date().getFullYear() + 1, 5, 15, 12).toISOString();
}

/** A new medicine with one lot of 5 tablets at the Pharmacy, expiring then. */
function seedMedicineExpiring(expirationDate: string) {
  return seedStock({
    productType: "medication",
    name: `E2E Medicine ${faker.string.alphanumeric(8)}`,
    quantity: 5,
    expirationDate,
  });
}

/** A new lot (batch) of a medicine, expiring then. */
async function createLot(productKnowledgeSlug: string, expirationDate: string) {
  const lotNumber = `E2E-${faker.string.alphanumeric(10).toUpperCase()}`;
  const product = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/facility/${getFacilityId()}/product/`,
    {
      status: "active",
      product_knowledge: productKnowledgeSlug,
      charge_item_definition: null,
      batch: { lot_number: lotNumber },
      expiration_date: expirationDate,
      purchase_price: null,
      extensions: {},
    },
  );
  return { productId: product.id, lotNumber };
}

/**
 * Receives units of a lot at a store location, as a purchase delivery from a
 * new supplier: Draft → Approved → item received → Completed.
 */
async function receive(productId: string, locationId: string, quantity = 5) {
  const facilityId = getFacilityId();
  const supplier = await createSupplier();
  const order = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/order/delivery/`,
    {
      name: `E2E Purchase delivery ${faker.string.alphanumeric(10)}`,
      status: "draft",
      supplier: supplier.id,
      destination: locationId,
      extensions: {},
    },
  );
  const item = {
    supplied_item_type: "product",
    supplied_item_condition: "normal",
    supplied_item: productId,
    supplied_item_quantity: String(quantity),
    extensions: {},
  };
  const delivery = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/supply_delivery/`,
    { ...item, status: "in_progress", order: order.id },
  );
  await setDeliveryOrderStatus(facilityId, order.id, "pending");
  await apiRequest("POST", `/api/v1/supply_delivery/upsert/`, {
    datapoints: [{ ...item, id: delivery.id, status: "completed" }],
  });
  await setDeliveryOrderStatus(facilityId, order.id, "completed");
  expect(await locationStock(productId, locationId, facilityId)).toBe(quantity);
}

async function openBill(
  page: Page,
  patient: PharmacyPatient,
  prescriptionId: string,
) {
  await page.goto(
    `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/bill/prescriptions/${prescriptionId}`,
  );
  await expect(
    page.getByRole("heading", { name: "Bill Medications" }),
  ).toBeVisible();
}

const HIDDEN_LOT =
  "1 lot is expired or expiring soon and is hidden as it cannot be dispensed.";

test.describe("Lots that expire this month are not dispensed", () => {
  let patient: PharmacyPatient;

  test.beforeEach(async () => {
    patient = await createPharmacyPatient();
    await createAccount(patient.facilityId, patient.id, {
      name: `E2E Pharmacy account ${faker.string.alphanumeric(8)}`,
    });
  });

  test("the bill picks the later lot and hides the expiring one", async ({
    page,
  }) => {
    const medicine = await seedMedicineExpiring(expiringNextYear());
    const expiring = await createLot(
      medicine.productKnowledge.slug,
      expiringThisMonth(),
    );
    await receive(expiring.productId, patient.pharmacy.id);
    const order = await prescribe(patient, medicine);

    await test.step("The lot expiring next year is auto-selected", async () => {
      await openBill(page, patient, order.prescriptionId);
      await expect(page.getByTitle(medicine.lotNumber)).toBeVisible();
      await expect(page.getByRole("spinbutton")).toHaveValue("1");
      await expect(page.getByTitle(expiring.lotNumber)).toHaveCount(0);
    });

    await test.step("Select Lot says the expiring lot is hidden", async () => {
      await page
        .getByRole("button")
        .filter({ has: page.getByTitle(medicine.lotNumber) })
        .click();
      const lots = page.locator('[data-slot="popover-content"]');
      await expect(lots.getByText(HIDDEN_LOT)).toBeVisible();
      await expect(lots.getByText(`#${medicine.lotNumber}`)).toBeVisible();
      await expect(lots.getByText(`#${expiring.lotNumber}`)).toHaveCount(0);
      await expect(
        lots.getByRole("checkbox", { name: "Select Lot Batch" }),
      ).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(lots).toHaveCount(0);
    });
  });

  test("a medicine whose only lot is expiring cannot be billed or dispensed", async ({
    page,
    request,
  }) => {
    const medicine = await seedMedicineExpiring(expiringThisMonth());
    const order = await prescribe(patient, medicine);
    const name = medicine.productKnowledge.name;

    await test.step("The bill shows All stock expired and offers no lot", async () => {
      await openBill(page, patient, order.prescriptionId);
      await expect(
        page.getByText("All stock expired (1 lot)", { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("spinbutton")).toHaveCount(0);
      await expect(page.getByTitle(medicine.lotNumber)).toHaveCount(0);
    });

    await test.step("Bill Selected bills nothing", async () => {
      await page.getByRole("button", { name: /^Bill Selected/ }).click();
      await expect(
        page.getByText("At least one lot is required"),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/bill\/prescriptions\//);
      expect(await dispenseStatusOf(patient, order.id)).toBeNull();
      expect(await locationStock(medicine.productId, patient.pharmacy.id)).toBe(
        5,
      );
    });

    await test.step("The encounter's Dispense drawer cannot pick the lot either", async () => {
      // The same lot, in stock at a dispensary the drawer offers
      const dispensary = await createDispensary(request, patient.facilityId);
      await receive(medicine.productId, dispensary.id);
      const panel = await openDispenseHistory(
        page,
        `/facility/${patient.facilityId}/patient/${patient.id}/encounter/${patient.encounterId}`,
      );
      const drawer = await openDispenseDrawer(page, panel, dispensary);
      const row = await addDrawerItem(page, drawer, name);
      await expect(row.getByText("No Stock Available")).toBeVisible();
      await expect(row.getByRole("spinbutton")).toHaveCount(0);
      await drawer.getByRole("button", { name: /^Confirm Dispense/ }).click();
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: `Selected items: ${name} are not in stock` }),
      ).toBeVisible();
      await expect(drawer).toBeVisible();
      expect(await locationStock(medicine.productId, dispensary.id)).toBe(5);
    });
  });
});
