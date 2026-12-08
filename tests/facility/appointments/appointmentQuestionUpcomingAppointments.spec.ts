import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { addDays, format } from "date-fns";
import { setTimeout as delay } from "node:timers/promises";

import {
  choosePractitioner,
  createPractitioner,
  type Practitioner,
} from "tests/helper/appointments";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { questionBlock } from "tests/helper/questionnaireV2";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

// The backend reads a session's start and end times in its TIME_ZONE
// (Asia/Kolkata), and the slot picker shows each slot in the browser's time
// zone. CI runs in UTC, where the 03:00 slot reads 21:30 of the day before.
test.use({ storageState: "tests/.auth/user.json", timezoneId: "Asia/Kolkata" });

// The questionnaire's appointment question opens a "Select appointment slot"
// sheet. Below the slot picker, it lists the patient's upcoming appointments
// at the facility, latest first, 5 at a time with a "Load More" button. It
// flags, and always shows, the ones that overlap the slot being picked.

interface Session {
  key: string;
  start: string;
  end: string;
}

const SESSIONS = [
  { key: "morning", start: "01:00:00", end: "01:30:00" },
  { key: "evening", start: "03:00:00", end: "03:30:00" },
  { key: "late", start: "04:00:00", end: "04:30:00" },
] as const satisfies readonly Session[];

/** Seven half-hour sessions, s1 at 01:00 to s7 at 07:00: more than one page. */
const HOURLY_SESSIONS: Session[] = Array.from({ length: 7 }, (_, index) => ({
  key: `s${index + 1}`,
  start: `0${index + 1}:00:00`,
  end: `0${index + 1}:30:00`,
}));

/**
 * Creates a schedule for a new practitioner, three days from now, with one
 * availability per session. Each availability has a unique name, which the
 * sheet shows for each appointment. Returns the practitioner, the day, the
 * schedule's name, and the name and a slot of each session.
 */
async function createSessions<K extends string>(
  request: APIRequestContext,
  sessions: readonly (Session & { key: K })[],
) {
  const facilityId = getFacilityId();
  const headers = getApiHeaders();
  const api = getApiUrl();
  // A practitioner of its own: schedules for the shared admin would add
  // sessions to the admin's slot picker in every other test.
  const practitioner = await createPractitioner();

  const suffix = faker.string.alphanumeric(8);
  const scheduleName = `Upcoming appointments ${suffix}`;
  const date = addDays(new Date(), 3);
  const day = format(date, "yyyy-MM-dd");
  const names = Object.fromEntries(
    sessions.map(({ key }) => [key, `Upcoming ${key} ${suffix}`]),
  ) as Record<K, string>;

  const scheduleResponse = await request.post(
    `${api}/api/v1/facility/${facilityId}/schedule/`,
    {
      headers,
      data: {
        name: scheduleName,
        resource_type: "practitioner",
        resource_id: practitioner.id,
        is_public: false,
        valid_from: `${day}T00:00:00`,
        valid_to: `${day}T23:59:59`,
        availabilities: sessions.map(({ key, start, end }) => ({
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
      data: {
        resource_type: "practitioner",
        resource_id: practitioner.id,
        day,
      },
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
    sessions.map(({ key }) => {
      const slot = slots.find((item) => item.availability.name === names[key]);
      expect(slot, `A slot for the ${key} session`).toBeDefined();
      return [key, slot!.id];
    }),
  ) as Record<K, string>;

  return { practitioner, date, scheduleName, names, slotIds };
}

async function bookAppointment(
  request: APIRequestContext,
  slotId: string,
  patientId: string,
) {
  for (let attempt = 0; ; attempt++) {
    const response = await request.post(
      `${getApiUrl()}/api/v1/facility/${getFacilityId()}/slots/${slotId}/create_appointment/`,
      {
        headers: getApiHeaders(),
        data: { patient: patientId, note: "", tags: [] },
      },
    );
    // The backend locks a practitioner while it books one of their slots,
    // and rejects a parallel booking with 423 before writing anything.
    if (response.status() === 423 && attempt < 4) {
      await delay(250 * (attempt + 1));
      continue;
    }
    expect(response.ok(), await response.text()).toBe(true);
    return ((await response.json()) as { id: string }).id;
  }
}

/**
 * Opens the appointment questionnaire on a new encounter of the patient, then
 * its "Select appointment slot" sheet, for the practitioner when given (the
 * question starts on the signed-in user).
 */
async function openSlotSheet(
  page: Page,
  patientId: string,
  practitioner?: Practitioner,
) {
  const facilityId = getFacilityId();
  const encounterId = await createTestEncounter(facilityId, patientId);
  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/appointment`,
  );
  const question = questionBlock(page, "Appointment");
  if (practitioner) await choosePractitioner(page, question, practitioner);
  await question
    .getByRole("button", { name: "Select appointment slot" })
    .click();

  const sheet = page.getByRole("dialog", { name: "Select appointment slot" });
  await expect(sheet).toBeVisible();
  return sheet;
}

/**
 * Picks a day in the sheet's calendar, then the slot of the schedule that
 * starts at `time`.
 */
async function selectSlot(
  sheet: Locator,
  { date, scheduleName }: { date: Date; scheduleName: string },
  time: string,
) {
  // The calendar opens on the browser's month. Late in the last day of a
  // month (UTC), that is already the next month in Asia/Kolkata, so go by the
  // calendar's heading, not by the test runner's clock.
  const month = sheet.getByText(format(date, "MMMM yyyy"), { exact: true });
  const nextMonth = sheet.getByRole("button", { name: "Next Month" });
  await expect(nextMonth).toBeVisible();
  if (!(await month.isVisible())) await nextMonth.click();
  await expect(month).toBeVisible();
  await sheet
    .getByRole("button")
    .filter({
      has: sheet.page().getByText(String(date.getDate()), { exact: true }),
    })
    .click();
  const atTime = { name: new RegExp(`^${time}`) };
  await expect(sheet.getByRole("button", atTime).first()).toBeVisible();

  // When other tests' schedules share the day, the picker shows one schedule
  // at a time, chosen with a radio.
  const schedule = sheet.getByRole("radio", { name: scheduleName });
  if (await schedule.count()) await schedule.click();

  // The picker selects the first slot by itself, and clicking a selected slot
  // clears it: wait for that, then pick a slot at `time` only if none is
  // selected. Parallel tests can leave two slots at the same time in one
  // session, and either one overlaps the same appointments.
  await expect(sheet.getByRole("button", { pressed: true })).toHaveCount(1);
  const selected = sheet.getByRole("button", { ...atTime, pressed: true });
  if (!(await selected.count())) {
    await sheet.getByRole("button", atTime).first().click();
  }
  await expect(selected).toHaveCount(1);
}

const upcomingAppointments = (sheet: Locator) =>
  sheet.getByRole("region", { name: "Upcoming Appointments" });

const appointmentRows = (section: Locator) => section.getByRole("listitem");

const OVERLAP = "Overlaps the selected slot";

const GET_APPOINTMENTS = /\/api\/v1\/patient\/[^/]+\/get_appointments\//;

const loadMore = (section: Locator) =>
  section.getByRole("button", { name: "Load More" });

test.describe("Appointment question upcoming appointments", () => {
  test("lists the patient's upcoming appointments, latest first", async ({
    page,
    request,
  }) => {
    const sessions = await createSessions(request, SESSIONS);
    const { names, slotIds } = sessions;
    const patientId = await createTestPatient("Upcoming Appointments");

    // Book out of order, so the list order comes from the start times
    // (the API lists the latest appointment first), not the booking order.
    await bookAppointment(request, slotIds.evening, patientId);
    await bookAppointment(request, slotIds.morning, patientId);
    const late = await bookAppointment(request, slotIds.late, patientId);

    const cancelled = await request.post(
      `${getApiUrl()}/api/v1/facility/${getFacilityId()}/appointments/${late}/cancel/`,
      {
        headers: getApiHeaders(),
        data: { reason: "cancelled", note: "Cancelled by the test" },
      },
    );
    expect(cancelled.ok(), await cancelled.text()).toBe(true);

    const sheet = await openSlotSheet(page, patientId, sessions.practitioner);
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
    // Everything fits on the first page.
    await expect(loadMore(section)).toHaveCount(0);

    // Picking the evening slot flags the evening appointment, and only it.
    await expect(section).not.toContainText(OVERLAP);
    await selectSlot(sheet, sessions, "03:00");
    await expect(rows.nth(0)).toContainText(OVERLAP);
    await expect(rows.nth(1)).not.toContainText(OVERLAP);
  });

  test("shows 5 appointments, then the rest from Load More", async ({
    page,
    request,
  }) => {
    const sessions = await createSessions(request, HOURLY_SESSIONS);
    const { names, slotIds } = sessions;
    const patientId = await createTestPatient("Upcoming Appointments Paged");
    for (const { key } of HOURLY_SESSIONS) {
      await bookAppointment(request, slotIds[key], patientId);
    }

    const sheet = await openSlotSheet(page, patientId, sessions.practitioner);
    const section = upcomingAppointments(sheet);
    const rows = appointmentRows(section);

    // The first page: the 5 latest, s7 down to s3.
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0)).toContainText(names.s7);
    await expect(rows.nth(4)).toContainText(names.s3);
    await expect(section).not.toContainText(names.s2);

    // A clash is never hidden: picking 01:00 brings s1 onto the first page.
    await selectSlot(sheet, sessions, "01:00");
    await expect(rows).toHaveCount(6);
    await expect(rows.nth(5)).toContainText(names.s1);
    await expect(rows.nth(5)).toContainText(OVERLAP);
    await expect(section).not.toContainText(names.s2);

    await loadMore(section).click();

    await expect(rows).toHaveCount(7);
    await expect(rows.nth(5)).toContainText(names.s2);
    await expect(rows.nth(6)).toContainText(names.s1);
    await expect(loadMore(section)).toHaveCount(0);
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

  test("says so when the upcoming appointments fail to load", async ({
    page,
  }) => {
    const patientId = await createTestPatient("Upcoming Appointments Error");
    await page.route(GET_APPOINTMENTS, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ status: 500, json: { detail: "Server error" } })
        : route.continue(),
    );

    const sheet = await openSlotSheet(page, patientId);
    const section = upcomingAppointments(sheet);

    // A failed load must not read as "no upcoming appointments".
    await expect(section.getByRole("alert")).toContainText(
      "Could not load the patient's upcoming appointments",
    );
    await expect(section.getByRole("status")).toHaveCount(0);
    await expect(appointmentRows(section)).toHaveCount(0);

    await page.unroute(GET_APPOINTMENTS);
    await section.getByRole("button", { name: "Retry" }).click();
    await expect(section.getByRole("status")).toHaveText(
      "The patient has no upcoming appointments at this facility",
    );
  });
});
