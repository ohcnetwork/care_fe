import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

import type { TokenSlot } from "@/types/scheduling/schedule";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  bookedBy,
  facilityDay,
  readAppointment,
  slotAllocated,
} from "tests/helper/appointments";
import {
  PORTAL_PRACTITIONER,
  appointmentCards,
  appointmentDialog,
  bookAsPatient,
  cancelAsPatient,
  cardDate,
  createPortalFacility,
  createPortalPatient,
  dialogSlotTime,
  patientToken,
  pickBookingDay,
  portalAppointments,
  portalSlot,
  signInAsPortalPatient,
  staffContext,
  successDate,
  type PortalPatient,
} from "tests/helper/patientPortal";
import {
  bookAppointment,
  createSchedule,
  getSlots,
  randomPatientPhone,
  setAppointmentStatus,
  type CreatedSchedule,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

/**
 * The patient's appointments in the portal: the Scheduled and History tabs,
 * the details dialog, cancel and reschedule online, and what staff see of
 * an online booking.
 * Docs: flows/scheduling/patient-portal/view-your-appointments.mdx,
 * cancel-an-appointment-online.mdx, reschedule-an-appointment-online.mdx,
 * handle-an-online-booking.mdx.
 */

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: FACILITY_TIME_ZONE,
});

interface PortalSchedule {
  facilityId: string;
  facilityName: string;
  schedule: CreatedSchedule;
  day: string;
  /** The session's slots in time order: 09:00, 09:15, 09:30 and 09:45. */
  slots: TokenSlot[];
}

/**
 * A new public facility with a public 09:00–10:00 session of the admin on a
 * day `offset` days ahead. With `facility`, the session goes there instead.
 */
async function portalSchedule(
  request: APIRequestContext,
  {
    offset = 2,
    facility,
  }: { offset?: number; facility?: { id: string; name: string } } = {},
): Promise<PortalSchedule> {
  const { id, name } = facility ?? (await createPortalFacility(request));
  const day = facilityDay(offset);
  const schedule = await createSchedule(request, {
    facilityId: id,
    isPublic: true,
    day,
    start: "09:00",
    end: "10:00",
  });
  const slots = await getSlots(request, schedule, day, {
    facilityId: id,
    scheduleId: schedule.id,
  });
  expect(slots).toHaveLength(4);
  return { facilityId: id, facilityName: name, schedule, day, slots };
}

/** A staff booking of a slot for the patient. */
function bookForPatient(
  request: APIRequestContext,
  setup: PortalSchedule,
  slotIndex: number,
  patient: PortalPatient,
  note = "",
) {
  return bookAppointment(request, setup.slots[slotIndex].id, patient.id, {
    facilityId: setup.facilityId,
    note,
  });
}

/** Opens **View Details** of the Scheduled tab's card at `index`. */
async function openDetails(page: Page, index: number) {
  await appointmentCards(page)
    .nth(index)
    .getByRole("button", { name: "View Details" })
    .click();
  const dialog = appointmentDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** A patient's age in whole years today (in the facility's time zone). */
function ageInYears(dateOfBirth: string): number {
  const today = facilityDay(0);
  const years = Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  return today.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

test.describe("View your appointments", () => {
  test("lists each patient's appointments by tab, earliest first", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const first = await portalSchedule(request, { offset: 2 });
    const later = await portalSchedule(request, {
      offset: 4,
      facility: { id: first.facilityId, name: first.facilityName },
    });
    const phoneNumber = randomPatientPhone();
    const maya = await createPortalPatient({
      phoneNumber,
      name: `Maya ${faker.string.alpha(8)}`,
    });
    const ravi = await createPortalPatient({
      phoneNumber,
      name: `Ravi ${faker.string.alpha(8)}`,
      gender: "male",
    });
    // Booked out of order: the list sorts by start time.
    await bookForPatient(request, later, 1, maya);
    await bookForPatient(request, first, 0, maya);
    await bookForPatient(request, first, 2, ravi);
    await signInAsPortalPatient(page, request, phoneNumber);

    await page.goto("/patient/home");
    const switcher = page.getByRole("combobox", {
      name: new RegExp(`^(${maya.name}|${ravi.name})$`),
    });
    await expect(switcher).toBeVisible();
    await switcher.click();
    await page.getByRole("option", { name: maya.name, exact: true }).click();

    await test.step("Scheduled lists the patient's appointments by start", async () => {
      await expect(
        page.getByRole("tab", { name: "Scheduled" }),
      ).toHaveAttribute("aria-selected", "true");
      const cards = appointmentCards(page);
      await expect(cards).toHaveCount(2);
      for (const [index, [day, time]] of [
        [first.day, "09:00 am"],
        [later.day, "09:15 am"],
      ].entries()) {
        const card = cards.nth(index);
        await expect(card).toContainText(
          `Practitioner: ${PORTAL_PRACTITIONER}`,
        );
        await expect(
          card.getByRole("link", { name: first.facilityName }),
        ).toBeVisible();
        await expect(card.locator('[data-slot="badge"]')).toHaveText("Booked");
        await expect(card).toContainText(cardDate(day));
        await expect(card).toContainText(time);
      }
    });

    await test.step("History has none of them", async () => {
      await page.getByRole("tab", { name: "History" }).click();
      await expect(page.getByRole("tabpanel", { name: "History" })).toHaveText(
        "No appointments found",
      );
    });

    await test.step("The patient switcher shows the other patient's list", async () => {
      await page.getByRole("tab", { name: "Scheduled" }).click();
      await switcher.click();
      await page.getByRole("option", { name: ravi.name, exact: true }).click();
      await expect(appointmentCards(page)).toHaveCount(1);
      await expect(appointmentCards(page)).toContainText(cardDate(first.day));
      await expect(appointmentCards(page)).toContainText("09:30 am");
    });

    await test.step("The facility name opens the facility page", async () => {
      await appointmentCards(page)
        .getByRole("link", { name: first.facilityName })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/facility/${first.facilityId}$`),
      );
      await expect(
        page.getByRole("heading", { level: 1, name: first.facilityName }),
      ).toBeVisible();
    });
  });

  test("an appointment whose start has passed moves to History", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const passed = await portalSchedule(request, { offset: 2 });
    const upcoming = await portalSchedule(request, {
      offset: 4,
      facility: { id: passed.facilityId, name: passed.facilityName },
    });
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    await bookForPatient(request, passed, 0, patient);
    await bookForPatient(request, upcoming, 0, patient);
    await signInAsPortalPatient(page, request, phoneNumber);
    // The page sorts by the browser's clock: look at it three days ahead.
    await page.clock.setFixedTime(new Date(`${facilityDay(3)}T12:00:00+05:30`));

    await page.goto("/patient/home");
    await expect(appointmentCards(page)).toHaveCount(1);
    await expect(appointmentCards(page)).toContainText(cardDate(upcoming.day));

    await page.getByRole("tab", { name: "History" }).click();
    await expect(appointmentCards(page, "History")).toHaveCount(1);
    await expect(appointmentCards(page, "History")).toContainText(
      cardDate(passed.day),
    );
  });

  test("the details dialog offers actions for open appointments only", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const setup = await portalSchedule(request);
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    await bookForPatient(request, setup, 0, patient);
    const fulfilled = await bookForPatient(request, setup, 1, patient);
    await setAppointmentStatus(request, fulfilled.id, "fulfilled", {
      facilityId: setup.facilityId,
    });
    const consulting = await bookForPatient(request, setup, 2, patient);
    await setAppointmentStatus(request, consulting.id, "in_consultation", {
      facilityId: setup.facilityId,
    });
    await signInAsPortalPatient(page, request, phoneNumber);
    await page.goto("/patient/home");
    await expect(appointmentCards(page)).toHaveCount(3);

    await test.step("A booked appointment can be cancelled or rescheduled", async () => {
      const dialog = await openDetails(page, 0);
      await expect(dialog).toContainText(`Practitioner${PORTAL_PRACTITIONER}`);
      await expect(dialog).toContainText(dialogSlotTime(setup.day, "09:00"));
      await expect(dialog).toContainText(`Patient Name${patient.name}`);
      await expect(dialog).toContainText(
        `${ageInYears(patient.dateOfBirth)}y, Female`,
      );
      await expect(dialog).toContainText("Booked");
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "Reschedule" }),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("A fulfilled appointment offers neither", async () => {
      await expect(
        appointmentCards(page).nth(1).locator('[data-slot="badge"]'),
      ).toHaveText("Fulfilled");
      const dialog = await openDetails(page, 1);
      await expect(dialog).toContainText(dialogSlotTime(setup.day, "09:15"));
      await expect(dialog).toContainText("Fulfilled");
      await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(
        0,
      );
      await expect(
        dialog.getByRole("button", { name: "Reschedule" }),
      ).toHaveCount(0);
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("An in-consultation appointment offers Cancel only", async () => {
      const dialog = await openDetails(page, 2);
      await expect(dialog).toContainText("In-Consultation");
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "Reschedule" }),
      ).toHaveCount(0);
    });
  });
});

test.describe("Cancel an appointment online", () => {
  test("cancels an appointment after the warning", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const setup = await portalSchedule(request);
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    const appointment = await bookForPatient(request, setup, 0, patient);
    await signInAsPortalPatient(page, request, phoneNumber);
    await page.goto("/patient/home");

    await test.step("The warning names the appointment, Cancel keeps it", async () => {
      const dialog = await openDetails(page, 0);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      const confirm = page.getByRole("alertdialog", { name: "Are you sure?" });
      await expect(confirm).toContainText("Warning");
      await expect(confirm).toContainText(
        `This will permanently cancel the appointment scheduled for ${dialogSlotTime(setup.day, "09:00")} with ${PORTAL_PRACTITIONER} at ${setup.facilityName} and cannot be undone`,
      );
      await confirm.getByRole("button", { name: "Cancel" }).click();
      await expect(confirm).toBeHidden();
      await expect(dialog).toContainText("Booked");
      expect(
        (await readAppointment(request, setup.facilityId, appointment.id))
          .status,
      ).toBe("booked");
    });

    await test.step("Confirm cancels the appointment", async () => {
      await appointmentDialog(page)
        .getByRole("button", { name: "Cancel" })
        .click();
      await page
        .getByRole("alertdialog", { name: "Are you sure?" })
        .getByRole("button", { name: "Confirm" })
        .click();
      await expectToast(page, "Appointment has been cancelled!");
      await expect(appointmentDialog(page)).toBeHidden();
      // Its start is ahead, so it stays under Scheduled.
      await expect(
        appointmentCards(page).locator('[data-slot="badge"]'),
      ).toHaveText("Cancelled");
    });

    await test.step("A cancelled appointment offers no actions", async () => {
      const dialog = await openDetails(page, 0);
      await expect(dialog).toContainText("Cancelled");
      await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(
        0,
      );
      await expect(
        dialog.getByRole("button", { name: "Reschedule" }),
      ).toHaveCount(0);
      expect(
        (await readAppointment(request, setup.facilityId, appointment.id))
          .status,
      ).toBe("cancelled");
      expect(
        await slotAllocated(request, setup.schedule, setup.slots[0].id),
      ).toBe(0);
    });
  });

  test("an in-consultation appointment cannot be cancelled online", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const setup = await portalSchedule(request);
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    const appointment = await bookForPatient(request, setup, 0, patient);
    await setAppointmentStatus(request, appointment.id, "in_consultation", {
      facilityId: setup.facilityId,
    });
    await signInAsPortalPatient(page, request, phoneNumber);
    await page.goto("/patient/home");

    const dialog = await openDetails(page, 0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page
      .getByRole("alertdialog", { name: "Are you sure?" })
      .getByRole("button", { name: "Confirm" })
      .click();
    await expectToast(page, "You cannot cancel an appointment In-Consultation");
    await expect(dialog).toContainText("In-Consultation");
    expect(
      (await readAppointment(request, setup.facilityId, appointment.id)).status,
    ).toBe("in_consultation");
  });
});

test.describe("Reschedule an appointment online", () => {
  test("moves the appointment to another slot of the practitioner", async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const setup = await portalSchedule(request);
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    const note = `Follow-up ${faker.lorem.words(3)}`;
    const original = await bookForPatient(request, setup, 0, patient, note);
    const { token } = await signInAsPortalPatient(page, request, phoneNumber);
    await page.goto("/patient/home");

    await test.step("Reschedule offers the other slots with the note", async () => {
      const dialog = await openDetails(page, 0);
      await dialog.getByRole("button", { name: "Reschedule" }).click();
      await expect(page).toHaveURL(new RegExp(`/reschedule/${original.id}$`));
      await expect(
        page.getByText(`Reschedule Appointment with ${PORTAL_PRACTITIONER}`),
      ).toBeVisible();
      await expect(
        page.getByPlaceholder("Enter a note for this appointment"),
      ).toHaveValue(note);
      await pickBookingDay(page, setup.day);
      await expect(portalSlot(page, "09:15")).toBeVisible();
      await expect(portalSlot(page, "09:00")).toHaveCount(0);
    });

    await test.step("Reschedule Appointment books the new slot", async () => {
      await portalSlot(page, "09:15").click();
      await page
        .getByRole("button", { name: "Reschedule Appointment" })
        .click();
      await expectToast(page, "Appointment has been cancelled!");
      await expectToast(page, "Appointment created successfully");
      await expect(
        page.getByRole("heading", {
          name: "Your appointment has been successfully booked!",
        }),
      ).toBeVisible();
      const detail = (label: string) =>
        page
          .getByRole("heading", { name: `${label}:`, exact: true })
          .locator("..");
      await expect(detail("Patient")).toContainText(patient.name);
      await expect(detail("Date")).toContainText(successDate(setup.day));
      await expect(detail("Time")).toContainText("09:15 AM");
    });

    await test.step("The old appointment stays listed as Cancelled", async () => {
      await page
        .getByRole("link", { name: "Appointments", exact: true })
        .click();
      const cards = appointmentCards(page);
      await expect(cards).toHaveCount(2);
      await expect(cards.nth(0)).toContainText("09:00 am");
      await expect(cards.nth(0).locator('[data-slot="badge"]')).toHaveText(
        "Cancelled",
      );
      await expect(cards.nth(1)).toContainText("09:15 am");
      await expect(cards.nth(1).locator('[data-slot="badge"]')).toHaveText(
        "Booked",
      );
    });

    await test.step("Staff see a cancelled and a new online booking", async () => {
      expect(
        (await readAppointment(request, setup.facilityId, original.id)).status,
      ).toBe("cancelled");
      const rebooked = (await portalAppointments(request, token)).find(
        (appointment) => appointment.id !== original.id,
      );
      expect(rebooked?.note).toBe(note);
      const context = await staffContext(browser, baseURL);
      try {
        const staff = await context.newPage();
        await staff.goto(
          `/facility/${setup.facilityId}/patient/${patient.id}/appointments/${rebooked!.id}`,
        );
        await expect(appointmentStatus(staff)).toHaveText("Booked");
        await expect(bookedBy(staff)).toContainText(
          `${patient.name} (Patient)`,
        );
      } finally {
        await context.close();
      }
    });
  });

  test("the success page names the practitioner after a reschedule", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      'Doctor/Nurse shows "-": the success page reads the practitioner stored by Book Appointment on the facility page (src/pages/PublicAppointments/Success.tsx:28, getUserFromLocalStorage), which a reschedule never stores.',
    );
    const setup = await portalSchedule(request);
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    await bookForPatient(request, setup, 0, patient);
    await signInAsPortalPatient(page, request, phoneNumber);
    await page.goto("/patient/home");

    const dialog = await openDetails(page, 0);
    await dialog.getByRole("button", { name: "Reschedule" }).click();
    await pickBookingDay(page, setup.day);
    await portalSlot(page, "09:15").click();
    await page.getByRole("button", { name: "Reschedule Appointment" }).click();
    await expect(
      page
        .getByRole("heading", { name: "Doctor/Nurse:", exact: true })
        .locator(".."),
    ).toContainText(PORTAL_PRACTITIONER);
    await expect(
      page.getByText(
        `${PORTAL_PRACTITIONER} will visit the patient at the scheduled time.`,
      ),
    ).toBeVisible();
  });
});

test.describe("Handle an appointment booked online", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("staff see who booked online and the patient's cancellation", async ({
    page,
    request,
  }) => {
    const setup = await portalSchedule(request);
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    const token = await patientToken(request, phoneNumber);
    const appointment = await bookAsPatient(
      request,
      token,
      setup.slots[0].id,
      patient.id,
    );
    const bookedOn = new Intl.DateTimeFormat("en-US", {
      timeZone: FACILITY_TIME_ZONE,
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(new Date(appointment.booked_on));

    await test.step("Booked by names the patient", async () => {
      await page.goto(
        `/facility/${setup.facilityId}/patient/${patient.id}/appointments/${appointment.id}`,
      );
      await expect(appointmentStatus(page)).toHaveText("Booked");
      await expect(bookedBy(page)).toContainText(`${patient.name} (Patient)`);
      await expect(bookedBy(page)).toContainText(`on ${bookedOn} at`);
      expect(
        await slotAllocated(request, setup.schedule, setup.slots[0].id),
      ).toBe(1);
    });

    await test.step("The patient's cancellation frees the place", async () => {
      await cancelAsPatient(request, token, appointment);
      await page.reload();
      await expect(appointmentStatus(page)).toHaveText("Cancelled");
      await expect(bookedBy(page)).toContainText(`${patient.name} (Patient)`);
      expect(
        await slotAllocated(request, setup.schedule, setup.slots[0].id),
      ).toBe(0);
    });
  });
});
