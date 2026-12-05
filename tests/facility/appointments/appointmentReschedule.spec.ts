import { faker } from "@faker-js/faker";
import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  actionsButton,
  appointmentStatus,
  appointmentTagsBar,
  calendarDay,
  createPractitioner,
  facilityDay,
  noteCard,
  openActionsMenu,
  pickTag,
  readAppointment,
  readToken,
  replaceEditorText,
  scheduleInformation,
  setScheduleCharge,
  showMonth,
  slotAllocated,
  slotButton,
} from "tests/helper/appointments";
import { createChargeItemDefinition } from "tests/helper/billing";
import { createTestPatient } from "tests/helper/patient";
import {
  createRoleUser,
  newSignedInPage,
  rolePermissionSlugs,
} from "tests/helper/roleUser";
import {
  bookAppointment,
  createAppointmentTagConfig,
  createSchedule,
  ensureTokenCategory,
  generateToken,
  getSlots,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

/**
 * Moving an appointment to another slot from Appointment Details.
 * Docs: flows/scheduling/appointment/reschedule-appointment.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/**
 * A booked appointment in the first of four 15-minute slots (10:00 to
 * 11:00) of a new practitioner, two days from now. With `charge`, the
 * schedule charges for each booking.
 */
async function appointmentToMove(
  request: APIRequestContext,
  note: string,
  { charge = false }: { charge?: boolean } = {},
) {
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day: facilityDay(2),
    start: "10:00",
    end: "11:00",
    slotMinutes: 15,
  });
  if (charge) {
    const definition = await createChargeItemDefinition(schedule.facilityId, {
      title: `Consultation charge ${faker.string.alphanumeric(8)}`,
    });
    await setScheduleCharge(request, schedule, definition.slug);
  }
  const [slot] = await getSlots(request, schedule, schedule.day, {
    scheduleId: schedule.id,
  });
  const patientId = await createTestPatient("Appointment reschedule");
  const appointment = await bookAppointment(request, slot.id, patientId, {
    facilityId: schedule.facilityId,
    note,
  });
  const facilityId = schedule.facilityId;
  return {
    facilityId,
    patientId,
    practitioner,
    schedule,
    slot,
    appointment,
    path: `/facility/${facilityId}/patient/${patientId}/appointments/${appointment.id}`,
  };
}

test("reschedules to another slot and keeps the old token on the old appointment", async ({
  page,
  request,
}) => {
  const currentNote = `Follow-up for skin rash ${faker.string.alphanumeric(6)}`;
  const rescheduleNote = `Patient asked for a later time ${faker.string.alphanumeric(6)}`;
  const newNote = `Rash review ${faker.string.alphanumeric(6)}`;
  const fixture = await appointmentToMove(request, currentNote, {
    charge: true,
  });
  const token = await generateToken(
    request,
    fixture.appointment.id,
    (await ensureTokenCategory(request, "practitioner")).id,
  );
  await page.goto(fixture.path);
  await expect(appointmentStatus(page)).toHaveText("Booked");

  await test.step("The dialog asks for a note for the current appointment", async () => {
    const menu = await openActionsMenu(page);
    await menu
      .getByRole("menuitem", { name: "Reschedule", exact: true })
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: "Reschedule Appointment",
    });
    const note = dialog.getByRole("textbox", { name: "Note" });
    const proceed = dialog.getByRole("button", {
      name: "Continue",
      exact: true,
    });
    await expect(note).toHaveText(currentNote);
    await expect(dialog.getByRole("alert")).toContainText(
      "You are about to create a new appointment by clicking Continue. This action cannot be undone. The current appointment will be marked as Rescheduled with above note, and the patient will be notified.",
    );
    await replaceEditorText(note, "");
    await expect(proceed).toBeDisabled();
    await replaceEditorText(note, rescheduleNote);
    await proceed.click();
    await expect(dialog).toBeHidden();
  });

  const sheet = page.getByRole("dialog", { name: "Reschedule Appointment" });
  let newAppointmentId = "";

  await test.step("Choose the new slot and the new appointment's note", async () => {
    await expect(
      sheet.getByRole("combobox", { name: "Select Practitioner" }),
    ).toContainText(fixture.practitioner.name);
    const note = sheet.getByRole("textbox", { name: "Note" });
    await expect(note).toHaveText(currentNote);
    await replaceEditorText(note, newNote);
    await showMonth(sheet, fixture.schedule.day);
    await calendarDay(sheet, fixture.schedule.day).click();
    // The current slot is not offered; Care selects the first one left.
    await expect(slotButton(sheet, "10:15")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(slotButton(sheet, "10:00")).toHaveCount(0);
    await slotButton(sheet, "10:30").click();
    await expect(slotButton(sheet, "10:30")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  await test.step("The button shows the reschedule in progress", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      `**/appointments/${fixture.appointment.id}/reschedule/`,
      async (route) => {
        await held;
        await route.continue();
      },
    );
    await sheet
      .getByRole("button", { name: "Reschedule", exact: true })
      .click();
    await expect(
      sheet.getByRole("button", { name: "Rescheduling...", exact: true }),
    ).toBeDisabled();
    release();
  });

  await test.step("Care opens the new appointment, booked in the new slot", async () => {
    await expect(page).not.toHaveURL(new RegExp(fixture.appointment.id));
    await expect(page).toHaveURL(
      new RegExp(`/patient/${fixture.patientId}/appointments/[0-9a-f-]{36}$`),
    );
    newAppointmentId = page.url().split("/").pop()!;
    await expect(appointmentStatus(page)).toHaveText("Booked");
    await expect(scheduleInformation(page)).toContainText(
      "10:30 AM - 10:45 AM",
    );
    await expect(noteCard(page)).toContainText(newNote);
    // The new appointment has no token.
    await expect(
      page.getByText("Token not generated", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Generate Token/ }),
    ).toBeVisible();
  });

  await test.step("The old appointment is rescheduled and keeps its token", async () => {
    const old = await readAppointment(
      request,
      fixture.facilityId,
      fixture.appointment.id,
    );
    expect(old.status).toBe("rescheduled");
    expect(old.note).toContain(rescheduleNote);
    // The old booking's charge item is aborted; the new booking has its own.
    expect(old.charge_item?.status).toBe("aborted");
    expect((await readToken(request, token, fixture.facilityId)).status).toBe(
      "CREATED",
    );
    // The old place is free; the new slot holds the new appointment.
    expect(
      await slotAllocated(request, fixture.schedule, fixture.slot.id),
    ).toBe(0);
    const moved = await readAppointment(
      request,
      fixture.facilityId,
      newAppointmentId,
    );
    expect(moved.status).toBe("booked");
    expect(moved.token).toBeNull();
    expect(moved.charge_item?.status).toBe("billable");
    expect(moved.charge_item?.id).not.toBe(old.charge_item?.id);
    expect(
      await slotAllocated(request, fixture.schedule, moved.token_slot.id),
    ).toBe(1);

    await page.goto(fixture.path);
    await expect(appointmentStatus(page)).toHaveText("Rescheduled");
    await expect(actionsButton(page)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Token actions", exact: true }),
    ).toBeVisible();
  });
});

test("tags changed in the reschedule sheet stay on the current appointment", async ({
  page,
  request,
}) => {
  const tag = await createAppointmentTagConfig(request);
  const fixture = await appointmentToMove(
    request,
    `Tags in reschedule ${faker.string.alphanumeric(6)}`,
  );
  await page.goto(fixture.path);
  await expect(appointmentStatus(page)).toHaveText("Booked");
  await expect(appointmentTagsBar(page)).toContainText("No tags assigned");

  const menu = await openActionsMenu(page);
  await menu.getByRole("menuitem", { name: "Reschedule", exact: true }).click();
  await page
    .getByRole("alertdialog", { name: "Reschedule Appointment" })
    .getByRole("button", { name: "Continue", exact: true })
    .click();
  const sheet = page.getByRole("dialog", { name: "Reschedule Appointment" });
  await pickTag(
    page,
    sheet.getByRole("button", { name: "Add Tags", exact: true }),
    tag.display,
  );
  await expectToast(page, "Tags updated successfully");

  // Leave without rescheduling: the tag was saved at once.
  await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(appointmentTagsBar(page)).toContainText(tag.display);
  await expect(
    page.getByRole("button", { name: "Manage Tags", exact: true }),
  ).toBeVisible();
  await expect(appointmentStatus(page)).toHaveText("Booked");

  const saved = await readAppointment(
    request,
    fixture.facilityId,
    fixture.appointment.id,
  );
  expect(saved.status).toBe("booked");
  expect(saved.tags.map(({ id }) => id)).toEqual([tag.id]);
});

test("without Can reschedule bookings the Actions menu has no Reschedule", async ({
  browser,
  request,
}) => {
  const fixture = await appointmentToMove(request, "No reschedule");
  // Staff's permissions, less Can reschedule bookings.
  const permissions = (await rolePermissionSlugs("Staff", "FACILITY")).filter(
    (slug) => slug !== "can_reschedule_booking",
  );
  const user = await createRoleUser({ permissions });
  const { context, page } = await newSignedInPage(browser, user);
  try {
    await page.goto(fixture.path);
    await expect(appointmentStatus(page)).toHaveText("Booked");
    const menu = await openActionsMenu(page);
    await expect(
      menu.getByRole("menuitem", { name: "Cancel Appointment", exact: true }),
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: "Reschedule", exact: true }),
    ).toHaveCount(0);
  } finally {
    await context.close();
  }
});
