import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import {
  type ChargeItemRead,
  createAccount,
  createChargeItemDefinition,
  createInvoice,
  getInvoice,
  listChargeItems,
  type SeededAccount,
} from "tests/helper/billing";
import { createTestPatient } from "tests/helper/patient";

/**
 * Seeding and page helpers for the invoice specs
 * (`tests/facility/billing/invoice*.spec.ts`).
 */

export interface BillingPatient {
  patientId: string;
  patientName: string;
  account: SeededAccount;
}

/**
 * Creates a new patient with one Active, Open account, so the invoices and
 * charge items of a test are the only ones on it.
 */
export async function createBillingPatient(
  facilityId: string,
  prefix = "Invoice",
): Promise<BillingPatient> {
  const patientId = await createTestPatient(prefix);
  const patient = await apiRequest<{ name: string }>(
    "GET",
    `/api/v1/patient/${patientId}/`,
  );
  const account = await createAccount(facilityId, patientId, {
    name: `${prefix} Account ${faker.string.alphanumeric(8)}`,
  });
  return { patientId, patientName: patient.name, account };
}

/**
 * Adds Billable charge items to the account, one for each price, the way
 * Add Charge Items does: each from a new Active charge item definition with
 * that base price. The definitions allow edits, so Edit Items can change the
 * items. Returns the items in the order given.
 *
 * Use this rather than `createChargeItem` when a test opens Edit Items: an
 * item without a definition makes the Edit Invoice Items form crash.
 */
export async function addDefinitionChargeItems(
  facilityId: string,
  { patientId, account }: Pick<BillingPatient, "patientId" | "account">,
  items: { title: string; amount: string; quantity?: string }[],
): Promise<ChargeItemRead[]> {
  const definitions = [];
  for (const item of items) {
    definitions.push(
      await createChargeItemDefinition(facilityId, {
        title: item.title,
        amount: item.amount,
      }),
    );
  }
  await apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/charge_item/apply_charge_item_defs/`,
    {
      requests: definitions.map((definition, index) => ({
        charge_item_definition: definition.slug,
        quantity: items[index].quantity ?? "1",
        patient: patientId,
        account: account.id,
      })),
    },
  );
  const created = await listChargeItems(facilityId, account.id);
  return items.map(({ title }) => {
    const item = created.find((candidate) => candidate.title === title);
    expect(item, `charge item "${title}"`).toBeDefined();
    return item!;
  });
}

/** A unique charge item title. */
export function chargeItemTitle(prefix = "Invoice item"): string {
  return `${prefix} ${faker.string.alphanumeric(8)}`;
}

export interface SeededInvoice {
  id: string;
  /** The number the app shows, e.g. "#INV-12-26". */
  number: string;
}

/** Creates a draft invoice with these charge items, as Create Invoice does. */
export async function createDraftInvoice(
  facilityId: string,
  accountId: string,
  chargeItemIds: string[],
): Promise<SeededInvoice> {
  const { id } = await createInvoice(facilityId, { accountId, chargeItemIds });
  const { number } = await getInvoice(facilityId, id);
  return { id, number };
}

/** The invoice page's more-options (⋮) menu trigger, which has no label. */
export function invoiceActionsTrigger(page: Page): Locator {
  return page.locator("button:has(svg.care-l-ellipsis-v)");
}

/**
 * Selects a Create Invoice button and waits until the invoice is created.
 * The backend numbers invoices under a facility-wide row lock taken with
 * `nowait`, so a create that meets another worker's create fails at once
 * with 423 ("The resource you are trying to access is locked") and changes
 * nothing. Like a user, this then tries again.
 */
export async function submitCreateInvoice(
  page: Page,
  facilityId: string,
  button: Locator,
): Promise<void> {
  const path = `/api/v1/facility/${facilityId}/invoice/`;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          candidate.request().method() === "POST" &&
          new URL(candidate.url()).pathname === path,
      ),
      button.click(),
    ]);
    const status = response.status();
    if (status !== 423) {
      expect(status, "create invoice response").toBe(200);
      return;
    }
    await expect(button).toBeEnabled();
    await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
  }
  throw new Error("Create Invoice was refused with 423 five times");
}

/**
 * Closes the invoice's ⋮ menu if it is open: it stays open after Lock
 * Invoice or Unlock Invoice.
 */
export async function closeInvoiceActions(page: Page): Promise<void> {
  const menu = page.getByRole("menu");
  if (await menu.isVisible()) await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
}

/** Opens the invoice page's more-options (⋮) menu. */
export async function openInvoiceActions(page: Page): Promise<Locator> {
  await closeInvoiceActions(page);
  await invoiceActionsTrigger(page).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

/**
 * Opens an invoice page and waits for it: the "Invoice: <number>" heading
 * line with its status badge. Returns that line.
 */
export async function openInvoice(
  page: Page,
  facilityId: string,
  invoiceId: string,
  number: string,
): Promise<Locator> {
  await page.goto(`/facility/${facilityId}/billing/invoices/${invoiceId}`);
  const heading = invoiceHeading(page, number);
  await expect(heading).toBeVisible();
  return heading;
}

/** The "Invoice: <number>" line, with the status and Locked badges. */
export function invoiceHeading(page: Page, number: string): Locator {
  return page
    .locator("div")
    .filter({ has: page.getByText(`Invoice: ${number}`, { exact: true }) })
    .last();
}

/** The Invoice Summary bar: status, Total Amount, payments and Balance Due. */
export function invoiceSummary(page: Page): Locator {
  return page
    .locator("div")
    .filter({ has: page.getByText("Invoice Summary", { exact: true }) })
    .filter({ hasText: "Balance Due" })
    .last();
}

/** The lines table of the invoice (inside the Tax Invoice card). */
export function invoiceLines(page: Page): Locator {
  return page
    .getByRole("table")
    .filter({ has: page.getByRole("columnheader", { name: "Item" }) })
    .first();
}

/**
 * Opens the account's Charge Items tab and waits for the item `title`.
 * Returns that item's row; its Status cell shows the status badge and, for
 * an item on an invoice, the invoice number as a link.
 */
export async function openAccountChargeItem(
  page: Page,
  facilityId: string,
  accountId: string,
  title: string,
): Promise<Locator> {
  await page.goto(
    `/facility/${facilityId}/billing/account/${accountId}/charge_items`,
  );
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toHaveCount(1);
  return row;
}

/** The row of an invoice in an invoice list (Invoice Management or the account tab). */
export function invoiceListRow(page: Page, number: string): Locator {
  return page.getByRole("row").filter({
    has: page.getByRole("cell", { name: number, exact: true }),
  });
}
