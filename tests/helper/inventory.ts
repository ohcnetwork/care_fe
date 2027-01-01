import { faker } from "@faker-js/faker";
import { apiList, apiRequest } from "tests/helper/api";
import { createChargeItemDefinition } from "tests/helper/billing";
import { findSeededMedicine } from "tests/helper/medication";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";
import { type APIResponse, expect, Page } from "tests/test";

import type { ChargeItemDefinitionRead } from "@/types/billing/chargeItemDefinition/chargeItemDefinition";
import type { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";

/**
 * Medicines the fixtures stock in the facility's Pharmacy: a search term and
 * the exact product name. Care 3.1 fixtures name them with strength and form;
 * earlier ones used the bare substance. The name is case-sensitive and
 * anchored, so products other specs create (e.g. "Paracetamol 500 mg Tablet")
 * never match.
 */
export const SEEDED_MEDICINES = {
  paracetamol: {
    search: "Paracetamol",
    name: /^Paracetamol(?: 500 mg tablet)?$/,
  },
  ibuprofen: { search: "Ibuprofen", name: /^Ibuprofen(?: 400 mg tablet)?$/ },
} as const;

export type SeededMedicine =
  (typeof SEEDED_MEDICINES)[keyof typeof SEEDED_MEDICINES];

const ORDER_UPDATE_PATH = /\/order\/(request|delivery)\/[^/]+\/$/;

/**
 * Status an order is expected to move to: "pending" when approved,
 * "completed" when marked as completed. Kept independent of src so the test
 * states the expected behaviour instead of following the app's definitions.
 */
type OrderStatusUpdate = "pending" | "completed";

/**
 * Runs `action` (e.g. clicking "Mark as Approved") and waits for the request
 * or delivery order update that moves the order to `status` to succeed.
 * Without this, a navigation right after the click can abort the in-flight
 * update and leave the order in its previous status.
 */
export async function waitForOrderUpdate(
  page: Page,
  status: OrderStatusUpdate,
  action: () => Promise<unknown>,
) {
  // The response wait is created before the action runs (array order), so a
  // fast response cannot arrive before the listener exists. Awaiting both
  // together also handles the wait's rejection if the action itself fails.
  const [res] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.request().method() === "PUT" &&
        ORDER_UPDATE_PATH.test(new URL(res.url()).pathname) &&
        res.request().postDataJSON()?.status === status,
    ),
    action(),
  ]);
  if (!res.ok()) {
    // `toBeOK()` only accepts APIResponse, so surface the status and body here.
    const body = await res.text().catch(() => "(body unavailable)");
    expect(
      res.ok(),
      `Order update to "${status}" failed: ${res.status()} ${body}`,
    ).toBe(true);
  }
}

/** A product (batch) as the product endpoints return it. */
export interface ProductFixture {
  id: string;
  product_knowledge: { id: string; slug: string; name: string };
  charge_item_definition?: {
    slug: string;
    category?: { slug: string };
    price_components?: Record<string, unknown>[];
    [key: string]: unknown;
  } | null;
  purchase_price?: string | null;
  batch?: { lot_number?: string } | null;
  expiration_date?: string | null;
  extensions?: Record<string, unknown>;
}

/** Asserts an API response is OK (showing its body if not) and returns its JSON. */
export async function responseData<T>(response: APIResponse): Promise<T> {
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

/**
 * Creates a Draft purchase delivery (external supply delivery order) to the
 * Pharmacy from a new supplier, for a new consumable product (a batch with a
 * lot number, expiry, purchase price and its own charge item definition),
 * with one In Progress item of 2 packs × 5 and an Abandoned and an Entered in
 * Error copy of it. `metadata` gives the definition codes, a discount
 * configuration and a tag, and the product extensions; `withoutPricingMetadata`
 * makes a product with no batch, expiry, price or definition, so it cannot be
 * combined with `metadata`. Returns the ids and the delivery's page URL.
 */
export async function createExternalDeliveryDraft(
  page: Page,
  options:
    | { metadata?: false; withoutPricingMetadata?: boolean }
    | { metadata: true; withoutPricingMetadata?: false } = {},
) {
  if (options.metadata && options.withoutPricingMetadata) {
    throw new Error(
      "createExternalDeliveryDraft: metadata needs a charge item definition; drop withoutPricingMetadata",
    );
  }
  const facilityId = getFacilityId();
  const apiUrl = getApiUrl();
  const headers = getApiHeaders();
  const batch = `edit-${faker.string.alphanumeric(10)}`;
  const orderName = `Delivery edit ${faker.string.alphanumeric(10)}`;

  const locations = await responseData<{
    results: { id: string; name: string }[];
  }>(
    await page.request.get(
      `${apiUrl}/api/v1/facility/${facilityId}/location/?mode=kind&name=Pharmacy&limit=100`,
      { headers },
    ),
  );
  const location = locations.results.find(({ name }) => name === "Pharmacy");
  expect(
    location,
    "The test facility must include its Pharmacy fixture",
  ).toBeDefined();
  const locationId = location!.id;

  // The pricing reference is a batch of the seeded Paracetamol, found by its
  // product knowledge (the filter takes its slug): the facility's whole
  // product list has no order, and other specs keep adding and changing
  // products in it. Oldest first, so a fixture batch comes before any batch
  // a spec adds to the seeded Paracetamol later.
  const paracetamol = await findSeededMedicine(SEEDED_MEDICINES.paracetamol);
  const products = await responseData<{ results: ProductFixture[] }>(
    await page.request.get(
      `${apiUrl}/api/v1/facility/${facilityId}/product/?product_knowledge=${encodeURIComponent(paracetamol.slug)}&ordering=created_date&limit=100`,
      { headers },
    ),
  );
  const referenceProduct = products.results.find(
    ({ charge_item_definition }) => charge_item_definition?.category?.slug,
  );
  expect(
    referenceProduct,
    "The test facility must stock the seeded Paracetamol with a priced batch",
  ).toBeDefined();

  const productKnowledge = await responseData<ProductKnowledgeBase>(
    await page.request.post(`${apiUrl}/api/v1/product_knowledge/`, {
      headers,
      data: {
        status: "active",
        product_type: "consumable",
        name: `Delivery product ${faker.string.alphanumeric(10)}`,
        slug_value: faker.string.uuid(),
        facility: facilityId,
        // Not copied from a fixture product: fixtures can store units that the
        // API's unit value set rejects.
        base_unit: {
          system: "http://unitsofmeasure.org",
          code: "{count}",
          display: "count",
        },
        names: [],
        storage_guidelines: [],
        definitional: null,
      },
    }),
  );
  const referenceDefinition = await responseData<ChargeItemDefinitionRead>(
    await page.request.get(
      `${apiUrl}/api/v1/facility/${facilityId}/charge_item_definition/${referenceProduct!.charge_item_definition!.slug}/`,
      { headers },
    ),
  );
  let chargeItemSlug: string | undefined;
  if (!options.withoutPricingMetadata) {
    const definition = await responseData<{ slug: string }>(
      await page.request.post(
        `${apiUrl}/api/v1/facility/${facilityId}/charge_item_definition/`,
        {
          headers,
          data: {
            slug_value: faker.string.uuid(),
            category: referenceDefinition.category?.slug ?? null,
            title: `Metadata pricing ${faker.string.alphanumeric(10)}`,
            status: "active",
            can_edit_charge_item: options.metadata
              ? true
              : referenceDefinition.can_edit_charge_item,
            discount_configuration: options.metadata
              ? { max_applicable: 1, applicability_order: "total_desc" }
              : referenceDefinition.discount_configuration,
            derived_from_uri: options.metadata
              ? "urn:care:delivery-edit:source"
              : referenceDefinition.derived_from_uri,
            description: options.metadata
              ? "Retain the existing pricing description"
              : referenceDefinition.description,
            purpose: options.metadata
              ? "Retain the existing pricing purpose"
              : referenceDefinition.purpose,
            price_components: options.metadata
              ? [
                  {
                    monetary_component_type: "base",
                    amount: "10.123456",
                    code: {
                      system: "urn:care:delivery-edit",
                      code: "base-reference",
                      display: "Base reference",
                    },
                  },
                  {
                    monetary_component_type: "surcharge",
                    amount: "2.5",
                    code: {
                      system: "urn:care:delivery-edit",
                      code: "handling-fee",
                      display: "Handling fee",
                    },
                  },
                  {
                    monetary_component_type: "tax",
                    factor: "18",
                    code: {
                      system: "urn:care:delivery-edit",
                      code: "tax-reference",
                      display: "Tax reference",
                    },
                  },
                  {
                    monetary_component_type: "discount",
                    factor: "5",
                    code: {
                      system: "urn:care:delivery-edit",
                      code: "discount-reference",
                      display: "Discount reference",
                    },
                  },
                ]
              : [{ monetary_component_type: "base", amount: "10" }],
          },
        },
      ),
    );
    chargeItemSlug = definition.slug;
  }
  if (options.metadata) {
    const tag = await responseData<{ id: string }>(
      await page.request.post(`${apiUrl}/api/v1/tag_config/`, {
        headers,
        data: {
          display: `Metadata tag ${faker.string.alphanumeric(10)}`,
          description: "Preserve the source pricing tag when cloning",
          category: "admin",
          status: "active",
          resource: "charge_item_definition",
          facility: facilityId,
        },
      }),
    );
    await responseData(
      await page.request.post(
        `${apiUrl}/api/v1/facility/${facilityId}/charge_item_definition/${chargeItemSlug}/set_tags/`,
        { headers, data: { tags: [{ tag: tag.id }] } },
      ),
    );
  }

  const product = await responseData<ProductFixture>(
    await page.request.post(
      `${apiUrl}/api/v1/facility/${facilityId}/product/`,
      {
        headers,
        data: {
          status: "active",
          product_knowledge: productKnowledge.slug,
          charge_item_definition: options.withoutPricingMetadata
            ? null
            : chargeItemSlug,
          ...(!options.withoutPricingMetadata && {
            batch: { lot_number: batch },
            expiration_date: "2031-01-31",
          }),
          standard_pack_size: 5,
          purchase_price: options.withoutPricingMetadata ? null : "2.5",
          extensions: options.metadata
            ? { core: { audit_marker: "preserve-product-metadata" } }
            : {},
        },
      },
    ),
  );
  const supplier = await responseData<{ id: string }>(
    await page.request.post(`${apiUrl}/api/v1/organization/`, {
      headers,
      data: {
        name: `Delivery supplier ${faker.string.alphanumeric(10)}`,
        org_type: "product_supplier",
      },
    }),
  );
  const order = await responseData<{ id: string }>(
    await page.request.post(
      `${apiUrl}/api/v1/facility/${facilityId}/order/delivery/`,
      {
        headers,
        data: {
          name: orderName,
          status: "draft",
          supplier: supplier.id,
          destination: locationId,
          extensions: {},
        },
      },
    ),
  );
  const deliveryPayload = {
    supplied_item_type: "product",
    supplied_item_condition: "normal",
    supplied_item: product.id,
    supplied_item_pack_quantity: 2,
    supplied_item_pack_size: 5,
    supplied_item_quantity: "10",
    total_purchase_price: "12.5",
    order: order.id,
    extensions: {},
  };
  const original = await responseData<{ id: string }>(
    await page.request.post(`${apiUrl}/api/v1/supply_delivery/`, {
      headers,
      data: { ...deliveryPayload, status: "in_progress" },
    }),
  );
  for (const status of ["abandoned", "entered_in_error"]) {
    await responseData(
      await page.request.post(`${apiUrl}/api/v1/supply_delivery/`, {
        headers,
        data: { ...deliveryPayload, status },
      }),
    );
  }

  const deliveryUrl = `/facility/${facilityId}/locations/${locationId}/inventory/external/deliveries/outgoing/${order.id}`;
  return {
    facilityId,
    apiUrl,
    headers,
    batch,
    orderName,
    locationId,
    product,
    supplier,
    order,
    original,
    deliveryUrl,
  };
}

/**
 * Units of a product (batch) in stock at a location, as the location's
 * inventory endpoint reports them (0 when the location has never held it).
 */
export async function locationStock(
  productId: string,
  locationId: string,
  facilityId = getFacilityId(),
): Promise<number> {
  const product = await apiRequest<{ product_knowledge: { id: string } }>(
    "GET",
    `/api/v1/facility/${facilityId}/product/${productId}/`,
  );
  const items = await apiList<{ product: { id: string }; net_content: string }>(
    `/api/v1/facility/${facilityId}/location/${locationId}/product/?product_knowledge=${product.product_knowledge.id}&limit=100`,
  );
  return Number(
    items.find((item) => item.product.id === productId)?.net_content ?? 0,
  );
}

/** Creates a vendor/distributor (a `product_supplier` organization). */
export function createSupplier(
  name = `E2E Supplier ${faker.string.alphanumeric(10)}`,
): Promise<{ id: string; name: string }> {
  return apiRequest("POST", `/api/v1/organization/`, {
    name,
    org_type: "product_supplier",
  });
}

export type OrderStatus =
  | "draft"
  | "pending"
  | "in_progress"
  | "completed"
  | "abandoned"
  | "entered_in_error";

/**
 * Moves a delivery order (purchase delivery or internal delivery) to
 * `status`, as its status menu does. The backend refuses changes after
 * Abandoned/Entered in Error, completing with unfinished items, and anything
 * but a cancel after Completed; cancelling reverses unconsumed stock.
 */
export async function setDeliveryOrderStatus(
  facilityId: string,
  orderId: string,
  status: OrderStatus,
): Promise<{ id: string; status: OrderStatus }> {
  const path = `/api/v1/facility/${facilityId}/order/delivery/${orderId}/`;
  const order = await apiRequest<{
    name: string;
    note?: string | null;
    extensions?: Record<string, unknown>;
  }>("GET", path);
  return apiRequest("PUT", path, {
    name: order.name,
    note: order.note,
    extensions: order.extensions ?? {},
    status,
  });
}

/**
 * Moves a request order (purchase order or stock request) to `status`, as
 * its status menu does. Abandoned cancels its items and Entered in Error
 * marks them Entered in Error; both are final.
 */
export async function setRequestOrderStatus(
  facilityId: string,
  orderId: string,
  status: OrderStatus,
): Promise<{ id: string; status: OrderStatus }> {
  const path = `/api/v1/facility/${facilityId}/order/request/${orderId}/`;
  const order = await apiRequest<{
    name: string;
    note?: string | null;
    intent: string;
    category: string;
    priority: string;
    reason: string;
  }>("GET", path);
  return apiRequest("PUT", path, {
    name: order.name,
    note: order.note,
    intent: order.intent,
    category: order.category,
    priority: order.priority,
    reason: order.reason,
    status,
  });
}

export interface SeededProduct {
  productKnowledge: { id: string; slug: string; name: string };
  /** The product (batch) id. */
  productId: string;
  lotNumber: string;
  /** Slug of the product's charge item definition, if it has a price. */
  chargeItemDefinitionSlug?: string;
}

export interface SeededStock extends SeededProduct {
  locationId: string;
  /** Units received, now in stock at the location. */
  quantity: number;
  supplierId: string;
  /** The completed purchase delivery. */
  deliveryOrderId: string;
  /** The received (Completed) delivery item. */
  supplyDeliveryId: string;
}

/**
 * Seeds known stock of a fresh product at a store location (the Pharmacy by
 * default), the way a purchase is received: a new Active product knowledge
 * and batch (with its own charge item definition unless `price` is null) →
 * a purchase delivery from a new supplier with one item of `quantity` units
 * → Approved → item received Completed/Normal → delivery Completed.
 * Throws unless the location then holds exactly `quantity` of the batch.
 */
export async function seedStock(
  opts: {
    /** Default 10. */
    quantity?: number;
    locationId?: string;
    /** Product knowledge name; unique by default. */
    name?: string;
    /** Default "consumable". */
    productType?: "consumable" | "medication" | "nutritional_product";
    /** Default `{count}` (tablets for a medication). */
    baseUnit?: { system: string; code: string; display: string };
    lotNumber?: string;
    /** ISO date-time; default two years from now. */
    expirationDate?: string;
    /** Base sale price per unit; default "10". null: no charge item definition. */
    price?: string | null;
    purchasePrice?: string;
    facilityId?: string;
    /** Product knowledge category slug. */
    category?: string;
  } = {},
): Promise<SeededStock> {
  const facilityId = opts.facilityId ?? getFacilityId();
  const locationId =
    opts.locationId ?? (await getPharmacyLocation(facilityId)).id;
  const quantity = opts.quantity ?? 10;
  const stamp = faker.string.alphanumeric(10);
  const productType = opts.productType ?? "consumable";
  const productKnowledge = await apiRequest<SeededStock["productKnowledge"]>(
    "POST",
    `/api/v1/product_knowledge/`,
    {
      status: "active",
      product_type: productType,
      name: opts.name ?? `E2E Stock ${stamp}`,
      slug_value: `e2e-${stamp.toLowerCase()}`,
      facility: facilityId,
      base_unit:
        opts.baseUnit ??
        (productType === "medication"
          ? {
              system: "http://unitsofmeasure.org",
              code: "{tbl}",
              display: "tablets",
            }
          : {
              system: "http://unitsofmeasure.org",
              code: "{count}",
              display: "count",
            }),
      names: [],
      storage_guidelines: [],
      definitional: null,
      category: opts.category,
    },
  );
  const price = opts.price === undefined ? "10" : opts.price;
  const definition =
    price === null
      ? undefined
      : await createChargeItemDefinition(facilityId, {
          title: `${productKnowledge.name} price`,
          amount: price,
        });
  const lotNumber = opts.lotNumber ?? `E2E-${stamp.toUpperCase()}`;
  const expiry = new Date();
  expiry.setFullYear(expiry.getFullYear() + 2);
  const product = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/product/`,
    {
      status: "active",
      product_knowledge: productKnowledge.slug,
      charge_item_definition: definition?.slug ?? null,
      batch: { lot_number: lotNumber },
      expiration_date: opts.expirationDate ?? expiry.toISOString(),
      purchase_price: opts.purchasePrice ?? null,
      extensions: {},
    },
  );
  const supplier = await createSupplier();
  const order = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/order/delivery/`,
    {
      name: `E2E Purchase delivery ${stamp}`,
      status: "draft",
      supplier: supplier.id,
      destination: locationId,
      extensions: {},
    },
  );
  const delivery = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/supply_delivery/`,
    {
      status: "in_progress",
      supplied_item_type: "product",
      supplied_item_condition: "normal",
      supplied_item: product.id,
      supplied_item_quantity: String(quantity),
      order: order.id,
      extensions: {},
    },
  );
  await setDeliveryOrderStatus(facilityId, order.id, "pending");
  await apiRequest("POST", `/api/v1/supply_delivery/upsert/`, {
    datapoints: [
      {
        id: delivery.id,
        status: "completed",
        supplied_item: product.id,
        supplied_item_quantity: String(quantity),
        supplied_item_condition: "normal",
        supplied_item_type: "product",
        extensions: {},
      },
    ],
  });
  await setDeliveryOrderStatus(facilityId, order.id, "completed");
  const stock = await locationStock(product.id, locationId, facilityId);
  if (stock !== quantity) {
    throw new Error(`seedStock: expected ${quantity} in stock, found ${stock}`);
  }
  return {
    productKnowledge: {
      id: productKnowledge.id,
      slug: productKnowledge.slug,
      name: productKnowledge.name,
    },
    productId: product.id,
    lotNumber,
    chargeItemDefinitionSlug: definition?.slug,
    locationId,
    quantity,
    supplierId: supplier.id,
    deliveryOrderId: order.id,
    supplyDeliveryId: delivery.id,
  };
}

/** An item to request: a product knowledge and a quantity. */
export interface RequestedItem {
  productKnowledgeId: string;
  quantity: number;
}

export interface SeededRequestOrder {
  id: string;
  name: string;
  /** The supply requests (items), in the order given. */
  items: { id: string }[];
}

interface RequestOrderOptions {
  /** Default "draft". Items are added first, then the status is set. */
  status?: OrderStatus;
  items?: RequestedItem[];
  name?: string;
  note?: string;
  /** Default "routine". */
  priority?: "routine" | "urgent" | "asap" | "stat";
  /** Default "order". */
  intent?: string;
  /** Default "nonstock". */
  category?: "central" | "nonstock";
  /** Default "ward_stock". */
  reason?: "patient_care" | "ward_stock";
  facilityId?: string;
}

async function createRequestOrder(
  opts: RequestOrderOptions & {
    destination: string;
    origin?: string;
    supplier?: string;
  },
): Promise<SeededRequestOrder> {
  const facilityId = opts.facilityId ?? getFacilityId();
  const order = await apiRequest<{ id: string; name: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/order/request/`,
    {
      name: opts.name,
      note: opts.note,
      status: "draft",
      origin: opts.origin,
      destination: opts.destination,
      supplier: opts.supplier,
      intent: opts.intent ?? "order",
      category: opts.category ?? "nonstock",
      priority: opts.priority ?? "routine",
      reason: opts.reason ?? "ward_stock",
    },
  );
  const items: { id: string }[] = [];
  for (const item of opts.items ?? []) {
    items.push(
      await apiRequest<{ id: string }>("POST", `/api/v1/supply_request/`, {
        order: order.id,
        item: item.productKnowledgeId,
        status: "active",
        quantity: String(item.quantity),
      }),
    );
  }
  if (opts.status && opts.status !== "draft") {
    await setRequestOrderStatus(facilityId, order.id, opts.status);
  }
  return { id: order.id, name: order.name, items };
}

/**
 * Creates a purchase order (an external request order) for a store (the
 * Pharmacy by default) from a supplier (a new one by default), with Active
 * items. `status: "pending"` is an approved order; "abandoned" cancels its
 * items.
 */
export async function createPurchaseOrder(
  opts: RequestOrderOptions & { supplier?: string; destination?: string } = {},
): Promise<SeededRequestOrder & { supplierId: string }> {
  const facilityId = opts.facilityId ?? getFacilityId();
  const supplierId = opts.supplier ?? (await createSupplier()).id;
  const order = await createRequestOrder({
    ...opts,
    name: opts.name ?? `E2E Purchase order ${faker.string.alphanumeric(10)}`,
    supplier: supplierId,
    destination: opts.destination ?? (await getPharmacyLocation(facilityId)).id,
  });
  return { ...order, supplierId };
}

/**
 * Creates a stock request (an internal request order): `destination` asks
 * `origin` for the items, which are Active. `status: "pending"` is an
 * approved request, which the origin sees under To Dispatch.
 */
export function createStockRequest(
  opts: RequestOrderOptions & { origin: string; destination: string },
): Promise<SeededRequestOrder> {
  return createRequestOrder({
    ...opts,
    name: opts.name ?? `E2E Stock request ${faker.string.alphanumeric(10)}`,
  });
}
