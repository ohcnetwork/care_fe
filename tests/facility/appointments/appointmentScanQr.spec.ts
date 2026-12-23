import { expect, test, type APIRequestContext, type Page } from "tests/test";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  createAppointmentEncounter,
  createPractitioner,
  facilityDay,
  readPatient,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import { patientHomePath } from "tests/helper/patientHome";
import {
  bookAppointment,
  createSchedule,
  getSlots,
  setAppointmentStatus,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

/**
 * Scan QR on the appointment bar of an encounter: it opens the scanned
 * patient's appointment for today with the same practitioner.
 * Docs: flows/scheduling/appointment/find-appointments.mdx, step 6.
 * The camera is not used: the headless browser has none, so the dialog
 * falls back to typing the Patient ID, as the doc describes.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/**
 * A practitioner's slot for the whole of today (00:00–23:59), so a booking
 * today works at any time of day.
 */
async function todaysSlot(request: APIRequestContext) {
  // The slot ends at 23:59, so in the day's last minutes none is left.
  const [hours, minutes] = new Intl.DateTimeFormat("en-GB", {
    timeZone: FACILITY_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date())
    .split(":")
    .map(Number);
  test.skip(
    hours * 60 + minutes >= 23 * 60 + 57,
    "Today's slot has ended or is about to",
  );
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day: facilityDay(0),
    start: "00:00",
    end: "23:59",
    slotMinutes: 1439,
  });
  const [slot] = await getSlots(request, schedule, schedule.day, {
    scheduleId: schedule.id,
  });
  expect(slot, "Today's slot has ended").toBeDefined();
  return { practitioner, facilityId: schedule.facilityId, slot };
}

/**
 * An appointment today with an encounter, whose page has the appointment
 * bar with Scan QR.
 */
async function encounterOfTodaysAppointment(request: APIRequestContext) {
  const today = await todaysSlot(request);
  const patientId = await createTestPatient("Scan QR encounter");
  const appointment = await bookAppointment(request, today.slot.id, patientId);
  const encounterId = await createAppointmentEncounter(request, {
    facilityId: today.facilityId,
    patientId,
    appointmentId: appointment.id,
  });
  return {
    ...today,
    encounterPath: `/facility/${today.facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
  };
}

/** Opens Scan QR on the encounter's appointment bar and enters a Patient ID. */
async function scanPatientId(page: Page, patientId: string) {
  await page
    .getByRole("group", { name: "Appointment" })
    .getByRole("button", { name: "Scan QR", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Scan Patient QR Code" });
  const input = dialog.getByRole("textbox", { name: "Enter the Patient ID" });
  await expect(input).toBeVisible();
  const proceed = dialog.getByRole("button", { name: "Continue", exact: true });
  await expect(proceed).toBeDisabled();
  await input.fill(patientId);
  await proceed.click();
  await expect(dialog).toBeHidden();
}

test("opens today's appointment of the scanned patient with the same practitioner", async ({
  page,
  request,
}) => {
  const fixture = await encounterOfTodaysAppointment(request);
  const nextPatient = await createTestPatient("Scan QR next");
  const nextAppointment = await bookAppointment(
    request,
    fixture.slot.id,
    nextPatient,
  );
  await page.goto(fixture.encounterPath);

  await scanPatientId(page, nextPatient);

  await expect(page).toHaveURL(
    `/facility/${fixture.facilityId}/patient/${nextPatient}/appointments/${nextAppointment.id}`,
  );
  await expect(appointmentStatus(page)).toHaveText("Booked");
  await expect(
    page.getByRole("heading", {
      name: (await readPatient(request, nextPatient)).name,
      level: 5,
    }),
  ).toBeVisible();
});

test("without a booked appointment today with the practitioner, Patient Home opens", async ({
  page,
  request,
}) => {
  const fixture = await encounterOfTodaysAppointment(request);
  const patientId = await createTestPatient("Scan QR elsewhere");
  // A cancelled appointment with this practitioner and a booked one with
  // another practitioner do not count.
  const cancelled = await bookAppointment(request, fixture.slot.id, patientId);
  await setAppointmentStatus(request, cancelled.id, "cancelled", {
    facilityId: fixture.facilityId,
  });
  const otherPractitioner = await todaysSlot(request);
  await bookAppointment(request, otherPractitioner.slot.id, patientId);
  const patient = await readPatient(request, patientId);
  await page.goto(fixture.encounterPath);

  await scanPatientId(page, patientId);

  await expectToast(
    page,
    "No matching appointment found for today. Redirecting to Patient Home...",
  );
  await expect(page).toHaveURL(
    patientHomePath(fixture.facilityId, { id: patientId, ...patient }),
  );
  await expect(
    page.getByRole("heading", { name: patient.name, level: 5 }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create Encounter" }),
  ).toBeVisible();
});

test("an ID that is not a patient's says Failed to check appointments", async ({
  page,
  request,
}) => {
  const fixture = await encounterOfTodaysAppointment(request);
  await page.goto(fixture.encounterPath);

  await scanPatientId(page, "not-a-patient-id");

  await expectToast(page, "Failed to check appointments");
  await expect(page).toHaveURL(fixture.encounterPath);
});
