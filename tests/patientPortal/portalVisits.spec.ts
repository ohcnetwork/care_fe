import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { format, parseISO } from "date-fns";

import {
  FACILITY_TIME_ZONE,
  createPractitioner,
  facilityDay,
  readAppointment,
} from "tests/helper/appointments";
import {
  createHealthcareService,
  createLocation,
} from "tests/helper/facilitySeed";
import {
  createPortalPatient,
  otpField,
  phoneField,
  signedOut,
  type PortalPatient,
} from "tests/helper/patientPortal";
import { apiRequest } from "tests/helper/roleUser";
import {
  PATIENT_TEST_OTP,
  bookAppointment,
  createSchedule,
  getSlots,
  randomPatientPhone,
  type SchedulableResource,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Appointments that staff book at the front desk, as the patient sees them
 * in the portal's Visits.
 */

test.use({ storageState: signedOut, timezoneId: FACILITY_TIME_ZONE });

interface StaffBooking {
  patient: PortalPatient;
  appointmentId: string;
  day: string;
  facilityName: string;
}

/**
 * Registers a patient with a new phone number and books them, as staff, on a
 * 09:00–09:15 slot of the resource two days ahead.
 */
async function bookAtFrontDesk(
  request: APIRequestContext,
  resource: SchedulableResource,
): Promise<StaffBooking> {
  const facilityId = getFacilityId();
  const day = facilityDay(2);
  const schedule = await createSchedule(request, {
    ...resource,
    facilityId,
    day,
    start: "09:00",
    end: "10:00",
  });
  const [slot] = await getSlots(request, schedule, day, {
    facilityId,
    scheduleId: schedule.id,
  });
  const patient = await createPortalPatient({
    phoneNumber: randomPatientPhone(),
  });
  const appointment = await bookAppointment(request, slot.id, patient.id, {
    facilityId,
  });
  const facility = await apiRequest<{ name: string }>(
    `/api/v1/facility/${facilityId}/`,
  );
  return {
    patient,
    appointmentId: appointment.id,
    day,
    facilityName: facility.name,
  };
}

/** Signs in to the portal with the phone number and the test code. */
async function signInToPortal(page: Page, phoneNumber: string) {
  await page.goto("/login?mode=patient");
  await phoneField(page).fill(phoneNumber);
  await page.getByRole("button", { name: "Send code", exact: true }).click();
  await otpField(page).fill(PATIENT_TEST_OTP);
  await page
    .getByRole("button", { name: "Verify & sign in", exact: true })
    .click();
  await expect(page).toHaveURL(/\/patient\/home$/);
}

/** Opens Visits; the Upcoming tab lists exactly one appointment. */
async function openUpcomingVisit(page: Page, name: string, day: string) {
  await page
    .locator('[data-slot="sidebar"]')
    .first()
    .getByRole("link", { name: "Visits" })
    .click();
  await expect(page).toHaveURL(/\/patient\/visits$/);
  await expect(page.getByRole("tab", { name: /Upcoming\s*1/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const card = page.getByRole("link", {
    name: `View Details: ${name}, ${format(parseISO(day), "dd MMMM yyyy")}, 09:00 am`,
    exact: true,
  });
  await expect(card).toBeVisible();
  return card;
}

const header = (page: Page) => page.getByRole("heading", { level: 1 });
const cancelButton = (page: Page) =>
  page.getByRole("button", { name: "Cancel Appointment", exact: true });
const rescheduleButton = (page: Page) =>
  page.getByRole("button", { name: "Reschedule", exact: true });

test.describe("Appointments booked by staff in the patient portal", () => {
  test("a doctor's appointment shows under Upcoming with the doctor, facility, date and time, and can be cancelled or rescheduled", async ({
    page,
    request,
  }) => {
    const doctor = await createPractitioner();
    const booking = await bookAtFrontDesk(request, {
      resourceType: "practitioner",
      resourceId: doctor.id,
    });

    await test.step("Sign in with the phone number: the patient is listed", async () => {
      await signInToPortal(page, booking.patient.phoneNumber);
      await expect(
        page.getByRole("button", {
          name: `Switch patient: ${booking.patient.name}`,
        }),
      ).toBeVisible();
    });

    const card = await openUpcomingVisit(page, doctor.name, booking.day);

    await test.step("The card shows the doctor, facility, date and time", async () => {
      await expect(card).toContainText(doctor.name);
      await expect(card).toContainText("Practitioner");
      await expect(card).toContainText(booking.facilityName);
      await expect(card).toContainText("09:00 AM – 09:15 AM");
      await expect(card).toContainText(format(parseISO(booking.day), "dd"));
      await expect(card).toContainText("Booked");
    });

    await test.step("Its page offers Cancel Appointment and Reschedule", async () => {
      await card.click();
      await expect(page).toHaveURL(
        new RegExp(`/patient/visits/${booking.appointmentId}$`),
      );
      await expect(header(page)).toContainText(doctor.name);
      await expect(
        page.getByText(
          `${format(parseISO(booking.day), "EEE, d MMM yyyy")} · ${booking.facilityName}`,
          { exact: true },
        ),
      ).toBeVisible();
      await expect(cancelButton(page)).toBeVisible();
      await expect(rescheduleButton(page)).toBeVisible();
    });
  });

  for (const kind of ["location", "healthcare service"] as const) {
    test(`a ${kind} appointment shows its name, can be cancelled, and offers no Reschedule`, async ({
      page,
      request,
    }) => {
      const facilityId = getFacilityId();
      const resource =
        kind === "location"
          ? await createLocation(request, facilityId)
          : await createHealthcareService(request, facilityId);
      const booking = await bookAtFrontDesk(request, {
        resourceType: kind === "location" ? "location" : "healthcare_service",
        resourceId: resource.id,
      });

      await signInToPortal(page, booking.patient.phoneNumber);
      const card = await openUpcomingVisit(page, resource.name, booking.day);

      await test.step(`The page shows the ${kind} and only Cancel Appointment`, async () => {
        await card.click();
        await expect(page).toHaveURL(
          new RegExp(`/patient/visits/${booking.appointmentId}$`),
        );
        await expect(header(page)).toContainText(resource.name);
        await expect(header(page)).toContainText("Booked");
        await expect(cancelButton(page)).toBeVisible();
        await expect(rescheduleButton(page)).toHaveCount(0);
      });

      await test.step("Cancelling it works", async () => {
        await cancelButton(page).click();
        const dialog = page.getByRole("alertdialog", {
          name: "Cancel this appointment?",
        });
        await expect(dialog).toContainText(resource.name);
        await dialog
          .getByRole("button", { name: "Yes, cancel", exact: true })
          .click();
        await expectToast(page, "Appointment has been cancelled!");
        await expect(header(page)).toContainText("Cancelled");
        await expect(cancelButton(page)).toHaveCount(0);
        expect(
          (await readAppointment(request, facilityId, booking.appointmentId))
            .status,
        ).toBe("cancelled");
      });
    });
  }
});
