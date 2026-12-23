import { expect, test } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  availableSlotsCount,
  bookingSheet,
  checkInButton,
  choosePractitioner,
  createPractitioner,
  facilityDay,
  quickAction,
  readPatient,
  slotButton,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import { patientHomePath } from "tests/helper/patientHome";
import { createSchedule, getSlots } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Booking today, while a practitioner's session is running, from the Book
 * Appointment sheet, as Staff: the slots that have ended are left out and
 * the running one is marked Live.
 */

test.use({
  storageState: "tests/.auth/staff.json",
  timezoneId: FACILITY_TIME_ZONE,
});

const SLOT_MINUTES = 30;

/** Minutes since midnight now, in the facility's time zone. */
function facilityMinutesNow(): number {
  const [hours, minutes] = new Intl.DateTimeFormat("en-GB", {
    timeZone: FACILITY_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date())
    .split(":")
    .map(Number);
  return hours * 60 + minutes;
}

const asTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The start (minutes since midnight) of the slot running now. */
const runningSlotStart = () =>
  Math.floor(facilityMinutesNow() / SLOT_MINUTES) * SLOT_MINUTES;

/**
 * Waits for the next slot when the running one ends within two minutes, so
 * the slot the test reads as Live is still running when it is checked.
 */
async function awayFromSlotEnd() {
  const secondsLeft = () => {
    const now = new Date();
    const minutes = facilityMinutesNow();
    return (
      (runningSlotStart() + SLOT_MINUTES - minutes) * 60 - now.getSeconds()
    );
  };
  if (secondsLeft() < 120) {
    await expect
      .poll(secondsLeft, { timeout: 150_000, intervals: [5_000] })
      .toBeGreaterThan(SLOT_MINUTES * 60 - 120);
  }
}

test("today's running session lists only slots that have not ended, marks the running one Live, and books it", async ({
  page,
  request,
}) => {
  test.slow();
  const now = facilityMinutesNow();
  test.skip(
    now < 95 || now >= 23 * 60,
    "The session must start and end on today's date in the facility",
  );
  const facilityId = getFacilityId();
  const practitioner = await createPractitioner();
  // The session began an hour (and up to half an hour more) ago, and runs
  // for three hours, or until 23:30: at least two slots have ended.
  const sessionStart =
    Math.floor((facilityMinutesNow() - 60) / SLOT_MINUTES) * SLOT_MINUTES;
  const sessionEnd = Math.min(sessionStart + 180, 23 * 60 + 30);
  const today = facilityDay(0);
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day: today,
    start: asTime(sessionStart),
    end: asTime(sessionEnd),
    slotMinutes: SLOT_MINUTES,
    tokensPerSlot: 10,
  });
  expect(
    await getSlots(request, schedule, today, { scheduleId: schedule.id }),
  ).not.toHaveLength(0);
  const patientId = await createTestPatient("Book Live Slot");
  const patient = await readPatient(request, patientId);

  // With the setup done, make sure the running slot has two minutes left,
  // then read it once: the expected slots all come from this moment.
  await awayFromSlotEnd();
  const runningStart = runningSlotStart();
  const running = asTime(runningStart);
  const ended: string[] = [];
  for (let start = sessionStart; start < runningStart; start += SLOT_MINUTES)
    ended.push(asTime(start));
  const upcoming: string[] = [];
  for (
    let start = runningStart + SLOT_MINUTES;
    start < sessionEnd;
    start += SLOT_MINUTES
  )
    upcoming.push(asTime(start));
  expect(ended.length).toBeGreaterThanOrEqual(2);

  await page.goto(patientHomePath(facilityId, { id: patientId, ...patient }));
  await page.getByRole("button", { name: /Schedule Appointment$/ }).click();
  const sheet = bookingSheet(page);
  await expect(sheet).toBeVisible();
  await choosePractitioner(page, sheet, practitioner);

  await test.step("Today's slots leave out the ended ones and mark the running one Live", async () => {
    await expect(availableSlotsCount(sheet)).toHaveText(
      `${1 + upcoming.length} Available Time Slots`,
    );
    for (const time of ended) {
      await expect(slotButton(sheet, time)).toHaveCount(0);
    }
    await expect(slotButton(sheet, running)).toHaveAccessibleName(
      `${running} Live • 10 left`,
    );
    for (const time of upcoming) {
      await expect(slotButton(sheet, time)).toHaveAccessibleName(
        `${time} 10 left`,
      );
    }
    // Care selects the first slot left: the running one.
    await expect(slotButton(sheet, running)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  await test.step("Booking the running slot opens an appointment ready for check-in and consultation", async () => {
    await sheet
      .getByRole("button", { name: "Confirm Appointment", exact: true })
      .click();
    await expectToast(page, "Appointment created successfully");
    await expect(page).toHaveURL(
      new RegExp(
        `/facility/${facilityId}/patient/${patientId}/appointments/[0-9a-f-]{36}\\?showSuccess=true$`,
      ),
    );
    await expect(appointmentStatus(page)).toHaveText("Booked");
    await expect(checkInButton(page)).toBeVisible();
    await expect(quickAction(page, "Start Consultation")).toBeVisible();
  });
});
