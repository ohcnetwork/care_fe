import { expect, type Locator, type Page } from "@playwright/test";
import { format } from "date-fns";
import { apiRequest } from "tests/helper/roleUser";

/**
 * Helpers for the device pages (facility settings → Devices) and the
 * encounter Devices tab. Seed devices with `createDevice` from
 * `tests/helper/facilitySeed.ts`.
 */

export const devicesUrl = (facilityId: string) =>
  `/facility/${facilityId}/settings/devices`;

export const deviceUrl = (facilityId: string, deviceId: string) =>
  `${devicesUrl(facilityId)}/${deviceId}`;

export const encounterDevicesUrl = (
  facilityId: string,
  patientId: string,
  encounterId: string,
) =>
  `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/devices`;

/** A device as the retrieve API returns it (only the fields the specs read). */
export interface DeviceRecord {
  id: string;
  registered_name: string;
  current_location: { id: string; name: string } | null;
  current_encounter: { id: string; patient: { name: string } } | null;
  managing_organization: { id: string; name: string } | null;
}

/** Reads a device through the API, as the admin. */
export function getDeviceViaApi(facilityId: string, deviceId: string) {
  return apiRequest<DeviceRecord>(
    `/api/v1/facility/${facilityId}/device/${deviceId}/`,
  );
}

/** Deletes a device through the API, as the admin. */
export async function deleteDeviceViaApi(facilityId: string, deviceId: string) {
  await apiRequest(`/api/v1/facility/${facilityId}/device/${deviceId}/`, {
    method: "DELETE",
  });
}

/** Links a device to an encounter (or unlinks it, with `null`) as the admin. */
export async function associateDeviceToEncounterViaApi(
  facilityId: string,
  deviceId: string,
  encounterId: string | null,
) {
  await apiRequest(
    `/api/v1/facility/${facilityId}/device/${deviceId}/associate_encounter/`,
    { body: { encounter: encounterId } },
  );
}

/** Reads a patient's name through the API, as the admin. */
export async function patientName(patientId: string): Promise<string> {
  return (await apiRequest<{ name: string }>(`/api/v1/patient/${patientId}/`))
    .name;
}

/** The admin's name, as Care shows it in "Associated by …". */
export async function adminDisplayName(): Promise<string> {
  const user = await apiRequest<{
    first_name: string;
    last_name: string;
    username: string;
  }>("/api/v1/users/getcurrentuser/");
  return (
    [user.first_name, user.last_name]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(" ") || user.username
  );
}

/**
 * A row of the Device Information card ("Location", "Encounter",
 * "Managing Organization"): its value and its Associate, Change or
 * View History button.
 */
export const deviceInfoRow = (page: Page, label: string) =>
  page
    .getByRole("heading", { name: label, exact: true, level: 3 })
    .locator("..");

/** A value of the Technical Details card, by its label. */
export const technicalDetail = (page: Page, label: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: "Technical Details" }) })
    .locator("dt", { hasText: new RegExp(`^${label}$`) })
    .locator("xpath=following-sibling::dd[1]");

/**
 * Opens a date picker and picks `date` with the calendar's month and year
 * dropdowns.
 */
export async function pickCalendarDate(
  page: Page,
  trigger: Locator,
  date: Date,
) {
  await trigger.click();
  const year = page.getByRole("combobox", { name: "Choose the Year" });
  await year.selectOption(String(date.getFullYear()));
  await page
    .getByRole("combobox", { name: "Choose the Month" })
    .selectOption(String(date.getMonth()));
  // The day button's name holds the full date, e.g. "Monday, January 15th,
  // 2024", with "Today, " before it or ", selected" after it.
  await page
    .getByRole("button", {
      name: new RegExp(`^(Today, )?${format(date, "PPPP")}(, selected)?$`),
    })
    .click();
  await expect(year).toBeHidden();
}
