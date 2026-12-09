import { faker } from "@faker-js/faker";
import { APIRequestContext, Page, expect } from "@playwright/test";
import { addDays, format } from "date-fns";
import { setTimeout as delay } from "node:timers/promises";

import { getApiHeaders, getApiUrl } from "tests/helper/utils";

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

interface GovtOrganization {
  id: string;
  name: string;
  level_cache: number;
  has_children: boolean;
}

/**
 * A government organization with no children, as the registration form
 * requires, and the area the facility list starts a patient there at. The
 * patient API returns the parents of the patient's area, so that is the
 * local body (level 2) or the district (level 1) above it.
 */
export async function getPatientArea(request: APIRequestContext) {
  const api = getApiUrl();
  const district = await getGovtOrganization(request, 1);
  const path: GovtOrganization[] = [
    { ...district, level_cache: 1, has_children: true },
  ];
  while (path.at(-1)!.has_children) {
    const response = await request.get(
      `${api}/api/v1/govt/organization/?parent=${path.at(-1)!.id}&limit=1`,
    );
    expect(response.ok(), await response.text()).toBe(true);
    const [child] = ((await response.json()) as { results: GovtOrganization[] })
      .results;
    if (!child) break;
    path.push(child);
  }
  const leaf = path.at(-1)!;
  const above = path.slice(0, -1);
  const start =
    above.find((org) => org.level_cache === 2) ??
    above.find((org) => org.level_cache === 1);
  return { leaf, start };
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
