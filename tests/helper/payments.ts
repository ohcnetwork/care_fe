import { expect, type Locator, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import {
  createChargeItem,
  createInvoice,
  issueInvoice,
  type InvoiceRead,
} from "tests/helper/billing";

/**
 * Seeding and UI helpers for the payment reconciliation specs. The basic
 * `createPayment` (a cash advance) is in `tests/helper/billing.ts`.
 */

/** The fixture location that the admin can pick in the payment form. */
export const PAYMENT_LOCATION = "Bio-Chemistry Lab";

export type PaymentMethod =
  "cash" | "ccca" | "cchk" | "cdac" | "chck" | "ddpo" | "debc";

/** A payment as the retrieve endpoint returns it. Amounts are decimal strings. */
export interface PaymentRead {
  id: string;
  status: "active" | "cancelled" | "draft" | "entered_in_error";
  reconciliation_type: "payment" | "advance" | "adjustment";
  method: PaymentMethod;
  amount: string;
  tendered_amount: string;
  returned_amount: string;
  is_credit_note: boolean;
  target_invoice?: { id: string; number: string; status: string } | null;
}

/**
 * Records a payment (or, with `isCreditNote`, a credit note) through the
 * API. The backend saves `tendered - returned` as the amount; `returned`
 * defaults to 0, so `amount` is also the tendered amount unless `tendered`
 * says otherwise.
 */
export function createPaymentRecord(
  facilityId: string,
  opts: {
    accountId: string;
    amount: string;
    tendered?: string;
    method?: PaymentMethod;
    reconciliationType?: "payment" | "advance" | "adjustment";
    isCreditNote?: boolean;
    targetInvoiceId?: string;
    paymentDatetime?: Date;
    referenceNumber?: string;
    note?: string;
  },
): Promise<PaymentRead> {
  const tendered = opts.tendered ?? opts.amount;
  return apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/payment_reconciliation/`,
    {
      account: opts.accountId,
      target_invoice: opts.targetInvoiceId,
      reconciliation_type: opts.reconciliationType ?? "advance",
      status: "active",
      kind: "deposit",
      issuer_type: "patient",
      outcome: "complete",
      method: opts.method ?? "cash",
      payment_datetime: (opts.paymentDatetime ?? new Date()).toISOString(),
      tendered_amount: tendered,
      returned_amount: String(Number(tendered) - Number(opts.amount)),
      is_credit_note: opts.isCreditNote ?? false,
      reference_number: opts.referenceNumber,
      note: opts.note,
    },
  );
}

/** Reads a payment. */
export function getPayment(
  facilityId: string,
  paymentId: string,
): Promise<PaymentRead> {
  return apiRequest(
    "GET",
    `/api/v1/facility/${facilityId}/payment_reconciliation/${paymentId}/`,
  );
}

/**
 * Seeds one charge item of `amount` on the account, puts it on an invoice
 * and issues the invoice. Returns the issued invoice.
 */
export async function seedIssuedInvoice(
  facilityId: string,
  opts: { patientId: string; accountId: string; title: string; amount: string },
): Promise<InvoiceRead> {
  const item = await createChargeItem(facilityId, opts);
  const invoice = await createInvoice(facilityId, {
    accountId: opts.accountId,
    chargeItemIds: [item.id],
  });
  return issueInvoice(facilityId, invoice.id);
}

/**
 * Opens a page that holds the payment sheet (an account or an invoice) and
 * waits for the extension schemas the sheet loads. The sheet resets its form
 * when they arrive, so a choice made before that is lost (the method radio
 * stays checked, but the form forgets it).
 */
export async function gotoPaymentPage(page: Page, url: string) {
  const extensions = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/extensions/" &&
      response.ok(),
  );
  await page.goto(url);
  await extensions;
}

/** Picks the location in the open payment sheet. */
export async function selectPaymentLocation(
  page: Page,
  sheet: Locator,
  name = PAYMENT_LOCATION,
) {
  await sheet
    .getByRole("combobox")
    .filter({ hasText: "Select Location" })
    .click();
  await page.getByPlaceholder("Search locations...").fill(name);
  await page.getByRole("option", { name, exact: true }).click();
  await expect(
    sheet.getByRole("combobox").filter({ hasText: name }),
  ).toBeVisible();
}

/**
 * A radio of the payment sheet. The radios are named by value, e.g.
 * `payment-method-cash`, `payment-type-advance`, `issuer-type-patient`; the
 * visible label is the text of the card around each one.
 */
export function paymentRadio(
  sheet: Locator,
  group: "payment-method" | "payment-type" | "issuer-type",
  value: string,
): Locator {
  return sheet.getByRole("radio", { name: `${group}-${value}` });
}
