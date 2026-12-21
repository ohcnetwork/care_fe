import { expect, test, type Page } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  IN_WINDOW_SESSION,
  appointmentStatus,
  createPractitioner,
  facilityDay,
  quickAction,
  readAppointment,
  retryEncounterCreateOnLock,
} from "tests/helper/appointments";
import { selectDepartment } from "tests/helper/departmentSelect";
import { newSignedInPage } from "tests/helper/roleUser";
import { createTestAppointment } from "tests/helper/scheduling";
import { expectToast, getCardByTitle } from "tests/helper/ui";

/**
 * Start Consultation on a booked appointment that already has a planned
 * encounter, as the appointment's doctor: Care opens that encounter instead
 * of the encounter form.
 */

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: FACILITY_TIME_ZONE,
});

const DEPARTMENT = "General Medicine";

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

/**
 * A session of today that has not ended: from the start of the running
 * half hour, for an hour. Late in the evening, tomorrow's first slot (which
 * Care treats the same way) instead.
 */
function todaySession() {
  const start = Math.floor(facilityMinutesNow() / 30) * 30;
  if (start + 60 > 23 * 60 + 30) {
    return {
      day: IN_WINDOW_SESSION.day(),
      start: IN_WINDOW_SESSION.start,
      end: IN_WINDOW_SESSION.end,
    };
  }
  return { day: facilityDay(0), start: asTime(start), end: asTime(start + 60) };
}

const encounterForm = (page: Page) =>
  page.getByRole("dialog", { name: "Initiate Patient Encounter" });

test("Start Consultation opens the appointment's planned encounter", async ({
  browser,
  request,
}) => {
  const doctor = await createPractitioner();
  const fixture = await createTestAppointment(request, {
    resourceId: doctor.id,
    ...todaySession(),
    slotMinutes: 30,
    patientNamePrefix: "Planned consultation",
  });
  const encounterUrl = (encounterId: string) =>
    new RegExp(
      `/facility/${fixture.facilityId}/patient/${fixture.patientId}/encounter/${encounterId}/updates`,
    );
  const { context, page } = await newSignedInPage(browser, doctor, {
    timezoneId: FACILITY_TIME_ZONE,
  });
  await retryEncounterCreateOnLock(page);
  try {
    let plannedId = "";

    await test.step("Create a planned encounter from the booked appointment", async () => {
      await page.goto(fixture.path);
      await expect(appointmentStatus(page)).toHaveText("Booked");
      await quickAction(page, "Create Planned Encounter").click();
      const form = encounterForm(page);
      await expect(
        form.getByRole("combobox", { name: "Status" }),
      ).toContainText("Planned");
      await form.getByRole("button", { name: /^Ambulatory/ }).click();
      await selectDepartment(page, form, DEPARTMENT, { multiple: true });
      await form.getByRole("button", { name: /^Create Encounter/ }).click();
      await expectToast(page, "Encounter created successfully");
      await expect(form).toBeHidden();
      const saved = await readAppointment(
        request,
        fixture.facilityId,
        fixture.appointment.id,
      );
      expect(saved.status).toBe("booked");
      expect(saved.associated_encounter?.status).toBe("planned");
      plannedId = saved.associated_encounter!.id;
    });

    await test.step("Start Consultation opens the planned encounter without the form", async () => {
      await quickAction(page, "Start Consultation").click();
      await expect(page).toHaveURL(encounterUrl(plannedId));
      await expect(encounterForm(page)).toHaveCount(0);
      await expect
        .poll(
          async () =>
            (
              await readAppointment(
                request,
                fixture.facilityId,
                fixture.appointment.id,
              )
            ).status,
        )
        .toBe("in_consultation");
      const saved = await readAppointment(
        request,
        fixture.facilityId,
        fixture.appointment.id,
      );
      expect(saved.associated_encounter?.id).toBe(plannedId);
    });

    await test.step("The appointment is In-Consultation with its planned encounter", async () => {
      await page.goto(fixture.path);
      await expect(appointmentStatus(page)).toHaveText("In-Consultation");
      const encounterCard = getCardByTitle(page, /^Encounter$/);
      await expect(
        encounterCard.getByText("Planned", { exact: true }),
      ).toBeVisible();
      await encounterCard
        .getByRole("button", { name: "View Encounter" })
        .click();
      await expect(page).toHaveURL(encounterUrl(plannedId));
    });
  } finally {
    await context.close();
  }
});
