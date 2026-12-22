import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { format, parseISO } from "date-fns";

import {
  FACILITY_TIME_ZONE,
  adminDisplayName,
  appointmentStatus,
  appointmentTagsBar,
  availableSlotsCount,
  bookedBy,
  bookingSheet,
  calendarDay,
  choosePractitioner,
  createPractitioner,
  facilityDay,
  noteCard,
  pickTag,
  readPatient,
  scheduleInformation,
  showMonth,
  slotAllocated,
  slotButton,
} from "tests/helper/appointments";
import { createLocation } from "tests/helper/locations";
import { createTestPatient } from "tests/helper/patient";
import { openPatientHome } from "tests/helper/patientHome";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import {
  bookAppointment,
  createAppointmentTagConfig,
  createSchedule,
  getSlots,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { UserQualificationDegree, UserRead } from "@/types/user/user";

/**
 * Booking an appointment for a patient in the Book Appointment sheet.
 * Docs: flows/scheduling/appointment/book-appointment.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

const confirmButton = (page: Page) =>
  bookingSheet(page).getByRole("button", {
    name: "Confirm Appointment",
    exact: true,
  });

const scheduleAppointment = (page: Page) =>
  page.getByRole("button", { name: /Schedule Appointment$/ });

/** Opens the sheet from Patient Home and chooses the practitioner. */
async function openSheetForPractitioner(
  page: Page,
  patientId: string,
  practitioner: Awaited<ReturnType<typeof createPractitioner>>,
) {
  await openPatientHome(page, getFacilityId(), patientId);
  await scheduleAppointment(page).click();
  const sheet = bookingSheet(page);
  await expect(sheet).toBeVisible();
  await choosePractitioner(page, sheet, practitioner);
  return sheet;
}

test("shows the practitioner's qualifications and languages while booking", async ({
  page,
  request,
}) => {
  const [degree] = await apiRequest<UserQualificationDegree[]>(
    "/api/v1/users/degrees/",
  );
  test.skip(!degree, "This deployment has no qualification degrees configured");
  const degreeName = degree.display || degree.code;
  const practitioner = await createPractitioner();
  const userPath = `/api/v1/users/${practitioner.username}/`;
  const { first_name, last_name, phone_number, gender } =
    await apiRequest<UserRead>(userPath);
  const registrationNumber = `REG-${faker.string.alphanumeric(8)}`;
  await apiRequest(userPath, {
    method: "PUT",
    body: {
      first_name,
      last_name,
      phone_number,
      gender,
      qualification: [
        {
          degree: { code: degree.code, system: degree.system },
          issuer: "Test Medical Council",
          registration_number: registrationNumber,
          meta: {},
        },
      ],
      communication: [
        {
          language: { code: "eng", system: "urn:iso:std:iso:639:-3" },
          preferred: true,
        },
      ],
    },
  });
  // The picker lists only practitioners who have a schedule.
  await createSchedule(request, {
    resourceId: practitioner.id,
    day: facilityDay(2),
    start: "10:00",
    end: "11:00",
    slotMinutes: 15,
    tokensPerSlot: 1,
  });
  const patientId = await createTestPatient("Practitioner Profile");

  await openPatientHome(page, getFacilityId(), patientId);
  await scheduleAppointment(page).click();
  const sheet = bookingSheet(page);

  await test.step("The picker shows the degree under the name", async () => {
    await sheet
      .getByRole("combobox", { name: "Select Practitioner", exact: true })
      .click();
    await page
      .getByPlaceholder("Search departments and practitioners")
      .fill(practitioner.name);
    const option = page
      .getByRole("option")
      .filter({ hasText: practitioner.name });
    await expect(option).toContainText(degreeName);
    await option.click();
  });

  await test.step("The form shows the chosen practitioner's profile", async () => {
    const profile = sheet.getByLabel("Practitioner profile", { exact: true });
    await expect(profile).toContainText(`${degreeName}, Test Medical Council`);
    await expect(profile).toContainText(registrationNumber);
    await expect(profile).toContainText("English");
  });
});

test("books a practitioner slot from Patient Home and opens the new appointment", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();
  const practitioner = await createPractitioner();
  const day = facilityDay(2);
  // 4 slots of 15 minutes with 2 places each: 8 places.
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day,
    start: "10:00",
    end: "11:00",
    slotMinutes: 15,
    tokensPerSlot: 2,
  });
  const tag = await createAppointmentTagConfig(request);
  const patientId = await createTestPatient("Book Appointment");
  const reason = `Persistent cough ${faker.string.alphanumeric(6)}`;
  const dayNumber = Number(day.slice(8));

  await openPatientHome(page, facilityId, patientId);
  await page.keyboard.press("s");
  const sheet = bookingSheet(page);
  await expect(sheet).toBeVisible();

  await test.step("Choose the practitioner and the day", async () => {
    await expect(
      sheet.getByText(
        "Choose practitioner/location/healthcare service to see availability.",
      ),
    ).toBeVisible();
    // The first time in a browser, the resource type is Practitioner.
    await expect(
      sheet.getByRole("radio", { name: "Practitioner", exact: true }),
    ).toBeChecked();
    await choosePractitioner(page, sheet, practitioner);
    await expect(
      sheet.getByText(
        "Choose practitioner/location/healthcare service to see availability.",
      ),
    ).toBeHidden();
    await showMonth(sheet, day);
    await expect(calendarDay(sheet, day)).toHaveAccessibleName(
      `${dayNumber} 8 left`,
    );
    await calendarDay(sheet, day).click();
    await expect(availableSlotsCount(sheet)).toHaveText(
      "4 Available Time Slots",
    );
    // Care selects the first available slot.
    await expect(slotButton(sheet, "10:00")).toHaveAccessibleName(
      "10:00 2 left",
    );
    await expect(slotButton(sheet, "10:00")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  await test.step("Add a tag and the reason for the visit", async () => {
    await pickTag(
      page,
      sheet.getByRole("button", { name: "Add Tags", exact: true }),
      tag.display,
    );
    await expect(
      sheet.getByRole("button", { name: tag.display, exact: true }),
    ).toBeVisible();
    const reasonField = sheet.getByRole("textbox", {
      name: "Reason for visit (Optional)",
    });
    await expect(reasonField).toBeEditable();
    await reasonField.fill(reason);
  });

  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith("/create_appointment/") &&
      response.request().method() === "POST",
  );
  await confirmButton(page).click();
  const appointment = (await (await created).json()) as { id: string };

  await test.step("Care opens the new appointment", async () => {
    await expectToast(page, "Appointment created successfully");
    await expect(page).toHaveURL(
      `/facility/${facilityId}/patient/${patientId}/appointments/${appointment.id}?showSuccess=true`,
    );
    await expect(
      page.getByRole("alert").filter({
        hasText: "Appointment created successfully!",
      }),
    ).toContainText(
      `Appointment with ${practitioner.name} on ${format(parseISO(day), "do MMMM")} for the 10:00 AM - 10:15 AM slot`,
    );
    await expect(appointmentStatus(page)).toHaveText("Booked");
    await expect(scheduleInformation(page)).toContainText(
      format(parseISO(day), "MMMM d, yyyy"),
    );
    await expect(scheduleInformation(page)).toContainText(
      "10:00 AM - 10:15 AM",
    );
    await expect(bookedBy(page)).toContainText(await adminDisplayName(request));
    await expect(noteCard(page)).toContainText(reason);
    await expect(appointmentTagsBar(page)).toContainText(tag.display);
    await expect(
      page.getByRole("button", { name: "Manage Tags", exact: true }),
    ).toBeVisible();
  });

  await test.step("The slot has one place less", async () => {
    const [first] = await getSlots(request, schedule, day, {
      scheduleId: schedule.id,
    });
    expect(await slotAllocated(request, schedule, first.id)).toBe(1);
    await openPatientHome(page, facilityId, patientId);
    await scheduleAppointment(page).click();
    await choosePractitioner(page, bookingSheet(page), practitioner);
    await showMonth(bookingSheet(page), day);
    await expect(calendarDay(bookingSheet(page), day)).toHaveAccessibleName(
      `${dayNumber} 7 left`,
    );
  });
});

test("books a location slot from the patient page and remembers the resource type", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();
  const location = await createLocation(request, facilityId, {
    name: `Booking room ${faker.string.alphanumeric(8)}`,
  });
  const day = facilityDay(3);
  await createSchedule(request, {
    resourceType: "location",
    resourceId: location.id,
    day,
    start: "10:00",
    end: "10:30",
    slotMinutes: 15,
    tokensPerSlot: 1,
  });
  const patientId = await createTestPatient("Book Location");

  await page.goto(`/facility/${facilityId}/patient/${patientId}`);
  await page
    .getByRole("button", { name: "Schedule Appointment", exact: true })
    .click();
  const sheet = bookingSheet(page);
  await sheet.getByRole("radio", { name: "Location", exact: true }).click();
  await sheet.getByRole("combobox", { name: "Select Location" }).click();
  await page
    .getByRole("combobox", { name: "Search locations" })
    .fill(location.name);
  await page.getByRole("option", { name: location.name }).click();
  await expect(
    sheet.getByRole("combobox", { name: "Select Location" }),
  ).toContainText(location.name);
  await showMonth(sheet, day);
  await calendarDay(sheet, day).click();
  await expect(availableSlotsCount(sheet)).toHaveText("2 Available Time Slots");
  await expect(slotButton(sheet, "10:00")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await confirmButton(page).click();

  await expectToast(page, "Appointment created successfully");
  await expect(page).toHaveURL(/\/appointments\/[^/?]+\?showSuccess=true$/);
  await expect(appointmentStatus(page)).toHaveText("Booked");
  const resourceCard = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByText("Location", { exact: true }) });
  await expect(resourceCard).toContainText(location.name);

  // Care remembers the resource type chosen last in this browser.
  await openPatientHome(page, facilityId, patientId);
  await scheduleAppointment(page).click();
  await expect(
    bookingSheet(page).getByRole("radio", { name: "Location", exact: true }),
  ).toBeChecked();
  await expect(
    bookingSheet(page).getByRole("combobox", { name: "Select Location" }),
  ).toBeVisible();
});

test("refuses a slot the patient already holds and a slot that filled up", async ({
  page,
  request,
}) => {
  const practitioner = await createPractitioner();
  const day = facilityDay(2);
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day,
    start: "10:00",
    end: "10:30",
    slotMinutes: 15,
    tokensPerSlot: 2,
  });
  const [first, second] = await getSlots(request, schedule, day, {
    scheduleId: schedule.id,
  });
  const patientId = await createTestPatient("Book Refused");
  await bookAppointment(request, first.id, patientId);

  const sheet = await openSheetForPractitioner(page, patientId, practitioner);
  await showMonth(sheet, day);
  await calendarDay(sheet, day).click();

  await test.step("The patient already holds the first slot", async () => {
    // The first slot still has a place, so Care selects it.
    await expect(slotButton(sheet, "10:00")).toHaveAccessibleName(
      "10:00 1 left",
    );
    await expect(slotButton(sheet, "10:00")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await confirmButton(page).click();
    await expectToast(page, "Patient already has a booking for this slot");
    await expect(sheet).toBeVisible();
  });

  await test.step("The second slot fills up before Confirm", async () => {
    await slotButton(sheet, "10:15").click();
    await expect(slotButton(sheet, "10:15")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    for (const name of ["Book Refused Other A", "Book Refused Other B"]) {
      await bookAppointment(request, second.id, await createTestPatient(name));
    }
    await confirmButton(page).click();
    await expectToast(page, "Slot is already full");
    await expect(sheet).toBeVisible();
  });

  // No appointment was created for the patient.
  expect(await slotAllocated(request, schedule, first.id)).toBe(1);
  expect(await slotAllocated(request, schedule, second.id)).toBe(2);
  await expect(page).toHaveURL(/\/patients\/home\?/);
});

test("disables past, empty and fully booked days", async ({
  page,
  request,
}) => {
  const practitioner = await createPractitioner();
  const fullDay = facilityDay(2);
  const openDay = facilityDay(3);
  const emptyDay = facilityDay(4);
  const full = await createSchedule(request, {
    resourceId: practitioner.id,
    day: fullDay,
    start: "10:00",
    end: "10:15",
    slotMinutes: 15,
    tokensPerSlot: 1,
  });
  await createSchedule(request, {
    resourceId: practitioner.id,
    day: openDay,
    start: "10:00",
    end: "10:15",
    slotMinutes: 15,
    tokensPerSlot: 1,
  });
  const [fullSlot] = await getSlots(request, full, fullDay, {
    scheduleId: full.id,
  });
  await bookAppointment(
    request,
    fullSlot.id,
    await createTestPatient("Book Full Day"),
  );
  const patientId = await createTestPatient("Book Days");

  const sheet = await openSheetForPractitioner(page, patientId, practitioner);
  // The calendar starts on today, which has no session.
  await expect(
    sheet.getByText("No slots available for this date", { exact: true }),
  ).toBeVisible();
  await expect(calendarDay(sheet, facilityDay(0))).toHaveAccessibleName(
    `${Number(facilityDay(0).slice(8))} --`,
  );
  await expect(calendarDay(sheet, facilityDay(0))).toBeDisabled();

  for (const [day, name] of [
    [facilityDay(-1), "--"],
    [fullDay, "0 left"],
    [emptyDay, "--"],
  ]) {
    await showMonth(sheet, day);
    await expect(calendarDay(sheet, day)).toHaveAccessibleName(
      `${Number(day.slice(8))} ${name}`,
    );
    await expect(calendarDay(sheet, day)).toBeDisabled();
  }
  await showMonth(sheet, openDay);
  await expect(calendarDay(sheet, openDay)).toHaveAccessibleName(
    `${Number(openDay.slice(8))} 1 left`,
  );
  await expect(calendarDay(sheet, openDay)).toBeEnabled();
});

test("refuses an 11th upcoming appointment for the patient", async ({
  page,
  request,
}) => {
  const practitioner = await createPractitioner();
  const day = facilityDay(2);
  // 11 slots of 15 minutes, 10:00 to 12:45.
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day,
    start: "10:00",
    end: "12:45",
    slotMinutes: 15,
  });
  const slots = await getSlots(request, schedule, day, {
    scheduleId: schedule.id,
  });
  expect(slots).toHaveLength(11);
  const patientId = await createTestPatient("Book Maximum");
  // Booking against one practitioner takes a lock, so book one at a time.
  for (const slot of slots.slice(0, 10)) {
    await bookAppointment(request, slot.id, patientId);
  }

  const sheet = await openSheetForPractitioner(page, patientId, practitioner);
  await showMonth(sheet, day);
  await calendarDay(sheet, day).click();
  await slotButton(sheet, "12:30").click();
  await expect(slotButton(sheet, "12:30")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await confirmButton(page).click();

  await expectToast(
    page,
    "Patient already has maximum number of appointments (10)",
  );
  await expect(bookingSheet(page)).toBeVisible();
  expect(await slotAllocated(request, schedule, slots[10].id)).toBe(0);
});

test("a volunteer does not get Schedule Appointment on Patient Home", async ({
  browser,
  request,
}) => {
  const patientId = await createTestPatient("Book Volunteer");
  // Volunteer does not hold Can update bookings.
  const volunteer = await createRoleUser({ role: "Volunteer" });
  const { context, page } = await newSignedInPage(browser, volunteer, {
    via: "ui",
  });
  try {
    // Patient Home opens the way a patient search does.
    const patient = await readPatient(request, patientId);
    const search = new URLSearchParams({
      phone_number: patient.phone_number,
      year_of_birth: patient.date_of_birth.slice(0, 4),
      partial_id: patientId.slice(0, 5),
    });
    await page.goto(`/facility/${getFacilityId()}/patients/home?${search}`);
    await expect(
      page.getByRole("heading", { name: patient.name, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /View Accounts$/ }),
    ).toBeVisible();
    await expect(scheduleAppointment(page)).toHaveCount(0);
    await page.keyboard.press("s");
    await expect(bookingSheet(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});
