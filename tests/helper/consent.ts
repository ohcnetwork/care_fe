import { expect, type Locator, Page } from "@playwright/test";
import { format } from "date-fns";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import type {
  ConsentCategory,
  ConsentDecision,
  ConsentStatus,
} from "@/types/consent/consent";

export interface ConsentEncounter {
  patientId: string;
  encounterId: string;
  /** App path of the encounter's Consents tab. */
  consentsUrl: string;
}

export interface ConsentFile {
  path: string;
  name: string;
}

/**
 * Creates a throwaway patient and encounter through the API, so the consents a
 * test creates are the only ones on the Consents tab. This keeps consent specs
 * safe under fullyParallel and independent of each other.
 */
export async function createConsentEncounter(
  patientNamePrefix = "Consent",
): Promise<ConsentEncounter> {
  const facilityId = getFacilityId();
  const patientId = await createTestPatient(patientNamePrefix);
  const encounterId = await createTestEncounter(facilityId, patientId);
  return {
    patientId,
    encounterId,
    consentsUrl: `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/consents`,
  };
}

export interface TestConsentOptions {
  status?: ConsentStatus;
  category?: ConsentCategory;
  decision?: ConsentDecision;
  /** ISO date-time of the consent. Defaults to now. */
  date?: string;
  /** Defaults to starting at `date`, with no end; the start may not be before `date`. */
  period?: { start?: string; end?: string };
  note?: string;
}

/**
 * Creates a consent (without files) through the API: by default an active,
 * permitted treatment consent dated now, with an open period from now. Use
 * it for setup that isn't the behaviour under test, e.g. filling a list
 * past its page size or a consent to edit.
 */
export async function createTestConsent(
  {
    patientId,
    encounterId,
  }: Pick<ConsentEncounter, "patientId" | "encounterId">,
  {
    status = "active",
    category = "treatment",
    decision = "permit",
    date = new Date().toISOString(),
    period = { start: date },
    note,
  }: TestConsentOptions = {},
): Promise<string> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/patient/${patientId}/consent/`,
    {
      method: "POST",
      headers: adminApiHeaders(),
      body: JSON.stringify({
        status,
        category,
        decision,
        date,
        period,
        encounter: encounterId,
        ...(note !== undefined ? { note } : {}),
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to create test consent: ${response.status} — ${await response.text()}`,
    );
  }
  return ((await response.json()) as { id: string }).id;
}

/** Navigate to a Consents tab and wait for it to be ready. */
export async function goToConsentsTab(page: Page, consentsUrl: string) {
  await page.goto(consentsUrl);
  await expect(
    page.getByRole("button", { name: /add.*consent/i }),
  ).toBeVisible();
}

/**
 * Consent cards on the Consents tab. Other cards on the page also use
 * data-slot="card", so keep only those with a "See Details" action.
 */
export function consentCards(page: Page) {
  return page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("link", { name: "See Details" }) });
}

/**
 * Choose files in the open Add Consent sheet the way a user does: Select
 * Files → Upload From Device, then the file chooser.
 */
export async function chooseConsentSheetFiles(page: Page, paths: string[]) {
  const sheet = page.getByRole("dialog", { name: "Add Consent" });
  await sheet.getByRole("button", { name: "Select Files" }).click();
  const fileChooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Upload From Device" }).click();
  await (await fileChooser).setFiles(paths);
}

/**
 * Create a consent from the Add Consent sheet, attaching the given files. The
 * sheet renders one inline "File Name" field per attached file; names are
 * required (no fallback to the original filename).
 */
export async function createConsentWithFiles(page: Page, files: ConsentFile[]) {
  await page.getByRole("button", { name: /add.*consent/i }).click();
  const sheet = page.getByRole("dialog", { name: "Add Consent" });
  await expect(sheet).toBeVisible();

  if (files.length > 0) {
    await chooseConsentSheetFiles(
      page,
      files.map((f) => f.path),
    );
    const nameFields = sheet.getByPlaceholder("File Name", { exact: true });
    await expect(nameFields).toHaveCount(files.length);
    for (const [index, file] of files.entries()) {
      await nameFields.nth(index).fill(file.name);
    }
  }

  await sheet.getByRole("button", { name: "Save" }).click();
  if (files.length > 0) {
    // Care uploads the files after it saves the consent, with one toast per
    // file. An earlier call's toast can still be on screen, so check one here;
    // specs that need the count check it on a fresh page.
    await expect(
      page
        .locator(".toaster.group")
        .getByText("File Uploaded Successfully", { exact: true })
        .first(),
    ).toBeVisible();
  }
  await expectToast(page, /consent created successfully/i);
  await expect(sheet).toBeHidden();
}

/**
 * Open a consent's detail page from its card on the Consents tab. Pass the
 * card when the tab lists more than one consent.
 */
export async function openConsentDetail(
  page: Page,
  card: Locator = consentCards(page),
) {
  await card.getByRole("link", { name: "See Details" }).click();
  await expect(
    page.getByRole("heading", { name: "Consent Details" }),
  ).toBeVisible();
}

/**
 * A value on the consent details page's Consent Details card: the paragraph
 * after its heading ("Category", "Consent Given On", "Valid Period",
 * "Decision" or "Status").
 */
export function consentDetailValue(page: Page, heading: string): Locator {
  return page
    .getByRole("heading", { name: heading, exact: true })
    .locator("xpath=following-sibling::p");
}

/** A dated value on a consent card ("Consent Given On" or "Valid Period"). */
export function consentCardValue(card: Locator, label: string): Locator {
  return card
    .getByText(label, { exact: true })
    .locator("xpath=following-sibling::p");
}

/** A date and time as a consent card shows it, e.g. "05 Mar 2026 3:30 PM". */
export function consentCardDateTime(date: Date): string {
  return format(date, "dd MMM yyyy h:mm a");
}

/**
 * A date and time as the Consent Details card shows it, e.g.
 * "March 5, 2026 , 3:30 PM" (compare with toHaveText, which collapses the
 * double space the Valid Period value has after the comma).
 */
export function consentDetailDateTime(date: Date): string {
  return `${format(date, "MMMM d, yyyy")} , ${format(date, "h:mm a")}`;
}
