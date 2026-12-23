import {
  expect,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";
import Decimal from "decimal.js";
import { gotoWithFormsReady } from "tests/helper/accounts";
import { apiRequest } from "tests/helper/api";
import {
  createChargeItem,
  createInvoice,
  issueInvoice,
  type InvoiceRead,
} from "tests/helper/billing";
import { locationTrigger, selectLocation } from "tests/helper/ui";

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
      returned_amount: new Decimal(tendered).minus(opts.amount).toString(),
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
 * waits until `ready` (content that renders with the sheet; by default the
 * page's amounts) shows and the extension schemas the sheet loads, fetched
 * or restored from the cache, are applied. The sheet resets its form when
 * they arrive, so a choice made before that is lost (the method radio stays
 * checked, but the form forgets it).
 */
export async function gotoPaymentPage(
  page: Page,
  url: string,
  ready: () => Promise<void> = () =>
    expect(page.locator('[data-slot="monetary-value"]').first()).toBeVisible(),
) {
  await gotoWithFormsReady(page, url, ready);
}

/**
 * The column of each payment field in the payments table, which stacks the
 * fields: Account over Issuer Type, "Type · Status" over Method (and Issuer
 * Type, when the table has no Account column), Date over Payment ID.
 */
const PAYMENT_COLUMNS: Record<string, RegExp> = {
  Account: /^Account/,
  "Issuer Type": /Issuer Type/,
  Type: /^Type · Status/,
  Status: /^Type · Status/,
  Method: /^Type · Status/,
  Invoice: /^Invoice/,
  Date: /^Date/,
  Amount: /^Amount/,
};

/**
 * Asserts that each field of a payment row shows in its column (e.g.
 * `{ Type: "Advance", Method: "Cash" }`). A payment without an invoice shows
 * "—" under Invoice, and an Active payment shows no status badge.
 */
export async function expectPaymentRowCells(
  table: Locator,
  row: Locator,
  cells: Partial<Record<keyof typeof PAYMENT_COLUMNS, string | RegExp>>,
) {
  await expect(row).toBeVisible();
  const headers = (await table.getByRole("columnheader").allTextContents()).map(
    (header) => header.trim(),
  );
  for (const [field, text] of Object.entries(cells)) {
    const index = headers.findIndex((header) =>
      PAYMENT_COLUMNS[field].test(header),
    );
    expect(index, `column of "${field}" in ${headers.join(", ")}`).not.toBe(-1);
    const cell = row.getByRole("cell").nth(index);
    if (field === "Status" && text === "Active") {
      // Only the other statuses show a badge.
      await expect(cell.locator('[data-slot="badge"]'), field).toHaveCount(0);
    } else {
      await expect(cell, field).toContainText(text!);
    }
  }
}

/** Picks the location in the open payment sheet. */
export async function selectPaymentLocation(
  page: Page,
  sheet: Locator,
  name = PAYMENT_LOCATION,
) {
  const trigger = locationTrigger(sheet);
  await selectLocation(page, trigger, name);
  await expect(trigger).toContainText(name);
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

/**
 * Makes the choices of an open payment sheet (`choose`) and clicks its submit
 * button until the payment POST goes out, then waits for its response.
 *
 * The sheet resets its form whenever the invoice reloads, so a submit can
 * send nothing and flag the cleared fields instead: then nothing was saved,
 * and the choices are made again. A POST that went out is never sent again,
 * whatever its outcome, except when the backend refused it at once with 423
 * Locked (another write held the row; nothing changed).
 */
export async function submitPaymentSheet(
  page: Page,
  submit: Locator,
  choose: () => Promise<void>,
) {
  const isPaymentPost = (request: Request) =>
    request.method() === "POST" &&
    new URL(request.url()).pathname.endsWith("/payment_reconciliation/");
  for (let attempt = 1; ; attempt++) {
    await choose();
    // A submit that passes the form's checks sends the POST at once.
    const sent = page
      .waitForRequest(isPaymentPost, { timeout: 5_000 })
      .catch(() => undefined);
    await submit.click();
    const request = await sent;
    if (request) {
      const response = await request.response();
      expect(response, "the payment POST got no response").toBeTruthy();
      if (response!.status() !== 423) {
        expect(response!.ok(), await response!.text()).toBe(true);
        return;
      }
    }
    expect(attempt, "the payment sheet never sent its POST").toBeLessThan(6);
  }
}

/**
 * Records a payment on an issued invoice's page through Record Payment and
 * waits for "Payment Recorded Successfully!". Returns the sheet.
 *
 * The sheet resets its form whenever the invoice reloads (issuing it reloads
 * it, and the sheet that Issue Invoice opens can reset after a choice), so
 * this closes an open sheet, opens it again from the page, and picks the
 * method again if the form has forgotten it. `amount` (default: the amount
 * due, prefilled) is also typed as the cash received.
 */
export async function recordInvoicePayment(
  page: Page,
  { method = "cash", amount }: { method?: PaymentMethod; amount?: string } = {},
): Promise<Locator> {
  const sheet = page.getByRole("dialog", { name: "Collect Payment" });
  const submit = sheet.getByRole("button", { name: "Record Payment" });
  if (await sheet.isVisible()) {
    await sheet
      .getByRole("button", { name: "Close", exact: true })
      .first()
      .click();
    await expect(sheet).toBeHidden();
  }
  await page.getByRole("button", { name: /^Record Payment/ }).click();
  await expect(submit).toBeEnabled();
  await selectPaymentLocation(page, sheet);
  const other: PaymentMethod = method === "cash" ? "ddpo" : "cash";
  await submitPaymentSheet(page, submit, async () => {
    // A checked radio ignores a click, so pick another one first.
    await paymentRadio(sheet, "payment-method", other).click();
    await paymentRadio(sheet, "payment-method", method).click();
    if (amount) {
      await sheet.getByRole("textbox", { name: "Amount Paid" }).fill(amount);
      if (method === "cash")
        await sheet.getByLabel("Amount Received").fill(amount);
    }
  });
  await expect(sheet.getByText("Payment Recorded Successfully!")).toBeVisible();
  return sheet;
}
