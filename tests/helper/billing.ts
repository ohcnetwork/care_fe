import { faker } from "@faker-js/faker";
import { expect, type Page } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import { guardRoute } from "tests/helper/route";

/**
 * API seeding helpers for billing specs (accounts, charge items, invoices,
 * payments). Billing states such as "billed" or "payment against an invoice"
 * need several chained calls, so specs seed them here and drive the UI only
 * for the behaviour under test.
 */

export interface SeededAccount {
  id: string;
  name: string;
}

export interface SeededResource {
  id: string;
}

function post<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>("POST", path, body);
}

export function createAccount(
  facilityId: string,
  patientId: string,
  opts: { name: string; status?: string; billing_status?: string },
): Promise<SeededAccount> {
  return post(`/api/v1/facility/${facilityId}/account/`, {
    name: opts.name,
    status: opts.status ?? "active",
    billing_status: opts.billing_status ?? "open",
    patient: patientId,
    service_period: { start: new Date().toISOString() },
  });
}

export function createChargeItem(
  facilityId: string,
  opts: {
    patientId: string;
    accountId: string;
    title: string;
    status?: string;
    amount?: string;
  },
): Promise<SeededResource> {
  return post(`/api/v1/facility/${facilityId}/charge_item/`, {
    title: opts.title,
    status: opts.status ?? "billable",
    quantity: "1",
    unit_price_components: [
      { monetary_component_type: "base", amount: opts.amount ?? "100" },
    ],
    patient: opts.patientId,
    account: opts.accountId,
  });
}

/** Creates a draft invoice; the backend marks its charge items as billed. */
export function createInvoice(
  facilityId: string,
  opts: { accountId: string; chargeItemIds: string[] },
): Promise<SeededResource> {
  return post(`/api/v1/facility/${facilityId}/invoice/`, {
    status: "draft",
    account: opts.accountId,
    charge_items: opts.chargeItemIds,
  });
}

export function createPayment(
  facilityId: string,
  opts: {
    accountId: string;
    amount: string;
    status?: string;
    reconciliationType?: string;
    targetInvoiceId?: string;
  },
): Promise<SeededResource> {
  return post(`/api/v1/facility/${facilityId}/payment_reconciliation/`, {
    account: opts.accountId,
    target_invoice: opts.targetInvoiceId,
    reconciliation_type: opts.reconciliationType ?? "advance",
    status: opts.status ?? "active",
    kind: "deposit",
    issuer_type: "patient",
    outcome: "complete",
    method: "cash",
    payment_datetime: new Date().toISOString(),
    tendered_amount: opts.amount,
    returned_amount: "0",
    is_credit_note: false,
  });
}

export type AccountStatus =
  "active" | "inactive" | "entered_in_error" | "on_hold";

export type AccountBillingStatus =
  | "open"
  | "carecomplete_notbilled"
  | "billing"
  | "closed_baddebt"
  | "closed_voided"
  | "closed_completed"
  | "closed_combined";

/** An account as the retrieve endpoint returns it. Amounts are decimal strings. */
export interface AccountRead {
  id: string;
  name: string;
  status: AccountStatus;
  billing_status: AccountBillingStatus;
  description?: string | null;
  service_period: { start?: string; end?: string };
  /** Sum of the billed and paid charge items. */
  total_gross: string;
  /** Sum of the active, complete payments (credit notes subtract). */
  total_paid: string;
  total_balance: string;
  /** Sum of the charge items not yet on an invoice. */
  total_billable_charge_items: string;
  patient: { id: string };
  /** Missing or `{}` when the account has none. */
  primary_encounter?: { id?: string } | null;
  tags: { id: string; display: string }[];
}

/**
 * Reads an account, including its totals (`total_gross`, `total_paid`,
 * `total_balance`, `total_billable_charge_items`). The backend recalculates
 * them on every invoice and payment write, but not when a charge item is
 * created: call {@link rebalanceAccount} first to read those.
 */
export function getAccount(
  facilityId: string,
  accountId: string,
): Promise<AccountRead> {
  return apiRequest(
    "GET",
    `/api/v1/facility/${facilityId}/account/${accountId}/`,
  );
}

/**
 * Recalculates an account's totals, as Rebalance on the account page does,
 * and returns the account.
 */
export function rebalanceAccount(
  facilityId: string,
  accountId: string,
): Promise<AccountRead> {
  return post(
    `/api/v1/facility/${facilityId}/account/${accountId}/rebalance/`,
    {},
  );
}

/**
 * Changes an account's fields and returns it. The update endpoint needs the
 * whole account, so this reads it first and sends the current values with
 * `updates` on top. Pass `primary_encounter` (an encounter id of the same
 * patient and facility) to set the primary encounter.
 */
export async function updateAccount(
  facilityId: string,
  accountId: string,
  updates: Partial<{
    name: string;
    status: AccountStatus;
    billing_status: AccountBillingStatus;
    description: string;
    service_period: { start: string; end?: string };
    primary_encounter: string;
  }>,
): Promise<AccountRead> {
  const account = await getAccount(facilityId, accountId);
  return apiRequest(
    "PUT",
    `/api/v1/facility/${facilityId}/account/${accountId}/`,
    {
      name: account.name,
      status: account.status,
      billing_status: account.billing_status,
      description: account.description,
      service_period: account.service_period,
      ...updates,
    },
  );
}

/**
 * Makes `encounterId` the account's primary encounter. The backend refuses an
 * encounter that is already another account's primary encounter.
 */
export function setPrimaryEncounter(
  facilityId: string,
  accountId: string,
  encounterId: string,
): Promise<AccountRead> {
  return updateAccount(facilityId, accountId, {
    primary_encounter: encounterId,
  });
}

export type ChargeItemStatus =
  | "billable"
  | "not_billable"
  | "aborted"
  | "billed"
  | "paid"
  | "entered_in_error";

/** A charge item as the list endpoint returns it. Amounts are decimal strings. */
export interface ChargeItemRead {
  id: string;
  title: string;
  status: ChargeItemStatus;
  quantity: string;
  total_price: string;
  /** The invoice the item is on, if any. */
  paid_invoice?: { id: string; status: InvoiceStatus; number?: string } | null;
  charge_item_definition?: { id: string; slug: string; title: string } | null;
  service_resource?: string | null;
  service_resource_id?: string | null;
}

/** Lists an account's charge items (up to 100), newest first. */
export function listChargeItems(
  facilityId: string,
  accountId: string,
  opts: { status?: ChargeItemStatus } = {},
): Promise<ChargeItemRead[]> {
  const params = new URLSearchParams({
    account: accountId,
    limit: "100",
    ordering: "-created_date",
  });
  if (opts.status) params.set("status", opts.status);
  return apiList(`/api/v1/facility/${facilityId}/charge_item/?${params}`);
}

export type InvoiceStatus =
  "draft" | "issued" | "balanced" | "cancelled" | "entered_in_error";

/** An invoice as the retrieve endpoint returns it. Amounts are decimal strings. */
export interface InvoiceRead {
  id: string;
  number: string;
  title?: string | null;
  status: InvoiceStatus;
  locked: boolean;
  issue_date?: string | null;
  payment_terms?: string | null;
  note?: string | null;
  /** The list endpoint shows 0 while the invoice is locked; retrieve doesn't. */
  total_net: string;
  /** The list endpoint shows 0 while the invoice is locked; retrieve doesn't. */
  total_gross: string;
  total_payments: string;
  total_credit_notes: string;
  account: { id: string; name: string };
  charge_items: { id: string; title: string; status?: ChargeItemStatus }[];
  payments: { id: string }[];
  credit_notes: { id: string }[];
}

/**
 * Reads an invoice. Admin can read a locked invoice; a user without Can
 * Manage Locked Invoice gets 403.
 */
export function getInvoice(
  facilityId: string,
  invoiceId: string,
): Promise<InvoiceRead> {
  return apiRequest(
    "GET",
    `/api/v1/facility/${facilityId}/invoice/${invoiceId}/`,
  );
}

/**
 * Issues a draft invoice (status `issued`, issue date now), as Issue Invoice
 * in the app does. Its charge items stay `billed`.
 */
export function issueInvoice(
  facilityId: string,
  invoiceId: string,
): Promise<InvoiceRead> {
  return apiRequest(
    "PUT",
    `/api/v1/facility/${facilityId}/invoice/${invoiceId}/`,
    { status: "issued", issue_date: new Date().toISOString() },
  );
}

/**
 * Moves an invoice to `status` the way the app does:
 * - `issued`: see {@link issueInvoice} (from draft only);
 * - `balanced`: from issued only; its billed charge items become `paid`;
 * - `cancelled` / `entered_in_error`: through the cancel endpoint; its charge
 *   items go back to `billable`. Final: a cancelled invoice can't change again.
 */
export function setInvoiceStatus(
  facilityId: string,
  invoiceId: string,
  status: Exclude<InvoiceStatus, "draft">,
): Promise<InvoiceRead> {
  const path = `/api/v1/facility/${facilityId}/invoice/${invoiceId}/`;
  switch (status) {
    case "issued":
      return issueInvoice(facilityId, invoiceId);
    case "balanced":
      return apiRequest("PUT", path, { status });
    case "cancelled":
    case "entered_in_error":
      return apiRequest("POST", `${path}cancel_invoice/`, { reason: status });
  }
}

/**
 * Locks an invoice. A locked invoice shows **Locked** in place of its totals
 * and only users with Can Manage Locked Invoice can open it, so unlock it in
 * `afterEach`/`finally`.
 */
export function lockInvoice(
  facilityId: string,
  invoiceId: string,
): Promise<InvoiceRead> {
  return post(`/api/v1/facility/${facilityId}/invoice/${invoiceId}/lock/`, {});
}

/** Unlocks an invoice locked with {@link lockInvoice}. */
export function unlockInvoice(
  facilityId: string,
  invoiceId: string,
): Promise<InvoiceRead> {
  return post(
    `/api/v1/facility/${facilityId}/invoice/${invoiceId}/unlock/`,
    {},
  );
}

/**
 * Cancels a payment (or credit note) through the cancel endpoint, as Cancel
 * Payment in the app does. `entered_in_error` marks it Entered in Error
 * instead. The account totals are recalculated.
 */
export function cancelPayment(
  facilityId: string,
  paymentId: string,
  reason: "cancelled" | "entered_in_error" = "cancelled",
): Promise<{ id: string; status: string }> {
  return post(
    `/api/v1/facility/${facilityId}/payment_reconciliation/${paymentId}/cancel_payment_reconciliation/`,
    { reason },
  );
}

export interface SeededDefinition {
  id: string;
  /** The full slug (`f-<facility>-<slug value>`), used in API paths. */
  slug: string;
  title: string;
}

/** A price component of a definition or charge item. */
export interface PriceComponent {
  monetary_component_type:
    "base" | "surcharge" | "discount" | "tax" | "informational";
  amount?: string;
  factor?: string;
  code?: { system: string; code: string; display: string };
}

/**
 * Creates a charge item definition. By default it is Active, has one base
 * price of `amount` (default "100"), no category and allows editing charge
 * items made from it. `category` is a resource category slug (see
 * {@link createResourceCategory}). Titles get no suffix: pass a unique one.
 */
export function createChargeItemDefinition(
  facilityId: string,
  opts: {
    title: string;
    amount?: string;
    /** Replaces the single base price built from `amount`. */
    priceComponents?: PriceComponent[];
    category?: string;
    canEditChargeItem?: boolean;
    status?: "draft" | "active" | "retired";
    description?: string;
    purpose?: string;
    slugValue?: string;
  },
): Promise<SeededDefinition> {
  return post(`/api/v1/facility/${facilityId}/charge_item_definition/`, {
    title: opts.title,
    slug_value:
      opts.slugValue ?? `e2e-${faker.string.alphanumeric(12).toLowerCase()}`,
    status: opts.status ?? "active",
    category: opts.category ?? null,
    can_edit_charge_item: opts.canEditChargeItem ?? true,
    discount_configuration: null,
    description: opts.description,
    purpose: opts.purpose,
    price_components: opts.priceComponents ?? [
      { monetary_component_type: "base", amount: opts.amount ?? "100" },
    ],
  });
}

/**
 * Sub types the app gives resource categories. Bed charges are offered on the
 * account's Bed Charge Items tab.
 */
export type ResourceCategorySubType =
  | "all:other"
  | "charge_item_definition:location:bed_charges"
  | "charge_item_definition:schedule:practitioner"
  | "charge_item_definition:schedule:location"
  | "charge_item_definition:schedule:healthcare_service";

/**
 * Creates a facility resource category (for charge item definitions, product
 * knowledge or activity definitions) and returns it with its full slug.
 * `parent` is the parent category's slug; it must have the same
 * `resourceType`.
 */
export function createResourceCategory(
  facilityId: string,
  opts: {
    title: string;
    resourceType:
      "charge_item_definition" | "product_knowledge" | "activity_definition";
    subType?: ResourceCategorySubType;
    parent?: string;
  },
): Promise<SeededDefinition> {
  return post(`/api/v1/facility/${facilityId}/resource_category/`, {
    title: opts.title,
    slug_value: `e2e-${faker.string.alphanumeric(12).toLowerCase()}`,
    resource_type: opts.resourceType,
    resource_sub_type: opts.subType ?? "all:other",
    parent: opts.parent,
  });
}

/**
 * Creates an Active tag config scoped to the facility, for `resource`
 * (e.g. "account", "charge_item_definition", "supply_delivery_order").
 * `parent` makes it a child of a tag group.
 */
export function createTagConfig(
  facilityId: string,
  opts: {
    resource: string;
    display: string;
    category?: string;
    description?: string;
    parent?: string;
  },
): Promise<{ id: string; display: string }> {
  return post(`/api/v1/tag_config/`, {
    resource: opts.resource,
    display: opts.display,
    category: opts.category ?? "admin",
    description: opts.description ?? "",
    status: "active",
    facility: facilityId,
    parent: opts.parent,
  });
}

/** Creates an Active account tag config; see {@link createTagConfig}. */
export function createAccountTagConfig(
  facilityId: string,
  opts: { display: string; category?: string; parent?: string },
): Promise<{ id: string; display: string }> {
  return createTagConfig(facilityId, { ...opts, resource: "account" });
}

/**
 * Serves the facility with the given permissions removed, so a spec can
 * assert the UI for a user who lacks them. Superusers bypass facility
 * permissions entirely, so pair this with a non-superuser storage state.
 */
export async function withoutFacilityPermissions(
  page: Page,
  facilityId: string,
  permissions: string[],
) {
  await page.route(
    `**/api/v1/facility/${facilityId}/`,
    guardRoute(async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const facility = await response.json();
      expect(Array.isArray(facility.permissions)).toBe(true);
      facility.permissions = facility.permissions.filter(
        (permission: string) => !permissions.includes(permission),
      );
      await route.fulfill({ response, json: facility });
    }),
  );
}
