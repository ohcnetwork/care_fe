import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import { createAccount } from "tests/helper/billing";
import { createTestEncounter } from "tests/helper/encounter";
import { userDisplayName } from "tests/helper/files";
import { seedStock, type SeededStock } from "tests/helper/inventory";
import {
  prescribeViaApi,
  type OrderOptions,
  type PrescribedOrder,
} from "tests/helper/medication";
import { createTestPatient } from "tests/helper/patient";
import {
  billViaUi,
  getLotStock,
  getPharmacyLocation,
  type PharmacyLocation,
} from "tests/helper/pharmacy";
import { guardRoute } from "tests/helper/route";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Setup for the pharmacy specs: a patient with an open encounter, medicines
 * with known stock at the Pharmacy, prescriptions and dispenses. Every
 * medicine is a fresh product with its own batch, so the stock numbers that
 * the specs check change only through the spec itself.
 */

export interface PharmacyPatient {
  facilityId: string;
  pharmacy: PharmacyLocation;
  /** `/facility/<facility>/locations/<pharmacy>` */
  pharmacyPath: string;
  id: string;
  name: string;
  phoneNumber: string;
  yearOfBirth: number;
  encounterId: string;
}

/** A new patient with an in-progress ambulatory encounter. */
export async function createPharmacyPatient(): Promise<PharmacyPatient> {
  const facilityId = getFacilityId();
  const pharmacy = await getPharmacyLocation(facilityId);
  const id = await createTestPatient("E2E Pharmacy");
  const encounterId = await createTestEncounter(facilityId, id);
  const patient = await apiRequest<{
    name: string;
    phone_number: string;
    year_of_birth: number;
  }>("GET", `/api/v1/patient/${id}/`);
  return {
    facilityId,
    pharmacy,
    pharmacyPath: `/facility/${facilityId}/locations/${pharmacy.id}`,
    id,
    name: patient.name,
    phoneNumber: patient.phone_number,
    yearOfBirth: patient.year_of_birth,
    encounterId,
  };
}

/**
 * A new medicine (product knowledge of type medication) with one batch of
 * `quantity` tablets (default 10) at the Pharmacy, priced at 10 a tablet
 * unless `price` says otherwise.
 */
export function seedMedicine(
  opts: { quantity?: number; price?: string | null } = {},
): Promise<SeededStock> {
  return seedStock({
    productType: "medication",
    name: `E2E Medicine ${faker.string.alphanumeric(8)}`,
    quantity: opts.quantity ?? 10,
    price: opts.price,
  });
}

/** Tablets of the medicine's batch in stock at the Pharmacy. */
export async function stockOf(medicine: SeededStock): Promise<number> {
  return (
    await getLotStock(medicine.productKnowledge.name, {
      locationId: medicine.locationId,
    })
  ).netContent;
}

export interface Prescriber {
  id: string;
  /**
   * The name the pharmacy pages show for the user (`formatName`: prefix,
   * first and last name, suffix).
   */
  name: string;
}

/** The fixture doctor (`care-doctor`), who prescribes in these specs. */
export async function getPrescriber(): Promise<Prescriber> {
  const user = await apiRequest<{
    id: string;
    username: string;
    first_name: string;
    last_name: string;
    prefix?: string | null;
    suffix?: string | null;
  }>("GET", `/api/v1/users/care-doctor/`);
  return { id: user.id, name: userDisplayName(user) };
}

/**
 * Prescribes the medicine in a new prescription of the patient's encounter,
 * as the fixture doctor. Defaults: an active outpatient order of 1 tablet
 * once a day for 1 day, so the pharmacy bills 1 tablet.
 */
export async function prescribe(
  patient: PharmacyPatient,
  medicine: { productKnowledge: { id: string } },
  opts: Omit<OrderOptions, "productId" | "medication"> = {},
): Promise<PrescribedOrder> {
  return prescribeViaApi({
    patientId: patient.id,
    encounterId: patient.encounterId,
    productId: medicine.productKnowledge.id,
    category: "outpatient",
    requester: opts.requester ?? (await getPrescriber()).id,
    ...opts,
  });
}

export interface CreatedDispense {
  id: string;
  /** The dispense order the dispense is in. */
  orderId: string;
  chargeItemId?: string;
}

/**
 * Dispenses tablets of the medicine's batch at the Pharmacy through the API,
 * as the encounter's Dispense drawer does: in a new Draft dispense order, or
 * in `orderId`. Pass `requestId` to dispense against a prescribed order;
 * `fullyDispensed` then sets its dispense status (complete, else partial).
 * The product's price makes a billable charge item with no invoice.
 */
export async function dispenseViaApi(
  patient: PharmacyPatient,
  medicine: SeededStock,
  opts: {
    quantity?: number;
    requestId?: string;
    fullyDispensed?: boolean;
    orderId?: string;
  } = {},
): Promise<CreatedDispense> {
  const lot = await getLotStock(medicine.productKnowledge.name, {
    locationId: medicine.locationId,
  });
  const created = await apiRequest<{
    id: string;
    order: { id: string };
    charge_item?: { id: string } | null;
  }>("POST", `/api/v1/medication/dispense/`, {
    status: "preparation",
    category: "outpatient",
    when_prepared: new Date().toISOString(),
    dosage_instruction: [],
    encounter: patient.encounterId,
    location: medicine.locationId,
    authorizing_request: opts.requestId ?? null,
    item: lot.inventoryItemId,
    quantity: String(opts.quantity ?? 1),
    fully_dispensed: opts.requestId ? (opts.fullyDispensed ?? true) : undefined,
    ...(opts.orderId
      ? { order: opts.orderId }
      : {
          create_dispense_order: {
            alternate_identifier: `E2E-${faker.string.alphanumeric(12)}`,
          },
        }),
  });
  return {
    id: created.id,
    orderId: created.order.id,
    chargeItemId: created.charge_item?.id,
  };
}

/** The status of a prescription, as the API reports it. */
export async function prescriptionStatus(
  patient: PharmacyPatient,
  prescriptionId: string,
): Promise<string> {
  return (
    await apiRequest<{ status: string }>(
      "GET",
      `/api/v1/patient/${patient.id}/medication/prescription/${prescriptionId}/`,
    )
  ).status;
}

/** The dispense status of a prescribed order (medication request). */
export async function dispenseStatusOf(
  patient: PharmacyPatient,
  requestId: string,
): Promise<string | null> {
  return (
    (
      await apiRequest<{ dispense_status?: string | null }>(
        "GET",
        `/api/v1/patient/${patient.id}/medication/request/${requestId}/`,
      )
    ).dispense_status ?? null
  );
}

/** The patient's Active, Open accounts in the facility. */
export function openAccountsOf(patient: PharmacyPatient) {
  return apiList<{ id: string; name: string }>(
    `/api/v1/facility/${patient.facilityId}/account/?patient=${patient.id}&status=active&billing_status=open&limit=10`,
  );
}

/** The URL of a dispense order at the Pharmacy. */
export function orderPath(patient: PharmacyPatient, orderId: string) {
  return `${patient.pharmacyPath}/medication_dispense/order/${orderId}`;
}

/** The Pharmacy's Dispense Orders page, filtered to the patient. */
export function dispenseOrdersPath(
  patient: PharmacyPatient,
  tab: "pending" | "history" = "pending",
) {
  const search = new URLSearchParams({
    exclude_status: tab,
    patientId: patient.id,
    patient_name: patient.name,
  });
  return `${patient.pharmacyPath}/medication_dispense?${search}`;
}

export interface BilledOrder {
  patient: PharmacyPatient;
  medicine: SeededStock;
  prescription: PrescribedOrder;
  dispenseOrderId: string;
  invoiceId: string;
}

/**
 * A new patient and medicine (10 tablets at 10 each) with a prescription of
 * `tablets` tablets (1 a day for that many days), billed through Bill
 * Medications. Leaves the page on the In Progress order with the Collect
 * Payment sheet open for its issued invoice.
 */
export async function billPrescribedMedicine(
  page: Page,
  opts: { tablets?: number; quantity?: number } = {},
): Promise<BilledOrder> {
  const tablets = opts.tablets ?? 1;
  const patient = await createPharmacyPatient();
  const medicine = await seedMedicine({ quantity: opts.quantity });
  const prescription = await prescribe(patient, medicine, {
    frequency: "QD",
    bounds: { bounds_duration: { value: String(tablets), unit: "d" } },
  });
  await createAccount(patient.facilityId, patient.id, {
    name: `E2E Pharmacy account ${faker.string.alphanumeric(8)}`,
  });
  const { dispenseOrderId, invoiceId } = await billViaUi(page, {
    patientId: patient.id,
    prescriptionIds: [prescription.prescriptionId],
    locationId: patient.pharmacy.id,
  });
  if (!invoiceId) throw new Error("Billing issued no invoice");
  return { patient, medicine, prescription, dispenseOrderId, invoiceId };
}

/**
 * Makes the page send again a billing write that Care refuses for a lock.
 * Care takes its billing and stock locks with `nowait`: a write that meets
 * another worker's write on the same row is refused at once with 423 and
 * changes nothing (a batch runs in one transaction). Billing meets them on
 * the facility's invoice numbering, which every spec that bills there takes,
 * and on the stock of a lot that another test dispenses at the same time
 * (e.g. the Pharmacy's seeded Ibuprofen). Bill Selected then opens the order
 * without an invoice (no "Medications billed successfully", no Collect
 * Payment), or stays on the bill. Like the API helpers (tests/helper/api.ts),
 * this sends a lock-refused invoice create or batch request again, up to five
 * times. The page still makes one request: only Playwright sends it again.
 */
export async function retryLockedBillingWrites(
  page: Page,
  facilityId = getFacilityId(),
) {
  await page.route(
    (url) =>
      url.pathname === `/api/v1/facility/${facilityId}/invoice/` ||
      url.pathname === "/api/v1/batch_requests/",
    guardRoute(async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      for (let attempt = 1; ; attempt++) {
        const response = await route.fetch();
        const failed: { status_code: number }[] =
          response.status() === 400
            ? ((await response.json()).results ?? []).filter(
                (result: { status_code: number }) => result.status_code > 299,
              )
            : [];
        const locked =
          response.status() === 423 ||
          (failed.length > 0 &&
            failed.every((result) => result.status_code === 423));
        if (!locked || attempt > 5) return route.fulfill({ response });
        await new Promise((resolve) =>
          setTimeout(resolve, 250 * attempt + Math.random() * 250),
        );
      }
    }),
  );
}

/** The status badge in the header of a dispense order ("Status: …"). */
export function orderStatusBadge(page: Page) {
  return page.getByText(/^Status: /);
}

/** Closes the Collect Payment sheet that opens after billing. */
export async function closeCollectPayment(page: Page) {
  const sheet = page.getByRole("dialog", { name: "Collect Payment" });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
}

/**
 * Picks a product in a product picker (e.g. "Add Medication") by searching
 * for its name: products without a category are not listed under
 * "Medications".
 */
export async function pickProduct(page: Page, trigger: Locator, name: string) {
  await trigger.click();
  await page.locator('[data-slot="command-input"]').fill(name);
  await page.getByRole("option", { name, exact: true }).click();
}

/** The "Add Medication" picker below a bill or an open dispense order. */
export function addMedicationPicker(page: Page) {
  return page.getByRole("combobox").filter({ hasText: "Add Medication" });
}

export interface MedicationReturnRead {
  id: string;
  name: string;
  status: string;
  patient_invoice_id?: string | null;
}

/** Reads a medication return (a delivery order with a patient). */
export function getMedicationReturn(
  patient: PharmacyPatient,
  returnId: string,
): Promise<MedicationReturnRead> {
  return apiRequest(
    "GET",
    `/api/v1/facility/${patient.facilityId}/order/delivery/${returnId}/`,
  );
}

/** The patient's medication returns at the Pharmacy. */
export function medicationReturnsOf(patient: PharmacyPatient) {
  return apiList<MedicationReturnRead>(
    `/api/v1/facility/${patient.facilityId}/order/delivery/?patient=${patient.id}&patient_return=true&destination=${patient.pharmacy.id}&limit=100`,
  );
}

/**
 * Returns tablets of the medicine's batch to the Pharmacy through the API, as
 * the medication return page does: a Draft return with one item → Approved
 * → item received Completed/Normal → return Completed, which puts the
 * tablets back in stock and issues a refund invoice.
 */
export async function returnViaApi(
  patient: PharmacyPatient,
  medicine: SeededStock,
  quantity = 1,
): Promise<MedicationReturnRead> {
  const path = `/api/v1/facility/${patient.facilityId}/order/delivery/`;
  const order = await apiRequest<MedicationReturnRead>("POST", path, {
    name: `Medication Return - ${patient.name}`,
    status: "draft",
    destination: patient.pharmacy.id,
    patient: patient.id,
    extensions: {},
  });
  const item = {
    supplied_item_type: "product",
    supplied_item_condition: "normal",
    supplied_item: medicine.productId,
    supplied_item_quantity: String(quantity),
    extensions: {},
  };
  const delivery = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/supply_delivery/`,
    {
      ...item,
      status: "in_progress",
      destination: patient.pharmacy.id,
      order: order.id,
    },
  );
  const setStatus = (status: string) =>
    apiRequest("PUT", `${path}${order.id}/`, {
      name: order.name,
      status,
      destination: patient.pharmacy.id,
      patient: patient.id,
      extensions: {},
    });
  await setStatus("pending");
  await apiRequest("POST", `/api/v1/supply_delivery/upsert/`, {
    datapoints: [{ ...item, id: delivery.id, status: "completed" }],
  });
  await setStatus("completed");
  return getMedicationReturn(patient, order.id);
}
