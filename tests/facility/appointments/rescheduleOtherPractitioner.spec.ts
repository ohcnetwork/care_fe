import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  calendarDay,
  choosePractitioner,
  createPractitioner,
  facilityDay,
  openActionsMenu,
  readAppointment,
  replaceEditorText,
  scheduleInformation,
  showMonth,
  slotAllocated,
  slotButton,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import {
  bookAppointment,
  createSchedule,
  getSlots,
} from "tests/helper/scheduling";

/**
 * Rescheduling an appointment to a colleague's slot from Appointment
 * Details, as Staff.
 */

test.use({
  storageState: "tests/.auth/staff.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/** The card of Appointment Details that names the appointment's practitioner. */
const practitionerCard = (page: Page) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByText("Practitioner", { exact: true }) });

test("reschedules a booked appointment to another practitioner's slot", async ({
  page,
  request,
}) => {
  const original = await createPractitioner();
  const colleague = await createPractitioner();
  const day = facilityDay(2);
  const originalSchedule = await createSchedule(request, {
    resourceId: original.id,
    day,
    start: "10:00",
    end: "10:30",
  });
  const colleagueSchedule = await createSchedule(request, {
    resourceId: colleague.id,
    day: facilityDay(3),
    start: "11:00",
    end: "12:00",
    slotMinutes: 15,
  });
  const [slot] = await getSlots(request, originalSchedule, day, {
    scheduleId: originalSchedule.id,
  });
  const patientId = await createTestPatient("Reschedule colleague");
  const appointment = await bookAppointment(request, slot.id, patientId, {
    note: "Follow-up",
  });
  const facilityId = originalSchedule.facilityId;
  const path = `/facility/${facilityId}/patient/${patientId}/appointments/${appointment.id}`;
  const rescheduleNote = `Doctor on leave ${faker.string.alphanumeric(6)}`;

  await page.goto(path);
  await expect(appointmentStatus(page)).toHaveText("Booked");
  await expect(practitionerCard(page)).toContainText(original.name);

  await test.step("Reschedule asks for a note, then opens the sheet", async () => {
    const menu = await openActionsMenu(page);
    await menu
      .getByRole("menuitem", { name: "Reschedule", exact: true })
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: "Reschedule Appointment",
    });
    await replaceEditorText(
      dialog.getByRole("textbox", { name: "Note" }),
      rescheduleNote,
    );
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(dialog).toBeHidden();
  });

  const sheet = page.getByRole("dialog", { name: "Reschedule Appointment" });

  await test.step("Choose the colleague, a date and a slot", async () => {
    await expect(
      sheet.getByRole("combobox", { name: "Select Practitioner" }),
    ).toContainText(original.name);
    await choosePractitioner(page, sheet, colleague);
    await showMonth(sheet, colleagueSchedule.day);
    await calendarDay(sheet, colleagueSchedule.day).click();
    await slotButton(sheet, "11:30").click();
    await expect(slotButton(sheet, "11:30")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await sheet
      .getByRole("button", { name: "Reschedule", exact: true })
      .click();
  });

  await test.step("The new appointment is booked with the colleague", async () => {
    await expect(page).toHaveURL(
      new RegExp(
        `/patient/${patientId}/appointments/(?!${appointment.id})[0-9a-f-]{36}$`,
      ),
    );
    const newId = page.url().split("/").pop()!;
    await expect(appointmentStatus(page)).toHaveText("Booked");
    await expect(practitionerCard(page)).toContainText(colleague.name);
    await expect(practitionerCard(page)).not.toContainText(original.name);
    await expect(scheduleInformation(page)).toContainText(
      "11:30 AM - 11:45 AM",
    );
    const moved = await readAppointment(request, facilityId, newId);
    expect(moved.status).toBe("booked");
    expect(moved.token_slot.availability.schedule.id).toBe(
      colleagueSchedule.id,
    );
    expect(
      await slotAllocated(request, colleagueSchedule, moved.token_slot.id),
    ).toBe(1);
  });

  await test.step("The old appointment is Rescheduled", async () => {
    await page.goto(path);
    await expect(appointmentStatus(page)).toHaveText("Rescheduled");
    await expect(practitionerCard(page)).toContainText(original.name);
    const old = await readAppointment(request, facilityId, appointment.id);
    expect(old.status).toBe("rescheduled");
    expect(old.note).toContain(rescheduleNote);
    expect(await slotAllocated(request, originalSchedule, slot.id)).toBe(0);
  });
});
