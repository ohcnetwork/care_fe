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
import {
  addDays,
  differenceInCalendarMonths,
  format,
  parseISO,
} from "date-fns";
import { setTimeout as delay } from "node:timers/promises";

import type { PublicAppointment } from "@/types/scheduling/schedule";

import { FACILITY_TIME_ZONE, facilityDay } from "tests/helper/appointments";
import { retryOnCreateLock } from "tests/helper/createLock";
import { createFacility, type SeededFacility } from "tests/helper/facilitySeed";
import { leafGovtOrganizationId } from "tests/helper/patientSeed";
import { apiBaseUrl } from "tests/helper/questionnaireV2";
import { apiRequest } from "tests/helper/roleUser";
import {
  PATIENT_TEST_OTP,
  randomPatientPhone,
  signInAsPatientApi,
} from "tests/helper/scheduling";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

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
  // The backend creates one patient at a time.
  const { id } = await retryOnCreateLock(() =>
    apiRequest<{ id: string }>("/api/v1/patient/", { body }),
  );
  return { id, name, phoneNumber, gender, dateOfBirth };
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
export async function signInAsPortalPatient(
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

/** Development backends accept this OTP (see `send_otp` in care). */
const DEV_OTP = "45612";

export const signedOut = { cookies: [], origins: [] };

export function randomPhoneNumber() {
  return `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`;
}

export interface PatientSession {
  phoneNumber: string;
  token: string;
}

/** Signs a new phone number in through the OTP API. */
export async function createPatientSession(
  request: APIRequestContext,
  phoneNumber = randomPhoneNumber(),
): Promise<PatientSession> {
  const api = getApiUrl();
  const sent = await request.post(`${api}/api/v1/otp/send/`, {
    data: { phone_number: phoneNumber },
  });
  expect(sent.ok(), await sent.text()).toBe(true);
  const login = await request.post(`${api}/api/v1/otp/login/`, {
    data: { phone_number: phoneNumber, otp: DEV_OTP },
  });
  expect(login.ok(), await login.text()).toBe(true);
  const { access } = (await login.json()) as { access: string };
  return { phoneNumber, token: access };
}

/**
 * Puts a patient sign-in in the browser before the first page loads. It is
 * written once per tab, so a sign-out in the test is not undone on reload.
 */
export async function usePatientToken(
  page: Page,
  session: { phoneNumber: string; token: string },
) {
  await page.addInitScript(({ token, phoneNumber }) => {
    if (sessionStorage.getItem("e2e_patient_token_seeded")) return;
    sessionStorage.setItem("e2e_patient_token_seeded", "1");
    localStorage.setItem(
      "care_patient_token",
      JSON.stringify({
        token,
        phoneNumber,
        createdAt: new Date().toISOString(),
      }),
    );
  }, session);
}

/** Signs in a new phone number and puts its token in the browser. */
export async function signInAsPatient(
  page: Page,
  request: APIRequestContext,
): Promise<PatientSession> {
  const session = await createPatientSession(request);
  await usePatientToken(page, session);
  return session;
}

/** A patient token whose expiry has passed. The app reads only its payload. */
export function expiredPatientToken() {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) - 60;
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ exp })}.signature`;
}

export async function getStaffId(request: APIRequestContext) {
  const staff = await request.get(
    `${getApiUrl()}/api/v1/users/getcurrentuser/`,
    { headers: getApiHeaders() },
  );
  expect(staff.ok()).toBe(true);
  return ((await staff.json()) as { id: string }).id;
}

/** A government organization at `level_cache` (0 state, 1 district, …). */
export async function getGovtOrganization(
  request: APIRequestContext,
  levelCache = 1,
) {
  const response = await request.get(
    `${getApiUrl()}/api/v1/govt/organization/?level_cache=${levelCache}&limit=1`,
  );
  expect(response.ok(), await response.text()).toBe(true);
  const { results } = (await response.json()) as {
    results: { id: string; name: string }[];
  };
  expect(results.length).toBeGreaterThan(0);
  return results[0];
}

/**
 * A new local body (with no children, as the registration form requires)
 * under the first district, and the area the facility list starts a patient
 * there at. The patient API returns the parents of the patient's area, so
 * that is the district.
 */
export async function getPatientArea(request: APIRequestContext) {
  const district = await getGovtOrganization(request, 1);
  const response = await request.post(`${getApiUrl()}/api/v1/organization/`, {
    headers: getApiHeaders(),
    data: {
      name: `E2E Local Body ${faker.string.alphanumeric(8)}`,
      org_type: "govt",
      parent: district.id,
      description: "",
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const leaf = (await response.json()) as { id: string; name: string };
  return { leaf, start: district };
}

export interface PublicPatient {
  id: string;
  name: string;
}

/** Registers a person on the session's phone number, as the portal does. */
export async function createPublicPatient(
  request: APIRequestContext,
  session: PatientSession,
  geoOrganization: string,
  name = `E2E ${faker.person.firstName()} ${faker.string.alphanumeric(6)}`,
): Promise<PublicPatient> {
  for (let attempt = 0; ; attempt++) {
    const response = await request.post(`${getApiUrl()}/api/v1/otp/patient/`, {
      headers: { Authorization: `Bearer ${session.token}` },
      data: {
        name,
        gender: "female",
        age: 34,
        address: faker.location.streetAddress(),
        pincode: 682001,
        geo_organization: geoOrganization,
      },
    });
    if (response.ok()) {
      const patient = (await response.json()) as PublicPatient;
      return patient;
    }
    const error = await response.text();
    // Patient creation takes a global lock; retry only its explicit rejection.
    if (
      attempt >= 4 ||
      response.status() !== 400 ||
      !error.includes("Patient creation failed, try again after a while")
    ) {
      throw new Error(
        `Failed to create patient: ${response.status()} ${error}`,
      );
    }
    await delay(250 * (attempt + 1));
  }
}

export interface PublicSlot {
  id: string;
  start_datetime: string;
}

/**
 * Creates a public schedule for the staff user on one day, a few days ahead,
 * at a random evening time so parallel tests do not share slots, and returns
 * that day's slots as the patient API lists them.
 */
export async function createPublicSlots(
  request: APIRequestContext,
  facilityId: string,
  staffId: string,
  session: PatientSession,
) {
  const api = getApiUrl();
  const date = addDays(new Date(), faker.number.int({ min: 2, max: 10 }));
  const day = format(date, "yyyy-MM-dd");
  const hour = faker.number.int({ min: 17, max: 21 });
  const minute = faker.helpers.arrayElement(["00", "15", "30", "45"]);
  const start = `${String(hour).padStart(2, "0")}:${minute}:00`;
  const end = `${String(hour + 1).padStart(2, "0")}:${minute}:00`;

  const scheduleName = `Portal booking ${faker.string.alphanumeric(8)}`;
  const schedule = await request.post(
    `${api}/api/v1/facility/${facilityId}/schedule/`,
    {
      headers: getApiHeaders(),
      data: {
        name: scheduleName,
        resource_type: "practitioner",
        resource_id: staffId,
        is_public: true,
        valid_from: `${day}T00:00:00`,
        valid_to: `${day}T23:59:59`,
        availabilities: [
          {
            name: `Portal session ${faker.string.alphanumeric(6)}`,
            slot_type: "appointment",
            slot_size_in_minutes: 30,
            tokens_per_slot: 5,
            reason: "Patient portal E2E",
            availability: Array.from({ length: 7 }, (_, day_of_week) => ({
              day_of_week,
              start_time: start,
              end_time: end,
            })),
          },
        ],
      },
    },
  );
  expect(schedule.ok(), await schedule.text()).toBe(true);
  const scheduleId = ((await schedule.json()) as { id: string }).id;

  const slots = await request.post(
    `${api}/api/v1/otp/slots/get_slots_for_day/`,
    {
      headers: { Authorization: `Bearer ${session.token}` },
      data: {
        facility: facilityId,
        resource_type: "practitioner",
        resource_id: staffId,
        day,
      },
    },
  );
  expect(slots.ok(), await slots.text()).toBe(true);
  const { results } = (await slots.json()) as {
    results: (PublicSlot & { availability: { schedule: { id: string } } })[];
  };
  const own = results.filter(
    (slot) => slot.availability.schedule.id === scheduleId,
  );
  expect(own.length).toBeGreaterThan(1);
  return { day, scheduleName, slots: own as PublicSlot[] };
}

/** Books a slot for a patient through the patient API. */
export async function bookPublicSlot(
  request: APIRequestContext,
  session: PatientSession,
  slotId: string,
  patientId: string,
) {
  for (let attempt = 0; ; attempt++) {
    const response = await request.post(
      `${getApiUrl()}/api/v1/otp/slots/${slotId}/create_appointment/`,
      {
        headers: { Authorization: `Bearer ${session.token}` },
        data: { patient: patientId, note: "" },
      },
    );
    // Bookings for one doctor take a lock; parallel tests can collide on it.
    if (response.status() === 423 && attempt < 10) {
      await delay(200 * (attempt + 1));
      continue;
    }
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()) as { id: string };
  }
}

/**
 * Clicks the book (or reschedule) button until the booking is not refused by
 * the doctor's booking lock, which parallel tests can hold for a moment.
 */
export async function submitBooking(page: Page, name: string) {
  const locked = page.getByText(
    "The resource you are trying to access is locked",
  );
  for (let attempt = 0; attempt < 10; attempt++) {
    await page.getByRole("button", { name, exact: true }).click();
    const outcome = await Promise.race([
      page.waitForURL(/\/success$/).then(() => "booked" as const),
      locked
        .first()
        .waitFor()
        .then(() => "locked" as const),
    ]);
    if (outcome === "booked") return;
    await locked
      .first()
      .waitFor({ state: "detached" })
      .catch(() => {});
    await delay(200 * (attempt + 1));
  }
  throw new Error("The booking stayed locked");
}

/** The label of a slot button: its start time. */
export function slotLabel(slot: PublicSlot) {
  return format(new Date(slot.start_datetime), "HH:mm");
}
