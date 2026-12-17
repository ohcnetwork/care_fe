import { expect, test, type APIRequestContext } from "@playwright/test";

import type { TokenSlot } from "@/types/scheduling/schedule";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  bookedBy,
  facilityDay,
  slotAllocated,
} from "tests/helper/appointments";
import {
  bookAsPatient,
  cancelAsPatient,
  createPortalFacility,
  createPortalPatient,
  patientToken,
} from "tests/helper/patientPortal";
import {
  createSchedule,
  getSlots,
  randomPatientPhone,
  type CreatedSchedule,
} from "tests/helper/scheduling";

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
