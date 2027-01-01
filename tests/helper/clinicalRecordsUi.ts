import { addDays, format, isSameMonth } from "date-fns";
import { pickCondition } from "tests/helper/conditionQuestion";
import { expectAndDismissToast, valueSetColumn } from "tests/helper/ui";
import { expect, type Locator, type Page } from "tests/test";

/**
 * Page helpers for the allergy, symptom and diagnosis forms, the encounter
 * panels that list them, and the patient's clinical history tabs. Seed and
 * read records with `tests/helper/clinicalRecords.ts`.
 */

export type ClinicalKind = "allergy" | "symptom" | "diagnosis";

/** The questionnaire slug of each kind's form. */
const FORM_SLUG: Record<ClinicalKind, string> = {
  allergy: "allergy_intolerance",
  symptom: "symptom",
  diagnosis: "diagnosis",
};

/** The word each form's code search uses ("Add Allergy", "Add another Allergy"). */
const SEARCH_WORD: Record<ClinicalKind, string> = {
  allergy: "Allergy",
  symptom: "Symptom",
  diagnosis: "Diagnosis",
};

/** The list API each form reads its rows from. */
const LIST_PATH: Record<ClinicalKind, string> = {
  allergy: "allergy_intolerance",
  symptom: "symptom",
  diagnosis: "diagnosis",
};

export function encounterPath(
  facilityId: string,
  patientId: string,
  encounterId: string,
) {
  return `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
}

export function formPath(
  facilityId: string,
  patientId: string,
  encounterId: string,
  kind: ClinicalKind,
) {
  return `${encounterPath(facilityId, patientId, encounterId)}/questionnaire/${FORM_SLUG[kind]}`;
}

/** The pattern of an encounter's Overview (`/updates`) URL. */
export function updatesUrl(encounterId: string) {
  return new RegExp(`/encounter/${encounterId}/updates(\\?.*)?$`);
}

/**
 * Waits for the list request a form loads its saved rows from. The allergy
 * form reads every allergy of the patient; the symptom and diagnosis forms
 * read this encounter's records. Register it before the navigation.
 */
export function waitForFormRows(
  page: Page,
  kind: ClinicalKind,
  patientId: string,
  encounterId: string,
) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    const params = url.searchParams;
    // The form asks for 100 rows; the panels and the form header filter by
    // status instead.
    return (
      response.request().method() === "GET" &&
      url.pathname === `/api/v1/patient/${patientId}/${LIST_PATH[kind]}/` &&
      params.get("limit") === "100" &&
      !params.has("verification_status") &&
      !params.has("exclude_verification_status") &&
      (kind === "allergy" || params.get("encounter") === encounterId)
    );
  });
}

/** Opens a form by its URL and waits until its saved rows are loaded. */
export async function openForm(
  page: Page,
  kind: ClinicalKind,
  {
    facilityId,
    patientId,
    encounterId,
  }: { facilityId: string; patientId: string; encounterId: string },
) {
  const rows = waitForFormRows(page, kind, patientId, encounterId);
  await page.goto(formPath(facilityId, patientId, encounterId, kind));
  await rows;
  await expect(
    page.getByRole("button", { name: "Save Changes", exact: true }),
  ).toBeVisible();
}

/** The form's code search ("Add Allergy" / "Add another Allergy"). */
export function codeSearch(page: Page, kind: ClinicalKind) {
  const label = new RegExp(`^Add (another )?${SEARCH_WORD[kind]}$`);
  return page
    .getByRole("combobox")
    .filter({ hasText: label })
    .or(
      page.locator('input[role="combobox"]').and(page.getByPlaceholder(label)),
    );
}

/** Searches the form's code picker for `name` and picks it. */
export async function pickCode(page: Page, kind: ClinicalKind, name: string) {
  if (kind !== "allergy") {
    // The symptom and diagnosis add field is the search itself.
    await pickCondition(page, kind, name);
    return;
  }
  await pickAllergySubstance(page, name);
  await chooseNewAllergyCategory(page, "Medication");
}

/**
 * Chooses the category of the allergy just added: its row opens its
 * category list on its own (no category is assumed).
 */
export async function chooseNewAllergyCategory(page: Page, category: string) {
  await page.getByRole("option", { name: category, exact: true }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

export async function pickAllergySubstance(page: Page, name: string) {
  await page.getByPlaceholder(/^Add (another )?Allergy$/).fill(name);
  await valueSetColumn(page.locator("body"), "search")
    .getByRole("option", { name, exact: true })
    .click();
}

/** A record's row in a form's table (desktop layout). */
export function formRow(page: Page, name: string) {
  return page
    .getByRole("row")
    .filter({ has: page.getByText(name, { exact: true }) });
}

/**
 * The actions menu button of a form row. It has no accessible name, so it
 * is found as the only button in the row's last (Action) cell.
 */
export function rowActions(row: Locator) {
  return row.getByRole("cell").last().getByRole("button");
}

/**
 * Opens a form row's actions menu. Waits for any menu that is still closing
 * first: a click on the trigger while the last menu animates out is lost.
 */
export async function openRowMenu(page: Page, row: Locator) {
  await expect(page.getByRole("menu")).toHaveCount(0);
  await rowActions(row).click();
  await expect(page.getByRole("menu")).toBeVisible();
}

/** Picks `item` from a form row's actions menu. */
export async function chooseRowAction(page: Page, row: Locator, item: string) {
  await openRowMenu(page, row);
  await page.getByRole("menuitem", { name: item, exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** Closes the open menu or select list with Escape and waits until it is gone. */
export async function closePopup(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

/** The select (combobox) in a row's cell at `index`. */
export function rowSelect(row: Locator, index: number) {
  return row.getByRole("cell").nth(index).getByRole("combobox");
}

/** Opens a Radix select and picks the option named exactly `option`. */
export async function chooseOption(
  page: Page,
  select: Locator,
  option: string,
) {
  await select.click();
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(select).toHaveText(option);
}

/**
 * Opens a date picker and asserts today can be picked and tomorrow cannot,
 * then closes it without picking.
 */
export async function expectFutureDaysBlocked(page: Page, trigger: Locator) {
  const today = new Date();
  const tomorrow = addDays(today, 1);
  const day = (date: Date) =>
    page.locator(
      `[role="gridcell"][data-day="${format(date, "yyyy-MM-dd")}"] button`,
    );
  await trigger.click();
  await expect(day(today).first()).toBeEnabled();
  if (!isSameMonth(today, tomorrow)) {
    await page.getByRole("button", { name: /next month/i }).click();
  }
  await expect(day(tomorrow).first()).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("grid")).toHaveCount(0);
}

/** An encounter Overview panel: "Allergies", "Symptoms" or "Diagnoses". */
export function clinicalPanel(page: Page, title: string) {
  return page.getByRole("region", { name: title, exact: true });
}

/** A record in an encounter panel's compact list. */
export function panelItem(panel: Locator, name: string) {
  return panel
    .getByRole("listitem")
    .filter({ has: panel.page().getByText(name, { exact: true }) });
}

/** A clinical history tab's content ("Allergies", "Past Symptoms", …). */
export function historyTab(page: Page, label: string) {
  return page.getByRole("tabpanel", { name: label, exact: true });
}

/**
 * Visible text in a history tab. The tab renders each record twice, as a
 * small-screen card and as a table row, and hides one of them.
 */
export function visibleText(scope: Locator, text: string) {
  return scope.getByText(text, { exact: true }).filter({ visible: true });
}

/**
 * Asserts the fill page refused the save: the "Failed to submit
 * questionnaire" toast and the error panel at the top of the form.
 *
 * Closes the toast, so that a second refused save in the same test does not
 * find this one still on screen (two toasts break the strict locator).
 */
export async function expectSubmitRefused(page: Page) {
  await expectAndDismissToast(page, "Failed to submit questionnaire");
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Failed to submit questionnaire" }),
  ).toBeVisible();
}
