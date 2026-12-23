import { expect, type Locator, type Page } from "@playwright/test";
import {
  clinicalPanel,
  encounterPath,
  formRow,
  updatesUrl,
  visibleText,
} from "tests/helper/clinicalRecordsUi";
import { valueSetColumn } from "tests/helper/ui";

/**
 * Page helpers for the Procedure form, the encounter's Procedures panel and
 * the Past Procedures tab of the clinical history. Seed and read procedures
 * with `tests/helper/procedure.ts`.
 */

/**
 * A browser window wide enough for the Procedures panel to show its table.
 * Below 48rem of panel width (the default 1280px window) the panel shows
 * each procedure as a card instead.
 */
export const WIDE_VIEWPORT = { width: 1600, height: 900 };

/** The value set the Procedure form searches. */
export const PROCEDURE_CODES = "system-procedure-code";
/** The value set of the Status Reason field. */
export const PROCEDURE_STATUS_REASONS = "system-procedure-status-reason";

export function procedureFormPath(
  facilityId: string,
  patientId: string,
  encounterId: string,
) {
  return `${encounterPath(facilityId, patientId, encounterId)}/questionnaire/procedure`;
}

/**
 * Waits for the request the Procedure form loads its rows from: this
 * encounter's procedures, 100 at a time, entered in error included.
 * Register it before the navigation.
 */
export function waitForProcedureRows(
  page: Page,
  patientId: string,
  encounterId: string,
) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === "GET" &&
      url.pathname === `/api/v1/patient/${patientId}/procedure/` &&
      url.searchParams.get("limit") === "100" &&
      url.searchParams.get("encounter") === encounterId &&
      !url.searchParams.has("exclude_status")
    );
  });
}

/**
 * Waits for the list the Procedures panel loads (this encounter's
 * procedures, entered in error left out) and returns how many it has.
 * Register it before the navigation.
 */
export async function waitForPanelList(
  page: Page,
  patientId: string,
  encounterId: string,
): Promise<number> {
  const response = await page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === "GET" &&
      url.pathname === `/api/v1/patient/${patientId}/procedure/` &&
      url.searchParams.get("encounter") === encounterId &&
      url.searchParams.get("exclude_status") === "entered_in_error"
    );
  });
  return ((await response.json()) as { count: number }).count;
}

/** The Save Changes button of the form page. */
function saveChanges(page: Page) {
  return page.getByRole("button", { name: "Save Changes", exact: true });
}

/** Asserts the Procedure form is open: its title and Save Changes. */
export async function expectProcedureForm(page: Page, encounterId: string) {
  await expect(page).toHaveURL(
    new RegExp(`/encounter/${encounterId}/questionnaire/procedure(\\?.*)?$`),
  );
  await expect(
    page.getByRole("heading", { name: "Procedure", level: 2 }),
  ).toBeVisible();
  await expect(saveChanges(page)).toBeVisible();
}

/** Opens the Procedure form by its URL and waits until its rows are loaded. */
export async function openProcedureForm(
  page: Page,
  {
    facilityId,
    patientId,
    encounterId,
  }: { facilityId: string; patientId: string; encounterId: string },
) {
  const rows = waitForProcedureRows(page, patientId, encounterId);
  await page.goto(procedureFormPath(facilityId, patientId, encounterId));
  await rows;
  await expectProcedureForm(page, encounterId);
}

/** Opens the encounter Overview. */
export async function openOverview(
  page: Page,
  {
    facilityId,
    patientId,
    encounterId,
  }: { facilityId: string; patientId: string; encounterId: string },
) {
  await page.goto(
    `${encounterPath(facilityId, patientId, encounterId)}/updates`,
  );
  await expect(
    page.getByRole("heading", { name: "Overview", level: 1 }),
  ).toBeVisible();
}

/** Opens the Procedure form from the Edit pencil of the Procedures panel. */
export async function openFormFromPanel(
  page: Page,
  patientId: string,
  encounterId: string,
) {
  const rows = waitForProcedureRows(page, patientId, encounterId);
  await procedurePanel(page)
    .getByRole("link", { name: "Edit", exact: true })
    .click();
  await rows;
  await expectProcedureForm(page, encounterId);
}

/** Asserts the form page closed and the encounter Overview is back. */
export async function expectBackOnOverview(page: Page, encounterId: string) {
  await expect(page).toHaveURL(updatesUrl(encounterId));
  await expect(
    page.getByRole("heading", { name: "Overview", level: 1 }),
  ).toBeVisible();
}

/** The form's search ("Add Procedure" / "Add another Procedure"). */
export function procedureSearch(page: Page) {
  return page
    .getByRole("combobox")
    .filter({ hasText: /^Add (another )?Procedure$/ });
}

/** Searches the form for `name` and picks it; Care adds a row. */
export async function pickProcedure(page: Page, name: string) {
  await procedureSearch(page).click();
  await page.getByPlaceholder(/^Add (another )?Procedure$/).fill(name);
  await valueSetColumn(page.locator("body"), "search")
    .getByRole("option", { name, exact: true })
    .click();
}

/**
 * A procedure's row in the form (wide layout). Rows load newest first and a
 * new row is added last. Its cells: Procedure, Date Performed, Status,
 * Outcome, Action.
 */
export function procedureFormRow(page: Page, name: string) {
  return formRow(page, name);
}

/** The Date Performed cell of a form row. */
export function dateCell(row: Locator) {
  return row.getByRole("cell").nth(1);
}

export function statusSelect(row: Locator) {
  return row.getByRole("combobox", { name: "Status", exact: true });
}

export function outcomeSelect(row: Locator) {
  return row.getByRole("combobox", { name: "Outcome", exact: true });
}

/** The detail fields Show Details opens under a form row. */
export function detailsRow(row: Locator) {
  return row.locator("xpath=following-sibling::tr[1]");
}

/** The Status Reason field of a row's details (its label has no `for`). */
export function statusReasonField(details: Locator) {
  return details
    .getByText("Status Reason", { exact: true })
    .locator("xpath=..")
    .getByRole("combobox");
}

/** Asserts the options a select offers, in order, then closes it again. */
export async function expectSelectOptions(
  page: Page,
  select: Locator,
  options: string[],
) {
  await select.click();
  const listbox = page.getByRole("listbox");
  await expect(listbox.getByRole("option")).toHaveText(options);
  await page.keyboard.press("Escape");
  await expect(listbox).toHaveCount(0);
}

/** The encounter Overview's Procedures panel. */
export function procedurePanel(page: Page) {
  return clinicalPanel(page, "Procedures");
}

/**
 * A procedure's row in the table of the Procedures panel or of Past
 * Procedures (the cells are siblings in a grid, with no row element).
 * `index` picks among rows of the same procedure, in list order.
 */
export function procedureRow(scope: Locator, name: string, index = 0) {
  const nameCell = visibleText(scope, name).nth(index);
  const cell = (offset: number) =>
    nameCell.locator(`xpath=following-sibling::div[${offset}]`);
  return {
    name: nameCell,
    status: cell(1),
    outcome: cell(2),
    date: cell(3),
    /** The info icon that opens the row menu. */
    info: cell(4).getByRole("button"),
  };
}

/**
 * Asserts a list's table header: Procedure, Status, Outcome, Date
 * Performed.
 */
export async function expectTableHeader(scope: Locator) {
  await expect(
    visibleText(scope, "Procedure").locator(
      "xpath=following-sibling::div[position() <= 3]",
    ),
  ).toHaveText(["Status", "Outcome", "Date Performed"]);
}

/**
 * The visible procedure names of a list, in order. Pass the names that can
 * be on it.
 */
export function listedNames(scope: Locator, names: string[]) {
  const escaped = names.map((name) =>
    name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  return scope
    .getByText(new RegExp(`^(${escaped.join("|")})$`))
    .filter({ visible: true });
}

/** The Past Procedures tab of the clinical history. */
export function pastProcedures(page: Page) {
  return page.getByRole("tabpanel", { name: "Past Procedures", exact: true });
}

/** Opens Past Procedures from the panel's History link. */
export async function openHistoryFromPanel(page: Page, patientId: string) {
  await procedurePanel(page)
    .getByRole("link", { name: "View History", exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/patient/${patientId}/history/procedures\\?sourceUrl=`),
  );
  await expect(
    pastProcedures(page).getByRole("heading", { name: "Past Procedures" }),
  ).toBeVisible();
}
