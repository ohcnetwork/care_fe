import { expect, type Locator, type Page } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import type {
  Coding,
  MedicationAdministrationStatus,
  MedicationRequestStatus,
} from "tests/helper/medication";

/**
 * Shared steps for the administration chart specs (administer, edit, stop,
 * drug chart). The chart shows four 6-hour slots in the browser's time zone,
 * ending with the slot that holds "now", so these specs pin the browser's
 * clock to a known time of day ({@link chartNow}) and seed times around it.
 */

/** Coded medicines of the `system-medication` value set (SNOMED clinical drugs). */
export const MEDICINES = {
  senna: { code: "407828006", display: "Senna 15 mg oral tablet" },
  zinc: { code: "416272002", display: "Zinc 50 mg oral capsule" },
  apixaban: { code: "703908001", display: "Apixaban 5 mg oral tablet" },
  doxepin: { code: "444789000", display: "Doxepin 3 mg oral tablet" },
} as const satisfies Record<string, Coding>;

/** The labels of the chart's slots (`TIME_SLOTS` in the administration utils). */
export const SLOT_LABELS = {
  night: "12:00 AM - 06:00 AM",
  morning: "06:00 AM - 12:00 PM",
  afternoon: "12:00 PM - 06:00 PM",
  evening: "06:00 PM - 12:00 AM",
} as const;

/** A dose on the chart is a button named by its time, such as "9:41 AM". */
export const DOSE_TIME = /^\d{1,2}:\d{2} [AP]M$/;

/**
 * The time the specs give the browser: 14:30 local time on the latest day on
 * which that time has passed. At 14:30 the current slot is 12 PM – 6 PM, so
 * times earlier that day (in the same or the previous slot) and the previous
 * day stay on the chart, and the server never sees a time from the future.
 */
export function chartNow(): Date {
  const now = new Date();
  const today = new Date(now);
  today.setHours(14, 30, 0, 0);
  if (today <= now) return today;
  today.setDate(today.getDate() - 1);
  return today;
}

/** `base`'s day, moved by `dayOffset` days, at `hours`:`minutes` local time. */
export function atTime(
  base: Date,
  hours: number,
  minutes: number,
  dayOffset = 0,
): Date {
  const date = new Date(base);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

/** Starts the browser's clock at `now`; it then runs at normal speed. */
export async function installChartClock(page: Page, now: Date) {
  await page.clock.install({ time: now });
}

/** The name of a dose's button on the chart, e.g. "2:05 PM". */
export function doseLabel(date: Date): string {
  return date
    .toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .replace(/\s+/g, " ");
}

/** `HH:mm` local time, as the time inputs and the drug chart show it. */
export function timeValue(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes(),
  ).padStart(2, "0")}`;
}

/**
 * The chart row of a medicine. The chart is a CSS grid with no row roles,
 * so the row is the nearest grid row (`col-span-full`) around the name.
 */
export function chartRow(page: Page, medicineName: string): Locator {
  return page
    .getByText(medicineName, { exact: true })
    .locator("xpath=ancestor::div[contains(@class, 'col-span-full')][1]");
}

/**
 * The details cell of one order in an expanded medicine row, found by the
 * order's note. Expanded orders are bare grid cells with no row element,
 * so the cell is the nearest indented (`pl-12`) cell around the note.
 */
export function entryCell(page: Page, note: string): Locator {
  return page
    .getByText(note, { exact: true })
    .locator("xpath=ancestor::div[contains(@class, 'pl-12')][1]");
}

/**
 * The status menu ("More Actions") of one order in an expanded medicine row:
 * the grid cell after the order's details cell and its four slot cells.
 */
export function entryActions(page: Page, note: string): Locator {
  return entryCell(page, note)
    .locator("xpath=following-sibling::div[5]")
    .getByRole("button", { name: "More Actions" });
}

/**
 * Asserts that a dose button sits in the column of the slot with this label
 * (the slot headers are the only place the label shows).
 */
export async function expectInSlotColumn(
  page: Page,
  dose: Locator,
  slotLabel: string,
) {
  const header = await page.getByText(slotLabel, { exact: true }).boundingBox();
  const button = await dose.boundingBox();
  expect(header, `slot "${slotLabel}" is on the chart`).not.toBeNull();
  expect(button, "the dose is on the chart").not.toBeNull();
  const centre = button!.x + button!.width / 2;
  expect(centre).toBeGreaterThanOrEqual(header!.x);
  expect(centre).toBeLessThanOrEqual(header!.x + header!.width);
}

/**
 * The Start Time and End Time inputs of the Administer / Edit Administration
 * dialog. Their labels are not tied to the inputs, so they are found by type.
 */
export function timeInputs(dialog: Locator) {
  const inputs = dialog.locator('input[type="time"]');
  return { start: inputs.first(), end: inputs.last() };
}

/** Picks a dose status in the dialog's Status select. */
export async function selectDoseStatus(
  page: Page,
  dialog: Locator,
  status: string,
) {
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: status, exact: true }).click();
  await expect(dialog.getByRole("combobox")).toHaveText(status);
}

/**
 * Saves the Administer / Edit Administration dialog with its button
 * (`buttonName`), and waits for the save, the toast and the dialog to close.
 */
export async function saveDialog(
  page: Page,
  dialog: Locator,
  buttonName: "Administer Medicine" | "Update",
) {
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes("/medication/administration/upsert/") &&
      response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: buttonName, exact: true }).click();
  expect((await saved).ok()).toBe(true);
  await expect(
    page
      .locator("li[data-sonner-toast]")
      .filter({ hasText: "Medicine Administration saved" }),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
}

/** Opens the encounter's Medications tab on the Administration sub-tab. */
export async function openAdministrationChart(
  page: Page,
  encounterUrl: string,
) {
  await page.goto(`${encounterUrl}/medicines`);
  await page.getByRole("tab", { name: "Administration", exact: true }).click();
  await expect(
    page.getByPlaceholder("Search Medication", { exact: true }),
  ).toBeVisible();
}

interface OrderRead {
  id: string;
  status: MedicationRequestStatus;
  [key: string]: unknown;
}

/** Reads an order (medication request) as the admin. */
export async function getOrderViaApi(
  patientId: string,
  orderId: string,
): Promise<OrderRead> {
  return apiRequest<OrderRead>(
    "GET",
    `/api/v1/patient/${patientId}/medication/request/${orderId}/`,
  );
}

/**
 * Changes an order's status as the admin, the way the row's status menu does
 * (another clinician acting elsewhere).
 */
export async function setOrderStatusViaApi(
  patientId: string,
  orderId: string,
  status: MedicationRequestStatus,
) {
  const order = await getOrderViaApi(patientId, orderId);
  await apiRequest(
    "POST",
    `/api/v1/patient/${patientId}/medication/request/upsert/`,
    { datapoints: [{ ...order, status }] },
  );
}

export interface AdministrationRead {
  id: string;
  request: string;
  status: MedicationAdministrationStatus;
  note?: string | null;
  occurrence_period_start: string;
  occurrence_period_end?: string | null;
  dosage?: { dose?: { value: string } };
}

/** The doses recorded in an encounter, as the admin. */
export async function listAdministrationsViaApi(
  patientId: string,
  encounterId: string,
): Promise<AdministrationRead[]> {
  return apiList<AdministrationRead>(
    `/api/v1/patient/${patientId}/medication/administration/?encounter=${encounterId}&limit=100`,
  );
}
