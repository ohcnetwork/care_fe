import { expect, type Locator, type Page } from "@playwright/test";
import { addDays, format, parseISO } from "date-fns";

/**
 * UI helpers for the immunization panel (the encounter Immunizations tab and
 * the clinical history tab) and the immunization policy editor. Codes are
 * picked from the real terminology server; the displays below are the
 * canonical ones it returns, so a search for the full display lists the code
 * under that same display.
 */

/** Displays of real codes in the "Medication" value set. */
export const VACCINE_DISPLAY = {
  hepatitisB: "Hepatitis B virus antigen only vaccine product",
  measles: "Measles morbillivirus antigen only vaccine product",
} as const;

/** A second vaccine coding the medication value set accepts. */
export const MEASLES_VACCINE = {
  system: "http://snomed.info/sct",
  code: "871765008",
  display: VACCINE_DISPLAY.measles,
} as const;

/** A coding of the "Route" value set. */
export const ROUTE_INTRAMUSCULAR = {
  system: "http://snomed.info/sct",
  code: "78421000",
  display: "Intramuscular route",
} as const;

/** A coding of the "Body Site" value set. */
export const SITE_DELTOID = {
  system: "http://snomed.info/sct",
  code: "35259002",
  display: "Structure of deltoid muscle",
} as const;

/** Display of another "Body Site" code, for corrections. */
export const SITE_LEFT_DELTOID_DISPLAY = "Structure of left deltoid muscle";

/** The encounter's Immunizations tab. */
export function immunizationsTabUrl(
  facilityId: string,
  patientId: string,
  encounterId: string,
) {
  return `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/immunizations`;
}

/** The read-only Immunizations tab of the patient's clinical history. */
export function immunizationHistoryUrl(facilityId: string, patientId: string) {
  return `/facility/${facilityId}/patient/${patientId}/history/immunizations`;
}

/** The Schedule list (recommendations). */
export function scheduleList(page: Page) {
  return page.getByRole("list", { name: "Schedule", exact: true });
}

/** The Administered list (immunization records). */
export function administeredList(page: Page) {
  return page.getByRole("list", { name: "Administered", exact: true });
}

/** The schedule row whose text contains `text` (a dose label, a series…). */
export function scheduleRow(page: Page, text: string | RegExp) {
  return scheduleList(page).getByRole("listitem").filter({ hasText: text });
}

/** The status badge of a schedule or record row (its first badge). */
export function rowBadge(row: Locator) {
  return row.locator('[data-slot="badge"]').first();
}

/**
 * Opens a value-set picker and selects the code whose display is exactly
 * `display`, searching for that full display.
 */
export async function pickCode(page: Page, trigger: Locator, display: string) {
  await trigger.click();
  const search = page.locator('[data-slot="command-input"]').last();
  await search.fill(display);
  await page
    .getByRole("option", { name: display, exact: true })
    .first()
    .click();
  await expect(search).toBeHidden();
}

/** A calendar date `days` from today, as the API takes it (yyyy-MM-dd). */
export function dateFromToday(days: number) {
  return format(addDays(new Date(), days), "yyyy-MM-dd");
}

/** How the panel and the apply dialog show a calendar date (DD MMM YYYY). */
export function displayDate(isoDate: string) {
  return format(parseISO(isoDate), "dd MMM yyyy");
}
