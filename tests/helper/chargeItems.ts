import { apiRequest } from "tests/helper/api";
import { createAccount, type SeededAccount } from "tests/helper/billing";
import { createTestPatient } from "tests/helper/patient";
import { expect, type Locator, type Page } from "tests/test";

/**
 * Seeding and UI helpers for the charge item and payment specs. For the
 * account, invoice and payment API helpers see `tests/helper/billing.ts`.
 */

/** Formats an amount as the app shows it, e.g. `₹1,250.00`. */
export function inr(amount: number | string): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(Number(amount));
}

export interface SeededPatientAccount {
  patientId: string;
  account: SeededAccount;
}

/**
 * Creates a throwaway patient with one account (Active + Open unless
 * `status`/`billing_status` say otherwise). A patient may hold only one
 * Active + Open account, so use a fresh patient per test.
 */
export async function seedPatientAccount(
  facilityId: string,
  prefix: string,
  opts: { status?: string; billing_status?: string } = {},
): Promise<SeededPatientAccount> {
  const patientId = await createTestPatient(prefix);
  const account = await createAccount(facilityId, patientId, {
    name: `${prefix} account ${Date.now()}`,
    ...opts,
  });
  return { patientId, account };
}

/** One request of {@link applyChargeItemDefinitions}. */
export interface ApplyDefinitionRequest {
  /** The definition's full slug (`SeededDefinition.slug`). */
  definitionSlug: string;
  accountId: string;
  /** Either the patient or the encounter is required. */
  patientId?: string;
  encounterId?: string;
  quantity?: string;
}

/**
 * Creates charge items from definitions, as the Add Charge Items sheet does
 * (`apply_charge_item_defs`). Items made this way keep a link to their
 * definition, so its Can Edit Charge Item setting applies to them.
 */
export async function applyChargeItemDefinitions(
  facilityId: string,
  requests: ApplyDefinitionRequest[],
): Promise<void> {
  await apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/charge_item/apply_charge_item_defs/`,
    {
      requests: requests.map((request) => ({
        charge_item_definition: request.definitionSlug,
        account: request.accountId,
        patient: request.patientId,
        encounter: request.encounterId,
        quantity: request.quantity ?? "1",
      })),
    },
  );
}

/**
 * Tags a charge item definition, e.g. with Quick Add package tags (child tag
 * configs of a group). Replaces the definition's tags.
 */
export async function setChargeItemDefinitionTags(
  facilityId: string,
  definitionSlug: string,
  tagIds: string[],
): Promise<void> {
  await apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/charge_item_definition/${definitionSlug}/set_tags/`,
    { tags: tagIds.map((tag) => ({ tag })) },
  );
}

export type AccountTab =
  "invoices" | "charge_items" | "payments" | "bed_charge_items";

const TAB_LABELS: Record<AccountTab, string> = {
  invoices: "Invoices",
  charge_items: "Charge Items",
  payments: "Payments",
  bed_charge_items: "Bed Charge Items",
};

/**
 * Opens a tab of an account page and returns its tab panel once the
 * account has loaded.
 */
export async function gotoAccountTab(
  page: Page,
  facilityId: string,
  accountId: string,
  tab: AccountTab,
): Promise<Locator> {
  await page.goto(
    `/facility/${facilityId}/billing/account/${accountId}/${tab}`,
  );
  const panel = page.getByRole("tabpanel", { name: TAB_LABELS[tab] });
  await expect(panel).toBeVisible();
  return panel;
}

/** The main row of a charge item in an account table. */
export function chargeItemRow(scope: Page | Locator, title: string): Locator {
  return scope.getByRole("row").filter({ hasText: title });
}

/**
 * Asserts cells of `row` by their column header in `table` (e.g.
 * `{ Quantity: "2", Status: "Billable" }`). Pass `useInnerText` for tables
 * that keep folded copies of other columns in a cell, hidden by CSS, so only
 * the rendered text counts.
 */
export async function expectRowCells(
  table: Locator,
  row: Locator,
  cells: Record<string, string | RegExp>,
  { useInnerText = false }: { useInnerText?: boolean } = {},
) {
  await expect(row).toBeVisible();
  const headers = (await table.getByRole("columnheader").allTextContents()).map(
    (header) => header.trim(),
  );
  for (const [header, text] of Object.entries(cells)) {
    const index = headers.indexOf(header);
    expect(index, `column "${header}" in ${headers.join(", ")}`).not.toBe(-1);
    await expect(row.getByRole("cell").nth(index), header).toHaveText(text, {
      useInnerText,
    });
  }
}

/** Opens the More Actions (⋯) menu of a charge item row and returns it. */
export async function openChargeItemMenu(
  page: Page,
  row: Locator,
): Promise<Locator> {
  await row.getByRole("button", { name: "More Actions" }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

/**
 * Picks a charge item definition in the category picker of `sheet` by
 * searching for its title. Opens the picker first unless it is open (the
 * Add Charge Items sheet opens it by itself).
 */
export async function searchAndPickDefinition(
  page: Page,
  sheet: Locator,
  title: string,
) {
  const search = page.getByPlaceholder("Search charge item definitions");
  if (!(await search.isVisible())) {
    await sheet
      .getByRole("combobox")
      .filter({ hasText: /Select charge item definition/i })
      .click();
  }
  await search.fill(title);
  await page
    .getByRole("option")
    .filter({ has: page.getByText(title, { exact: true }) })
    .click();
  await expect(search).toBeHidden();
}
