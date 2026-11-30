import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { addDays, format } from "date-fns";

import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { questionBlock } from "tests/helper/questionnaireV2";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The questionnaire's appointment question opens a "Select appointment slot"
// sheet. Below the slot picker, it lists the patient's upcoming appointments
// at the facility, latest first.

const SESSIONS = [
  { key: "morning", start: "01:00:00", end: "01:30:00" },
  { key: "evening", start: "03:00:00", end: "03:30:00" },
  { key: "late", start: "04:00:00", end: "04:30:00" },
] as const;

type SessionKey = (typeof SESSIONS)[number]["key"];

/**
 * Creates a schedule for the current user, three days from now, with one
 * availability per session. Each availability has a unique name, which the
 * sheet shows for each appointment. Returns the name and a slot of each
 * session.
 */
async function createSessions(request: APIRequestContext) {
  const facilityId = getFacilityId();
  const headers = getApiHeaders();
  const api = getApiUrl();
  const currentUser = await request.get(`${api}/api/v1/users/getcurrentuser/`, {
    headers,
  });
  expect(currentUser.ok()).toBe(true);
  const user = (await currentUser.json()) as { id: string };

  const suffix = faker.string.alphanumeric(8);
  const day = format(addDays(new Date(), 3), "yyyy-MM-dd");
  const names = Object.fromEntries(
    SESSIONS.map(({ key }) => [key, `Upcoming ${key} ${suffix}`]),
  ) as Record<SessionKey, string>;

  const scheduleResponse = await request.post(
    `${api}/api/v1/facility/${facilityId}/schedule/`,
    {
      headers,
      data: {
        name: `Upcoming appointments ${suffix}`,
        resource_type: "practitioner",
        resource_id: user.id,
        is_public: false,
        valid_from: `${day}T00:00:00`,
        valid_to: `${day}T23:59:59`,
        availabilities: SESSIONS.map(({ key, start, end }) => ({
          name: names[key],
          slot_type: "appointment",
          slot_size_in_minutes: 30,
          tokens_per_slot: 10,
          reason: "Upcoming appointments regression",
          availability: Array.from({ length: 7 }, (_, day_of_week) => ({
            day_of_week,
            start_time: start,
            end_time: end,
          })),
        })),
      },
    },
  );
  expect(scheduleResponse.ok(), await scheduleResponse.text()).toBe(true);
  const schedule = (await scheduleResponse.json()) as { id: string };

  const slotsResponse = await request.post(
    `${api}/api/v1/facility/${facilityId}/slots/get_slots_for_day/`,
    {
      headers,
      data: { resource_type: "practitioner", resource_id: user.id, day },
    },
  );
  expect(slotsResponse.ok(), await slotsResponse.text()).toBe(true);
  const slots = (
    (await slotsResponse.json()) as {
      results: {
        id: string;
        availability: { name: string; schedule: { id: string } };
      }[];
    }
  ).results.filter((slot) => slot.availability.schedule.id === schedule.id);

  const slotIds = Object.fromEntries(
    SESSIONS.map(({ key }) => {
      const slot = slots.find((item) => item.availability.name === names[key]);
      expect(slot, `A slot for the ${key} session`).toBeDefined();
      return [key, slot!.id];
    }),
  ) as Record<SessionKey, string>;

  return { names, slotIds };
}

async function bookAppointment(
  request: APIRequestContext,
  slotId: string,
  patientId: string,
) {
  const response = await request.post(
    `${getApiUrl()}/api/v1/facility/${getFacilityId()}/slots/${slotId}/create_appointment/`,
    {
      headers: getApiHeaders(),
      data: { patient: patientId, note: "", tags: [] },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as { id: string }).id;
}

/**
 * Opens the appointment questionnaire on a new encounter of the patient, then
 * its "Select appointment slot" sheet.
 */
async function openSlotSheet(page: Page, patientId: string) {
  const facilityId = getFacilityId();
  const encounterId = await createTestEncounter(facilityId, patientId);
  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/appointment`,
  );
  await questionBlock(page, "Appointment")
    .getByRole("button", { name: "Select appointment slot" })
    .click();

  const sheet = page.getByRole("dialog", { name: "Select appointment slot" });
  await expect(sheet).toBeVisible();
  return sheet;
}

const upcomingAppointments = (sheet: Locator) =>
  sheet.locator('[data-slot="upcoming-appointments"]');

/** Each appointment is a card in the section. */
const appointmentRows = (section: Locator) =>
  section.locator('[data-slot="card"]');

test.describe("Appointment question upcoming appointments", () => {
  test("lists the patient's upcoming appointments, latest first", async ({
    page,
    request,
  }) => {
    const { names, slotIds } = await createSessions(request);
    const patientId = await createTestPatient("Upcoming Appointments");

    // Book out of order, so the list order comes from the start times
    // (the API lists the latest appointment first).
    await bookAppointment(request, slotIds.morning, patientId);
    await bookAppointment(request, slotIds.evening, patientId);
    const late = await bookAppointment(request, slotIds.late, patientId);

    const cancelled = await request.post(
      `${getApiUrl()}/api/v1/facility/${getFacilityId()}/appointments/${late}/cancel/`,
      {
        headers: getApiHeaders(),
        data: { reason: "cancelled", note: "Cancelled by the test" },
      },
    );
    expect(cancelled.ok(), await cancelled.text()).toBe(true);

    const sheet = await openSlotSheet(page, patientId);
    const section = upcomingAppointments(sheet);
    await expect(section).toBeVisible();

    // The cancelled appointment is left out.
    const rows = appointmentRows(section);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(names.evening);
    await expect(rows.nth(1)).toContainText(names.morning);
    await expect(rows.nth(0)).toContainText("Booked");
    await expect(section).not.toContainText(names.late);

    // The list is for viewing only: it does not navigate away from the sheet.
    await expect(section.getByRole("link")).toHaveCount(0);
  });

  test("says so when the patient has no upcoming appointments", async ({
    page,
  }) => {
    const patientId = await createTestPatient("No Upcoming Appointments");

    const sheet = await openSlotSheet(page, patientId);
    const section = upcomingAppointments(sheet);

    await expect(section.getByRole("status")).toHaveText(
      "The patient has no upcoming appointments at this facility",
    );
    await expect(appointmentRows(section)).toHaveCount(0);
  });

  test("doesn't say there are none when the list fails to load", async ({
    page,
  }) => {
    const patientId = await createTestPatient("Upcoming Appointments Error");
    let failedRequests = 0;
    await page.route(
      "**/api/v1/patient/*/get_appointments/**",
      async (route) => {
        failedRequests++;
        await route.abort("failed");
      },
    );

    const sheet = await openSlotSheet(page, patientId);
    const section = upcomingAppointments(sheet);
    await expect(section).toBeVisible();
    await expect.poll(() => failedRequests).toBeGreaterThan(0);
    await expect(section.locator('[data-slot="skeleton"]')).toHaveCount(0);

    // The global handler reports the error; the section claims nothing.
    await expect(section.getByRole("status")).toHaveCount(0);
    await expect(appointmentRows(section)).toHaveCount(0);
  });
});
