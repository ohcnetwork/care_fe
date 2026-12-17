import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import { createChargeItemDefinition } from "tests/helper/billing";
import {
  createSupplier,
  type OrderStatus,
  setDeliveryOrderStatus,
} from "tests/helper/inventory";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Helpers for the supply specs (purchase deliveries, stock requests, internal
 * deliveries, the Inventory page and printing): fixture locations, order
 * pages, delivery orders and their items, and the pickers these pages share.
 * `tests/helper/inventory.ts` seeds stock, purchase orders and stock requests.
 */

export interface SupplyLocation {
  id: string;
  name: string;
}

/** The facility location (kind) with exactly this name, e.g. "Bio-Chemistry Lab". */
export async function getLocationByName(
  name: string,
  facilityId = getFacilityId(),
): Promise<SupplyLocation> {
  const params = new URLSearchParams({ mode: "kind", name, limit: "100" });
  const location = (
    await apiList<SupplyLocation>(
      `/api/v1/facility/${facilityId}/location/?${params}`,
    )
  ).find((item) => item.name === name);
  if (!location) throw new Error(`The facility has no location "${name}"`);
  return { id: location.id, name: location.name };
}

/** The base path of a location's pages. */
export function locationPath(locationId: string, facilityId = getFacilityId()) {
  return `/facility/${facilityId}/locations/${locationId}`;
}

/**
 * A stock request's page at the receiving (requesting) location ("receive")
 * or at the sending location ("dispatch").
 */
export function stockRequestUrl(
  locationId: string,
  orderId: string,
  type: "receive" | "dispatch",
) {
  return `${locationPath(locationId)}/inventory/internal/${type}/orders/${orderId}`;
}

/** An internal delivery's page at the receiver ("receive") or sender ("dispatch"). */
export function internalDeliveryUrl(
  locationId: string,
  orderId: string,
  type: "receive" | "dispatch",
) {
  return `${locationPath(locationId)}/inventory/internal/${type}/deliveries/${orderId}`;
}

/** A purchase delivery's page at the store it delivers to. */
export function purchaseDeliveryUrl(locationId: string, orderId: string) {
  return `${locationPath(locationId)}/inventory/external/deliveries/incoming/${orderId}`;
}

/** A purchase order's page at the store it is for. */
export function purchaseOrderUrl(locationId: string, orderId: string) {
  return `${locationPath(locationId)}/inventory/external/orders/outgoing/${orderId}`;
}

/** Creates an Active consumable product knowledge (unit "count") with no batches. */
export function createProductKnowledge(
  name = `E2E Supply item ${faker.string.alphanumeric(10)}`,
  facilityId = getFacilityId(),
): Promise<{ id: string; slug: string; name: string }> {
  return apiRequest("POST", `/api/v1/product_knowledge/`, {
    status: "active",
    product_type: "consumable",
    name,
    slug_value: `e2e-${faker.string.alphanumeric(12).toLowerCase()}`,
    facility: facilityId,
    base_unit: {
      system: "http://unitsofmeasure.org",
      code: "{count}",
      display: "count",
    },
    names: [],
    storage_guidelines: [],
    definitional: null,
  });
}

export interface DeliveryOrderOptions {
  destination: string;
  /** An internal delivery's sender; omit for a purchase delivery. */
  origin?: string;
  /** A purchase delivery's supplier; a new one when omitted (without origin). */
  supplier?: string;
  name?: string;
  note?: string;
  facilityId?: string;
}

/**
 * Creates a Draft delivery order: an internal delivery when `origin` is
 * given, otherwise a purchase delivery from `supplier` (a new one by default).
 */
export async function createDeliveryOrder(
  opts: DeliveryOrderOptions,
): Promise<{ id: string; name: string; supplierId?: string }> {
  const facilityId = opts.facilityId ?? getFacilityId();
  const supplierId = opts.origin
    ? undefined
    : (opts.supplier ?? (await createSupplier()).id);
  const order = await apiRequest<{ id: string; name: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/order/delivery/`,
    {
      name:
        opts.name ??
        `E2E ${opts.origin ? "Delivery" : "Purchase delivery"} ${faker.string.alphanumeric(10)}`,
      note: opts.note,
      status: "draft",
      origin: opts.origin,
      supplier: supplierId,
      destination: opts.destination,
      extensions: {},
    },
  );
  return { id: order.id, name: order.name, supplierId };
}

/** Adds an item of `quantity` units of a product to a purchase delivery. */
export function addPurchaseDeliveryItem(
  orderId: string,
  opts: { productId: string; quantity: number; status?: string },
): Promise<{ id: string }> {
  return apiRequest("POST", `/api/v1/supply_delivery/`, {
    status: opts.status ?? "in_progress",
    supplied_item_type: "product",
    supplied_item_condition: "normal",
    supplied_item: opts.productId,
    supplied_item_quantity: String(opts.quantity),
    order: orderId,
    extensions: {},
  });
}

/**
 * Adds an item to an internal delivery: `quantity` units of a lot (inventory
 * item) at the sender, optionally against a requested item of a stock
 * request. Saving it takes the units from the sender's stock at once.
 */
export function addInternalDeliveryItem(
  orderId: string,
  opts: { inventoryItemId: string; quantity: number; supplyRequestId?: string },
): Promise<{ id: string }> {
  return apiRequest("POST", `/api/v1/supply_delivery/`, {
    status: "in_progress",
    supplied_item_type: "product",
    supplied_item_condition: "normal",
    supplied_inventory_item: opts.inventoryItemId,
    supplied_item_quantity: String(opts.quantity),
    supply_request: opts.supplyRequestId,
    order: orderId,
    extensions: {},
  });
}

/** The inventory item (the lot at a location) of a product. */
export async function inventoryItemId(
  productId: string,
  locationId: string,
  facilityId = getFacilityId(),
): Promise<string> {
  const product = await apiRequest<{ product_knowledge: { id: string } }>(
    "GET",
    `/api/v1/facility/${facilityId}/product/${productId}/`,
  );
  const item = (
    await apiList<{ id: string; product: { id: string } }>(
      `/api/v1/facility/${facilityId}/location/${locationId}/product/?product_knowledge=${product.product_knowledge.id}&limit=100`,
    )
  ).find((inventory) => inventory.product.id === productId);
  if (!item) {
    throw new Error(`No inventory item of ${productId} at the location`);
  }
  return item.id;
}

/** Two years from now, as an ISO date-time. */
function inTwoYears() {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 2);
  return date.toISOString();
}

/**
 * Creates an Active product (batch) of a product knowledge: with a lot
 * number unless `lotNumber` is null, and its own charge item definition (base
 * price `price`, default "10") unless `price` is null. Returns its id.
 */
export async function createProduct(opts: {
  productKnowledge: { slug: string; name: string };
  lotNumber?: string | null;
  /** ISO date-time; default two years from now. */
  expirationDate?: string;
  price?: string | null;
  facilityId?: string;
}): Promise<string> {
  const facilityId = opts.facilityId ?? getFacilityId();
  const definition =
    opts.price === null
      ? undefined
      : await createChargeItemDefinition(facilityId, {
          title: `${opts.productKnowledge.name} ${faker.string.alphanumeric(6)}`,
          amount: opts.price ?? "10",
        });
  const lotNumber =
    opts.lotNumber === undefined
      ? `E2E-${faker.string.alphanumeric(8).toUpperCase()}`
      : opts.lotNumber;
  const product = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/product/`,
    {
      status: "active",
      product_knowledge: opts.productKnowledge.slug,
      charge_item_definition: definition?.slug ?? null,
      ...(lotNumber ? { batch: { lot_number: lotNumber } } : {}),
      expiration_date: opts.expirationDate ?? inTwoYears(),
      extensions: {},
    },
  );
  return product.id;
}

/**
 * Receives a new batch of an existing product knowledge at a store, the way
 * `seedStock` does: a product (see {@link createProduct}) → a purchase
 * delivery of `quantity` → Approved → received → Completed. Returns the
 * product id.
 */
export async function receiveBatch(opts: {
  productKnowledge: { slug: string; name: string };
  locationId: string;
  quantity: number;
  lotNumber?: string | null;
  /** ISO date-time; default two years from now. */
  expirationDate?: string;
  price?: string | null;
  facilityId?: string;
}): Promise<string> {
  const facilityId = opts.facilityId ?? getFacilityId();
  const product = { id: await createProduct({ ...opts, facilityId }) };
  const order = await createDeliveryOrder({
    destination: opts.locationId,
    facilityId,
  });
  const item = await addPurchaseDeliveryItem(order.id, {
    productId: product.id,
    quantity: opts.quantity,
  });
  await setDeliveryOrderStatus(facilityId, order.id, "pending");
  await apiRequest("POST", `/api/v1/supply_delivery/upsert/`, {
    datapoints: [
      {
        id: item.id,
        status: "completed",
        supplied_item: product.id,
        supplied_item_quantity: String(opts.quantity),
        supplied_item_condition: "normal",
        supplied_item_type: "product",
        extensions: {},
      },
    ],
  });
  await setDeliveryOrderStatus(facilityId, order.id, "completed");
  return product.id;
}

/** Reads a delivery order's status. */
export async function deliveryOrderStatus(
  orderId: string,
  facilityId = getFacilityId(),
): Promise<OrderStatus> {
  return (
    await apiRequest<{ status: OrderStatus }>(
      "GET",
      `/api/v1/facility/${facilityId}/order/delivery/${orderId}/`,
    )
  ).status;
}

/** Reads a request order's (purchase order or stock request) status. */
export async function requestOrderStatus(
  orderId: string,
  facilityId = getFacilityId(),
): Promise<OrderStatus> {
  return (
    await apiRequest<{ status: OrderStatus }>(
      "GET",
      `/api/v1/facility/${facilityId}/order/request/${orderId}/`,
    )
  ).status;
}

/** The items of a delivery order (any status), oldest first. */
export function listDeliveryItems(
  orderId: string,
  facilityId = getFacilityId(),
) {
  return apiList<{
    id: string;
    status: string;
    supplied_item_condition: string;
    supplied_item_quantity: string;
  }>(
    `/api/v1/supply_delivery/?order=${orderId}&facility=${facilityId}&ordering=created_date&limit=100`,
  );
}

/**
 * Picks a product knowledge in the open product picker ("Search Product
 * Knowledge"), as Add Item opens it on the delivery and request pages.
 */
export async function pickProductKnowledge(page: Page, name: string) {
  const search = page.getByPlaceholder("Search Product Knowledge");
  await search.fill(name);
  await page
    .getByRole("option")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first()
    .click();
  // The picker is modal; the page is hidden from role queries until it closes.
  await expect(search).toBeHidden();
}

/**
 * Opens an autocomplete (a location, vendor or supplier picker), searches
 * for `option` in its search box (`searchLabel`, e.g. "Search location") and
 * picks it.
 */
export async function chooseAutocompleteOption(
  page: Page,
  trigger: Locator,
  searchLabel: string,
  option: string,
) {
  await trigger.click();
  await page.getByRole("combobox", { name: searchLabel }).fill(option);
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(page.getByRole("option", { name: option })).toBeHidden();
}

/** The value shown under a label in an order's details card. */
export function detailValue(page: Page, label: string): Locator {
  return page
    .locator("label")
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator("xpath=following-sibling::*[1]");
}

/**
 * The status menu (⋮ "Actions") in a delivery order's header, not the
 * "Actions" menus of its item rows.
 */
export function orderActionsMenu(page: Page): Locator {
  return page.locator('button[aria-label="Actions"]:not(table *)');
}

/** The saved items table of a delivery order page (it has an "Item" column). */
export function deliveryItemsTable(page: Page): Locator {
  return page.getByRole("table").filter({
    has: page.getByRole("columnheader", { name: "Item", exact: true }),
  });
}

/**
 * Waits for a list request of request orders ("request") or delivery orders
 * ("delivery") whose query has these parameters, e.g. `{ origin, status }`.
 * Create it before the navigation or tab click that sends the request.
 */
export function waitForOrderList(
  page: Page,
  kind: "request" | "delivery",
  params: Record<string, string>,
) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === "GET" &&
      url.pathname.endsWith(`/order/${kind}/`) &&
      Object.entries(params).every(
        ([key, value]) => url.searchParams.get(key) === value,
      )
    );
  });
}

/** The row of an order in a list table, found by its unique name. */
export function orderRow(page: Page, name: string): Locator {
  return page.getByRole("row").filter({
    has: page.getByRole("cell", { name, exact: true }),
  });
}
