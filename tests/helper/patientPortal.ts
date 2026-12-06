import { faker } from "@faker-js/faker";
import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { differenceInCalendarMonths, format, parseISO } from "date-fns";
import { setTimeout as delay } from "node:timers/promises";

import type { PublicAppointment } from "@/types/scheduling/schedule";

import { FACILITY_TIME_ZONE, facilityDay } from "tests/helper/appointments";
import { createFacility, type SeededFacility } from "tests/helper/facilitySeed";
import { leafGovtOrganizationId } from "tests/helper/patientSeed";
import { apiBaseUrl } from "tests/helper/questionnaireV2";
import { ApiError, apiRequest } from "tests/helper/roleUser";
import {
  PATIENT_TEST_OTP,
  randomPatientPhone,
  signInAsPatientApi,
} from "tests/helper/scheduling";

/**
 * The patient portal: public facilities to book at, patients registered with
 * a sign-in phone number, patient sign-in with a chosen age, the portal's own
 * appointment API (as the patient), and locators for the portal pages.
 *
 * The practitioner of every portal schedule here is the admin user ("Admin
 * User"): a facility made by `createPortalFacility` has the admin as its only
 * member, so its schedules, slots and practitioner list belong to the test
 * that made it.
 */

/** The admin's name, as the portal shows the practitioner. */
export const PORTAL_PRACTITIONER = "Admin User";

async function json<T>(response: APIResponse): Promise<T> {
  expect(
    response.ok(),
    `${response.url()}: ${response.status()} ${await response.text()}`,
  ).toBe(true);
  return (await response.json()) as T;
}

/** A new public facility (listed in the portal) with the admin as its member. */
export function createPortalFacility(
  request: APIRequestContext,
  options: { name?: string; geoOrganizationId?: string } = {},
): Promise<SeededFacility> {
  return createFacility(request, {
    name: options.name ?? `Portal Facility ${faker.string.alphanumeric(8)}`,
    geoOrganizationId: options.geoOrganizationId,
    isPublic: true,
  });
}

export interface GovtOrganization {
  id: string;
  name: string;
}

/** Creates a government organization (an area) below `parentId`. */
export function createGovtOrganization(
  parentId: string,
  name = `E2E Area ${faker.string.alphanumeric(8)}`,
): Promise<GovtOrganization> {
  return apiRequest<GovtOrganization>("/api/v1/organization/", {
    body: { name, org_type: "govt", parent: parentId, active: true },
  });
}

/** The government organization with this name and level (Kerala is level 0). */
export async function findGovtOrganization(
  name: string,
  level: number,
): Promise<GovtOrganization> {
  const { results } = await apiRequest<{
    results: (GovtOrganization & { level_cache: number })[];
  }>(
    `/api/v1/organization/?org_type=govt&level_cache=${level}&name=${encodeURIComponent(name)}&limit=100`,
  );
  const found = results.find((organization) => organization.name === name);
  expect(found, `Government organization ${name}`).toBeDefined();
  return found!;
}

export interface PortalPatient {
  id: string;
  name: string;
  phoneNumber: string;
  gender: "male" | "female" | "transgender" | "non_binary";
  dateOfBirth: string;
}

/**
 * Registers a patient through the staff API with a sign-in phone number, so
 * the portal lists it for that number. The area defaults to Ernakulam.
 */
export async function createPortalPatient({
  phoneNumber,
  name = `Portal Patient ${faker.string.alpha(8)}`,
  gender = "female",
  dateOfBirth = "1990-01-15",
  geoOrganizationId,
}: {
  phoneNumber: string;
  name?: string;
  gender?: PortalPatient["gender"];
  dateOfBirth?: string;
  geoOrganizationId?: string;
}): Promise<PortalPatient> {
  const body = {
    name,
    gender,
    phone_number: phoneNumber,
    emergency_phone_number: phoneNumber,
    date_of_birth: dateOfBirth,
    address: faker.location.streetAddress({ useFullAddress: true }),
    pincode: Number(`6${faker.string.numeric(5)}`),
    geo_organization: geoOrganizationId ?? (await leafGovtOrganizationId()),
    identifiers: [],
  };
  for (let attempt = 0; ; attempt++) {
    try {
      const { id } = await apiRequest<{ id: string }>("/api/v1/patient/", {
        body,
      });
      return { id, name, phoneNumber, gender, dateOfBirth };
    } catch (error) {
      // The backend creates one patient at a time and rejects the others
      // with "try again" (rolled back), so retry only that rejection.
      if (
        attempt >= 4 ||
        !(error instanceof ApiError) ||
        !error.body.includes("Patient creation failed, try again")
      ) {
        throw error;
      }
      await delay(250 * (attempt + 1));
    }
  }
}

/** A patient token for the phone number, from the test OTP. */
export async function patientToken(
  request: APIRequestContext,
  phoneNumber: string,
): Promise<string> {
  const api = apiBaseUrl();
  await json(
    await request.post(`${api}/api/v1/otp/send/`, {
      data: { phone_number: phoneNumber },
    }),
  );
  const { access } = await json<{ access: string }>(
    await request.post(`${api}/api/v1/otp/login/`, {
      data: { phone_number: phoneNumber, otp: PATIENT_TEST_OTP },
    }),
  );
  return access;
}

/** A 5-digit code other than the test OTP. */
export function wrongOtp(): string {
  let code = PATIENT_TEST_OTP;
  while (code === PATIENT_TEST_OTP) code = faker.string.numeric(5);
  return code;
}

/**
 * Records `count` wrong codes for the phone number through the API, asking
 * for a new code whenever the current one stops working (after 3 wrong
 * tries).
 */
export async function failOtpAttempts(
  request: APIRequestContext,
  phoneNumber: string,
  count: number,
) {
  const api = apiBaseUrl();
  for (let failed = 0; failed < count; failed++) {
    if (failed % 3 === 0) {
      await json(
        await request.post(`${api}/api/v1/otp/send/`, {
          data: { phone_number: phoneNumber },
        }),
      );
    }
    const response = await request.post(`${api}/api/v1/otp/login/`, {
      data: { phone_number: phoneNumber, otp: wrongOtp() },
    });
    expect(response.status(), await response.text()).toBe(400);
  }
}

/**
 * Signs the page in as a patient (see `signInAsPatientApi`), with a sign-in
 * made `minutesAgo` minutes before each page load. The landing page, the
 * facility pages and Book Appointment treat a sign-in older than 14 minutes
 * as signed out.
 */
export async function signInAsPatient(
  page: Page,
  request: APIRequestContext,
  phoneNumber = randomPatientPhone(),
  { minutesAgo = 0 }: { minutesAgo?: number } = {},
): Promise<{ phoneNumber: string; token: string }> {
  const signedIn = await signInAsPatientApi(page, request, phoneNumber);
  if (minutesAgo) {
    // Init scripts run in the order they were added: this one rewrites the
    // sign-in time that `signInAsPatientApi` stored.
    await page.addInitScript((minutes) => {
      const stored = JSON.parse(
        localStorage.getItem("care_patient_token") ?? "{}",
      );
      localStorage.setItem(
        "care_patient_token",
        JSON.stringify({
          ...stored,
          createdAt: new Date(Date.now() - minutes * 60_000).toISOString(),
        }),
      );
    }, minutesAgo);
  }
  return signedIn;
}

/** A browser context signed in as the admin, in the facility's time zone. */
export function staffContext(
  browser: Browser,
  baseURL: string | undefined,
): Promise<BrowserContext> {
  return browser.newContext({
    baseURL,
    timezoneId: FACILITY_TIME_ZONE,
    storageState: "tests/.auth/user.json",
  });
}

// ---------------------------------------------------------------------------
// The portal's appointment API, as the patient
// ---------------------------------------------------------------------------

const patientHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
});

/** Every appointment of the patients registered with the token's phone. */
export async function portalAppointments(
  request: APIRequestContext,
  token: string,
): Promise<PublicAppointment[]> {
  const { results } = await json<{ results: PublicAppointment[] }>(
    await request.get(`${apiBaseUrl()}/api/v1/otp/slots/get_appointments/`, {
      headers: patientHeaders(token),
    }),
  );
  return results;
}

/** Books a public slot for a patient of the token's phone, as the patient. */
export async function bookAsPatient(
  request: APIRequestContext,
  token: string,
  slotId: string,
  patientId: string,
  note = "",
): Promise<PublicAppointment> {
  return json<PublicAppointment>(
    await request.post(
      `${apiBaseUrl()}/api/v1/otp/slots/${slotId}/create_appointment/`,
      {
        headers: patientHeaders(token),
        data: { patient: patientId, note },
      },
    ),
  );
}

/** Cancels an appointment of a patient of the token's phone, as the patient. */
export async function cancelAsPatient(
  request: APIRequestContext,
  token: string,
  appointment: { id: string; patient: { id: string } },
): Promise<PublicAppointment> {
  return json<PublicAppointment>(
    await request.post(`${apiBaseUrl()}/api/v1/otp/slots/cancel_appointment/`, {
      headers: patientHeaders(token),
      data: { appointment: appointment.id, patient: appointment.patient.id },
    }),
  );
}

// ---------------------------------------------------------------------------
// Portal pages
// ---------------------------------------------------------------------------

/** The phone number field of the patient sign-in. */
export const phoneField = (page: Page) =>
  page.getByRole("textbox", { name: "Phone Number" });

/** The code field of the patient sign-in. */
export const otpField = (page: Page) =>
  page.getByRole("textbox", { name: `${PATIENT_TEST_OTP.length}-digit code` });

/** The practitioner card of a facility page, by the practitioner's name. */
export const practitionerCard = (page: Page, name = PORTAL_PRACTITIONER) =>
  page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name, exact: true }),
  });

/**
 * Picks a day on the calendar of the online booking page. The calendar opens
 * on the current month (in the facility's time zone).
 */
export async function pickBookingDay(page: Page, day: string) {
  const target = parseISO(day);
  const today = parseISO(facilityDay(0));
  await expect(
    page.getByText(format(today, "MMMM yyyy"), { exact: true }),
  ).toBeVisible();
  for (let step = 0; step < differenceInCalendarMonths(target, today); step++) {
    await page.getByRole("button", { name: "Next Month" }).click();
  }
  await expect(
    page.getByText(format(target, "MMMM yyyy"), { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: String(target.getDate()), exact: true })
    .click();
}

/** The slot button of the online booking page that starts at `time` (`HH:mm`). */
export const portalSlot = (page: Page, time: string) =>
  page.getByRole("button", { name: new RegExp(`^${time} `) });

/**
 * The appointment cards of a tab of the Appointments page. While the tabs
 * switch, the panel being left stays in the page (inert): name the tab.
 */
export const appointmentCards = (
  page: Page,
  tab: "Scheduled" | "History" = "Scheduled",
): Locator =>
  page
    .getByRole("tabpanel", { name: tab })
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("button", { name: "View Details" }) });

/** The **Appointment Details** dialog of the Appointments page. */
export const appointmentDialog = (page: Page) =>
  page.getByRole("dialog").filter({ hasText: "Appointment Details" });

/** A day as the Appointments page cards show it ("08 December 2026"). */
export const cardDate = (day: string) => format(parseISO(day), "dd MMMM yyyy");

/** A day as the booking success page shows it ("8th December"). */
export const successDate = (day: string) => format(parseISO(day), "do MMMM");

/**
 * A slot start as the details dialog and the cancel warning show it
 * ("08 Dec, 2026, 09:00 AM").
 */
export function dialogSlotTime(day: string, time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  const date = parseISO(day);
  date.setHours(hours, minutes);
  return format(date, "dd MMM, yyyy, hh:mm a");
}
