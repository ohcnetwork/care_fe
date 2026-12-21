import {
  type Browser,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  createTestEncounter,
  type EncounterStatus,
} from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

import type {
  EncounterClass,
  EncounterRead,
} from "@/types/emr/encounter/encounter";

/**
 * Shared setup and locators for the encounter lifecycle specs (start, update,
 * discharge, complete, restart). Each test gets a patient of its own: the
 * backend caps the open encounters of a patient at a facility.
 */

export interface LifecycleEncounter {
  facilityId: string;
  patientId: string;
  encounterId: string;
  /** App path of the encounter, without the tab. */
  path: string;
}

/** Creates a patient and one encounter for it through the API, as the admin. */
export async function createLifecycleEncounter({
  status = "in_progress",
  encounterClass = "amb",
  start = new Date(),
  end,
  organizations = [],
  facilityId = getFacilityId(),
  patientId,
}: {
  status?: EncounterStatus;
  encounterClass?: EncounterClass;
  start?: Date;
  end?: Date;
  organizations?: string[];
  facilityId?: string;
  /** Adds the encounter to this patient instead of a new one. */
  patientId?: string;
} = {}): Promise<LifecycleEncounter> {
  const patient = patientId ?? (await createTestPatient("Encounter Lifecycle"));
  const encounterId = await createTestEncounter(facilityId, patient, {
    status,
    encounterClass,
    period: {
      start: start.toISOString(),
      ...(end ? { end: end.toISOString() } : {}),
    },
    organizations,
  });
  return {
    facilityId,
    patientId: patient,
    encounterId,
    path: `/facility/${facilityId}/patient/${patient}/encounter/${encounterId}`,
  };
}

/** Reads an encounter through the API, as the admin. */
export function getEncounter(encounterId: string) {
  return apiRequest<EncounterRead>(`/api/v1/encounter/${encounterId}/`);
}

/** The encounter details bar. */
export const encounterRegion = (page: Page) =>
  page.getByRole("region", { name: "Encounter", exact: true });

/** The status badge of the encounter details bar ("Status History: …"). */
export const statusBadge = (page: Page) =>
  encounterRegion(page).getByRole("button", { name: /^Status History:/ });

/** Edit on the encounter details bar. */
export const editEncounterLink = (page: Page) =>
  encounterRegion(page).getByRole("link", {
    name: "Edit encounter",
    exact: true,
  });

/** The period button of the details bar ("Encounter dates: 05 Dec – Ongoing"). */
export const encounterDates = (page: Page) =>
  encounterRegion(page).getByRole("button", { name: /^Encounter dates:/ });

/** A tab of the Overview side panel. */
export const sidePanelTab = (page: Page, name: "Details" | "Actions") =>
  page.getByRole("tab", { name, exact: true });

/** Opens the encounter on a tab and waits for its details bar. */
export async function openEncounter(
  page: Page,
  encounter: LifecycleEncounter,
  tab = "updates",
) {
  await page.goto(`${encounter.path}/${tab}`);
  await expect(statusBadge(page)).toBeVisible();
}

/** Opens Encounter Actions (the command dialog) and returns it. */
export async function openEncounterActions(page: Page): Promise<Locator> {
  await page
    .getByRole("button", { name: "Encounter Actions", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("option").first()).toBeVisible();
  return dialog;
}

/**
 * An item of the Encounter Actions or Actions group of Encounter Actions (not
 * its Recently Used copy). Its name can end with a shortcut.
 */
export const encounterAction = (dialog: Locator, label: string) =>
  dialog
    .getByRole("group", { name: /^(Encounter Actions|Actions)$/ })
    .getByRole("option", { name: new RegExp(`^${label}`) });

/** Opens the encounter form from Edit on the details bar. */
export async function openEncounterForm(page: Page) {
  await editEncounterLink(page).click();
  await expect(saveChangesButton(page)).toBeVisible();
}

export const saveChangesButton = (page: Page) =>
  page.getByRole("button", { name: "Save Changes", exact: true });

/** Opens a page as the fixture staff user (Staff in the facility root). */
export async function newStaffPage(browser: Browser) {
  const context = await browser.newContext({
    storageState: "tests/.auth/staff.json",
  });
  return { context, page: await context.newPage() };
}
