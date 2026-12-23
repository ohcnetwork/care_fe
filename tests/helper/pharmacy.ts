import { expect, type Page, type Response } from "@playwright/test";
import Decimal from "decimal.js";
import { apiList, apiRequest } from "tests/helper/api";
import {
  createPayment,
  getInvoice,
  type InvoiceRead,
  type InvoiceStatus,
  setInvoiceStatus,
} from "tests/helper/billing";
import { submitCreateInvoice } from "tests/helper/invoices";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Helpers for pharmacy specs: the fixture Pharmacy, its stock, billing
 * prescriptions through the UI, paying invoices and completing dispense
 * orders.
 *
 * Roles at the Pharmacy (checked through the API on the fixture data):
 * the Pharmacy location has no department of its own, so access to it comes
 * from the facility's root department "Administration", where `care-nurse`
 * holds Nurse and `care-staff` holds Staff. Both can read the Pharmacy's
 * stock, supply deliveries and dispense orders, and both have Write
 * Medication Dispense, so they can dispense. Neither has Pharmacist
 * (`is_pharmacist`) nor Can Create Supply Delivery, which only Facility Admin
 * and Admin hold. No fixture user has the Pharmacist role.
 */

export interface PharmacyLocation {
  id: string;
  name: string;
}

/**
 * The fixture "Pharmacy" location. The setup-data project sets it to
 * inventory usage "store" and it holds the fixture stock of Paracetamol,
 * Ibuprofen, Amoxicillin and Gloves.
 */
export async function getPharmacyLocation(
  facilityId = getFacilityId(),
): Promise<PharmacyLocation> {
  // By name: specs add many locations, and the list is newest first.
  const locations = await apiList<PharmacyLocation>(
    `/api/v1/facility/${facilityId}/location/?mode=kind&name=Pharmacy&limit=100`,
  );
  const pharmacy = locations.find(({ name }) => name === "Pharmacy");
  if (!pharmacy) throw new Error("The facility has no Pharmacy fixture");
  return { id: pharmacy.id, name: pharmacy.name };
}

export interface LotStock {
  /** The inventory item id (a lot at the location). */
  inventoryItemId: string;
  /** The product (batch) id. */
  productId: string;
  productKnowledgeId: string;
  lotNumber?: string;
  /** Units in stock at the location. */
  netContent: number;
}

/**
 * Reads the stock of one lot of a product at a location (the Pharmacy by
 * default). `product` is the product knowledge name, e.g. "Paracetamol".
 * Pass `lotNumber` when the product has several lots there.
 */
export async function getLotStock(
  product: string,
  opts: { locationId?: string; lotNumber?: string; facilityId?: string } = {},
): Promise<LotStock> {
  const facilityId = opts.facilityId ?? getFacilityId();
  const locationId =
    opts.locationId ?? (await getPharmacyLocation(facilityId)).id;
  const params = new URLSearchParams({
    facility: facilityId,
    include_instance: "true",
    name: product,
    limit: "100",
  });
  const knowledge = (
    await apiList<{ id: string; name: string }>(
      `/api/v1/product_knowledge/?${params}`,
    )
  ).find(({ name }) => name === product);
  if (!knowledge) throw new Error(`No product knowledge named "${product}"`);
  const items = (
    await apiList<{
      id: string;
      net_content: string;
      product: { id: string; batch?: { lot_number?: string } | null };
    }>(
      `/api/v1/facility/${facilityId}/location/${locationId}/product/?product_knowledge=${knowledge.id}&limit=100`,
    )
  ).filter(
    ({ product: { batch } }) =>
      opts.lotNumber === undefined || batch?.lot_number === opts.lotNumber,
  );
  if (items.length !== 1) {
    throw new Error(
      `Expected one lot of "${product}"${opts.lotNumber ? ` with lot ${opts.lotNumber}` : ""} at the location, found ${items.length}`,
    );
  }
  const [item] = items;
  return {
    inventoryItemId: item.id,
    productId: item.product.id,
    productKnowledgeId: knowledge.id,
    lotNumber: item.product.batch?.lot_number,
    netContent: Number(item.net_content),
  };
}

export type DispenseOrderStatus =
  "draft" | "in_progress" | "completed" | "abandoned" | "entered_in_error";

export interface DispenseOrderRead {
  id: string;
  status: DispenseOrderStatus;
  name?: string | null;
  location: { id: string; name: string };
  patient: { id: string };
}

/** Reads a dispense order. */
export function getDispenseOrder(
  facilityId: string,
  dispenseOrderId: string,
): Promise<DispenseOrderRead> {
  return apiRequest(
    "GET",
    `/api/v1/facility/${facilityId}/order/dispense/${dispenseOrderId}/`,
  );
}

export interface OrderDispense {
  id: string;
  status: string;
  quantity: string;
  when_prepared?: string | null;
  dosage_instruction: unknown[];
  item: { id: string; product: { id: string } };
  charge_item?: {
    id: string;
    status: string;
    paid_invoice?: { id: string; status: InvoiceStatus } | null;
  } | null;
}

/** Lists the medication dispenses of a dispense order (any status). */
export function listOrderDispenses(
  dispenseOrderId: string,
  locationId: string,
): Promise<OrderDispense[]> {
  return apiList(
    `/api/v1/medication/dispense/?order=${dispenseOrderId}&location=${locationId}&limit=100`,
  );
}

/** The invoices the dispenses' charge items are on. */
function invoicesOf(dispenses: OrderDispense[]) {
  const invoices = new Map<string, InvoiceStatus>();
  for (const { charge_item } of dispenses) {
    const invoice = charge_item?.paid_invoice;
    if (invoice) invoices.set(invoice.id, invoice.status);
  }
  return invoices;
}

/**
 * Bills prescriptions from the Pharmacy's Bill Medications page, as a
 * pharmacist does, and returns the new dispense order and its issued invoice.
 *
 * Needs: an Active, Open account of the patient (`createAccount`), and
 * orders whose dosage gives a quantity, so the page auto-selects a lot for
 * each (e.g. `prescribeViaApi({ frequency: "QD", bounds: { bounds_duration:
 * { value: "1", unit: "d" } } })` bills 1 unit). `lots` is how many lots the
 * page should auto-select (default: one per prescription).
 *
 * Leaves the page on the dispense order, which the app has moved to In
 * Progress, with the Collect Payment sheet open for the issued invoice.
 */
export async function billViaUi(
  page: Page,
  opts: {
    patientId: string;
    prescriptionIds: string[];
    lots?: number;
    locationId?: string;
    facilityId?: string;
  },
): Promise<{ dispenseOrderId: string; invoiceId: string | undefined }> {
  const facilityId = opts.facilityId ?? getFacilityId();
  const locationId =
    opts.locationId ?? (await getPharmacyLocation(facilityId)).id;
  await page.goto(
    `/facility/${facilityId}/locations/${locationId}/medication_requests/patient/${opts.patientId}/bill/prescriptions/${opts.prescriptionIds.join(",")}`,
  );
  // Each auto-selected lot gets a quantity box
  await expect(page.getByRole("spinbutton")).toHaveCount(
    opts.lots ?? opts.prescriptionIds.length,
  );
  // Billing also creates the invoice. The backend numbers invoices under a
  // facility-wide lock taken with `nowait`, so a create that meets another
  // worker's create fails with 423 and the page opens the order without an
  // invoice. Like a user, this then issues it from the order.
  const invoicePath = `/api/v1/facility/${facilityId}/invoice/`;
  let invoiceCreateStatus: number | undefined;
  const onResponse = (response: Response) => {
    if (
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === invoicePath
    ) {
      invoiceCreateStatus = response.status();
    }
  };
  page.on("response", onResponse);
  try {
    await page.getByRole("button", { name: /^Bill Selected/ }).click();
    await page.waitForURL(
      new RegExp(
        `/locations/${locationId}/medication_dispense/order/[0-9a-f-]{36}(\\?|$)`,
      ),
    );
  } finally {
    page.off("response", onResponse);
  }
  const dispenseOrderId = new URL(page.url()).pathname.split("/").at(-1)!;
  // The page moves the new Draft order to In Progress on load
  await expect
    .poll(
      async () => (await getDispenseOrder(facilityId, dispenseOrderId)).status,
    )
    .toBe("in_progress");
  if (invoiceCreateStatus === 423) {
    await submitCreateInvoice(
      page,
      facilityId,
      page.getByRole("button", { name: /^Issue Invoice/ }),
    );
    // The page issues the invoice after creating it, then opens Collect Payment.
    await expect(
      page.getByRole("dialog", { name: "Collect Payment" }),
    ).toBeVisible();
  }
  const dispenses = await listOrderDispenses(dispenseOrderId, locationId);
  const [invoiceId] = invoicesOf(dispenses).keys();
  return { dispenseOrderId, invoiceId };
}

/**
 * Pays what is due on an issued invoice in cash through the API (a payment
 * against the invoice for total gross − payments + credit notes) and, by
 * default, marks it Balanced, as the app's Collect Payment sheet does.
 * Returns the invoice after these changes.
 */
export async function payInvoiceInFull(
  facilityId: string,
  invoiceId: string,
  opts: { balance?: boolean } = {},
): Promise<InvoiceRead> {
  const invoice = await getInvoice(facilityId, invoiceId);
  const due = new Decimal(invoice.total_gross)
    .minus(invoice.total_payments)
    .plus(invoice.total_credit_notes);
  if (due.gt(0)) {
    await createPayment(facilityId, {
      accountId: invoice.account.id,
      amount: due.toFixed(2),
      reconciliationType: "payment",
      targetInvoiceId: invoiceId,
    });
  }
  if (opts.balance ?? true) {
    return setInvoiceStatus(facilityId, invoiceId, "balanced");
  }
  return getInvoice(facilityId, invoiceId);
}

/**
 * Completes a dispense order through the API, as Complete Dispense does: its
 * open dispenses and then the order become Completed. By default it first
 * pays in full and balances every issued invoice of the order, because the
 * app only offers Complete Dispense once they are settled.
 */
export async function completeOrder(
  facilityId: string,
  dispenseOrderId: string,
  opts: { pay?: boolean } = {},
): Promise<DispenseOrderRead> {
  const order = await getDispenseOrder(facilityId, dispenseOrderId);
  const dispenses = await listOrderDispenses(
    dispenseOrderId,
    order.location.id,
  );
  if (opts.pay ?? true) {
    for (const [invoiceId, status] of invoicesOf(dispenses)) {
      if (status === "issued") await payInvoiceInFull(facilityId, invoiceId);
    }
  }
  const open = dispenses.filter(
    ({ status }) =>
      !["cancelled", "entered_in_error", "stopped", "declined"].includes(
        status,
      ) && status !== "completed",
  );
  if (open.length > 0) {
    await apiRequest("POST", `/api/v1/medication/dispense/upsert/`, {
      datapoints: open.map((dispense) => ({
        id: dispense.id,
        status: "completed",
        category: "outpatient",
        when_prepared: dispense.when_prepared,
        dosage_instruction: dispense.dosage_instruction,
      })),
    });
  }
  return apiRequest(
    "PATCH",
    `/api/v1/facility/${facilityId}/order/dispense/${dispenseOrderId}/`,
    { status: "completed" },
  );
}
