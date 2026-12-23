import { expect, type Locator, type Page } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import { userDisplayName } from "tests/helper/files";
import type { Coding } from "tests/helper/medication";

import { MEDICINES } from "./administrationHelpers";

/**
 * Shared steps for the prescription specs: the encounter's Medications tab,
 * its prescription cards and the users who prescribe.
 */

/** Coded medicines of the `system-medication` value set. */
export const RX_MEDICINES = {
  ...MEDICINES,
  aspirin: { code: "319775004", display: "Aspirin 75 mg oral tablet" },
  ibuprofen: { code: "329652003", display: "Ibuprofen 200 mg oral tablet" },
} as const satisfies Record<string, Coding>;

export interface FixtureUser {
  id: string;
  /** The name the app shows for the user (prefix, first and last name). */
  name: string;
}

/** A fixture user, e.g. `care-doctor` or `admin`, as the admin reads it. */
export async function fixtureUser(username: string): Promise<FixtureUser> {
  const user = await apiRequest<
    { id: string } & Parameters<typeof userDisplayName>[0]
  >("GET", `/api/v1/users/${username}/`);
  return { id: user.id, name: userDisplayName(user) };
}

/** Opens the encounter's Medications tab, which starts on Prescriptions. */
export async function openMedications(page: Page, encounterUrl: string) {
  await page.goto(`${encounterUrl}/medicines`);
  await expect(prescriptionsPanel(page)).toBeVisible();
}

/** The Prescriptions sub-tab of the Medications tab. */
export function prescriptionsPanel(page: Page): Locator {
  return page.getByRole("tabpanel", { name: "Prescriptions" });
}

/**
 * The text of each prescription card on screen, top to bottom, as it reads
 * on screen (with the CSS capitalisation of some values), whitespace
 * collapsed. The cards are cells of one grid with no element per card, and
 * every card starts with "Prescribed by", so the panel's text is split there
 * (the buttons above the first card are left out).
 */
export async function prescriptionCardTexts(page: Page): Promise<string[]> {
  const text = await prescriptionsPanel(page).innerText();
  return text
    .replace(/\s+/g, " ")
    .split(/(?=Prescribed by )/)
    .filter((card) => card.startsWith("Prescribed by "))
    .map((card) => card.trim());
}

/**
 * Asserts that a card's text (see {@link prescriptionCardTexts}) contains
 * each of `texts`, ignoring case: the cards capitalise the dose and schedule
 * and the tags with CSS.
 */
export function expectCardToContain(card: string, ...texts: string[]) {
  for (const text of texts) {
    expect(card.toLowerCase(), `card contains "${text}"`).toContain(
      text.toLowerCase(),
    );
  }
}

/** The opposite of {@link expectCardToContain}. */
export function expectCardNotToContain(card: string, ...texts: string[]) {
  for (const text of texts) {
    expect(card.toLowerCase(), `card leaves out "${text}"`).not.toContain(
      text.toLowerCase(),
    );
  }
}

/** Waits until the cards have loaded (no skeletons) and returns their text. */
export async function loadedPrescriptionCards(
  page: Page,
  count: number,
): Promise<string[]> {
  await expect
    .poll(async () => (await prescriptionCardTexts(page)).length)
    .toBe(count);
  // Each card loads its medicines on its own; wait for every table header.
  await expect(
    prescriptionsPanel(page).getByText("Medicine", { exact: true }),
  ).toHaveCount(count);
  return prescriptionCardTexts(page);
}

/** "05/12/2026": the date as a prescription card shows it. */
export function cardDate(date: Date): string {
  return [
    String(date.getDate()).padStart(2, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    date.getFullYear(),
  ].join("/");
}

export interface StoredOrder {
  id: string;
  status: string;
  note?: string | null;
  medication?: Coding | null;
  requester?: { id: string } | null;
  prescription?: { id: string } | null;
  dosage_instruction: {
    as_needed_boolean: boolean;
    as_needed_for?: Coding | null;
    timing?: { repeat?: Record<string, unknown> } | null;
    dose_and_rate?: {
      dose_quantity?: { value: string } | null;
      dose_range?: {
        low: { value: string };
        high: { value: string };
      } | null;
    } | null;
  }[];
}

/** Every order (medication request) of the encounter, as the admin. */
export function listEncounterOrders(
  patientId: string,
  encounterId: string,
): Promise<StoredOrder[]> {
  return apiList<StoredOrder>(
    `/api/v1/patient/${patientId}/medication/request/?encounter=${encounterId}&limit=100`,
  );
}

export interface StoredPrescription {
  id: string;
  note?: string | null;
  prescribed_by?: { id: string } | null;
  medications: StoredOrder[];
}

/** Every prescription of the encounter with its orders, as the admin. */
export async function listEncounterPrescriptions(
  patientId: string,
  encounterId: string,
): Promise<StoredPrescription[]> {
  const list = await apiList<{ id: string }>(
    `/api/v1/patient/${patientId}/medication/prescription/?encounter=${encounterId}&limit=100`,
  );
  return Promise.all(
    list.map(({ id }) =>
      apiRequest<StoredPrescription>(
        "GET",
        `/api/v1/patient/${patientId}/medication/prescription/${id}/`,
      ),
    ),
  );
}

/**
 * Adds a coded medicine to the Medication Request form from the "Add
 * Medication" picker (the Medication tab of the picker).
 */
export async function addMedicineToForm(page: Page, medicine: Coding) {
  await page
    .getByRole("combobox")
    .filter({ hasText: /Add (another )?Medication/i })
    .click();
  // The picker keeps the tab it showed last, so only switch when needed. A
  // picker opened low in the window can reach above it, where its tabs are
  // out of view and can't be clicked; the search box still takes typing.
  const medicationTab = page.getByRole("tab", { name: "Medication" });
  if ((await medicationTab.getAttribute("aria-selected")) !== "true") {
    await medicationTab.click();
  }
  await page.getByPlaceholder(/Search Medications/i).fill(medicine.display);
  await page
    .getByRole("option", { name: medicine.display, exact: true })
    .click();
}

/**
 * Fills the dose (in tablets) and the frequency of the last medicine added
 * to the form, e.g. `"2"` and `{ input: "1-0-1", display: "1-0-1 (Twice a
 * day)" }`. Earlier rows keep their values.
 */
export async function fillDoseAndFrequency(
  page: Page,
  tablets: string,
  frequency: { input: string; display: string },
) {
  await page
    .getByRole("combobox", { name: "Enter a number..." })
    .and(page.locator(":not([disabled])"))
    .last()
    .fill(tablets);
  await page
    .getByRole("option", { name: `${tablets} tablets`, exact: true })
    .click();
  await page.getByRole("combobox").filter({ hasText: "eg. 1-0-1" }).click();
  await page.getByPlaceholder("Type eg. 1-0-1").fill(frequency.input);
  await page
    .getByRole("option", { name: frequency.display, exact: true })
    .click();
}
