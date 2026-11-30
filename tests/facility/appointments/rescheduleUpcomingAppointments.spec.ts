import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { addDays, format } from "date-fns";

import { createTestPatient } from "tests/helper/patient";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The Reschedule Appointment sheet lists the patient's other upcoming
// appointments at the facility, latest first, below the slot picker.

const SESSIONS = [
  { key: "morning", start: "01:00:00", end: "01:30:00" },
  { key: "midday", start: "02:00:00", end: "02:30:00" },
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
    SESSIONS.map(({ key }) => [key, `Reschedule ${key} ${suffix}`]),
  ) as Record<SessionKey, string>;

  const scheduleResponse = await request.post(
    `${api}/api/v1/facility/${facilityId}/schedule/`,
    {
      headers,
      data: {
        name: `Reschedule upcoming ${suffix}`,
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
          reason: "Reschedule upcoming appointments regression",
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

/** Opens the Reschedule Appointment sheet of an appointment. */
async function openRescheduleSheet(
  page: Page,
  patientId: string,
  appointmentId: string,
) {
  await page.goto(
    `/facility/${getFacilityId()}/patient/${patientId}/appointments/${appointmentId}`,
  );
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Reschedule", exact: true }).click();

  const reasonDialog = page.getByRole("alertdialog");
  const editor = reasonDialog.getByRole("textbox");
  await expect(editor).toBeEditable();
  await editor.pressSequentially("Patient asked for another day");
  await reasonDialog
    .getByRole("button", { name: "Continue", exact: true })
    .click();

  const sheet = page.getByRole("dialog", { name: "Reschedule Appointment" });
  await expect(sheet).toBeVisible();
  return sheet;
}

const upcomingAppointments = (sheet: Locator) =>
  sheet.locator('[data-slot="upcoming-appointments"]');

/** Each appointment is a card in the section. */
const appointmentRows = (section: Locator) =>
  section.locator('[data-slot="card"]');

test.describe("Reschedule sheet upcoming appointments", () => {
  test("lists the patient's other upcoming appointments, latest first", async ({
    page,
    request,
  }) => {
    const { names, slotIds } = await createSessions(request);
    const patientId = await createTestPatient("Reschedule Upcoming");

    // Book out of order, so the list order comes from the start times
    // (the API lists the latest appointment first).
    await bookAppointment(request, slotIds.evening, patientId);
    const current = await bookAppointment(request, slotIds.midday, patientId);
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

    const sheet = await openRescheduleSheet(page, patientId, current);
    const section = upcomingAppointments(sheet);
    await expect(section).toBeVisible();

    // The appointment being rescheduled and the cancelled one are left out.
    const rows = appointmentRows(section);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(names.evening);
    await expect(rows.nth(1)).toContainText(names.morning);
    await expect(rows.nth(0)).toContainText("Booked");
    await expect(section).not.toContainText(names.midday);
    await expect(section).not.toContainText(names.late);

    // The list is for viewing only: it does not navigate away from the sheet.
    await expect(section.getByRole("link")).toHaveCount(0);
  });

  test("says so when the patient has no other upcoming appointments", async ({
    page,
    request,
  }) => {
    const { slotIds } = await createSessions(request);
    const patientId = await createTestPatient("Reschedule No Upcoming");
    const current = await bookAppointment(request, slotIds.midday, patientId);

    const sheet = await openRescheduleSheet(page, patientId, current);
    const section = upcomingAppointments(sheet);

    await expect(
      section.getByText(
        "The patient has no other upcoming appointments at this facility",
      ),
    ).toBeVisible();
    await expect(appointmentRows(section)).toHaveCount(0);
  });
});
