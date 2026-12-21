import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { format, parseISO } from "date-fns";

import {
  FACILITY_TIME_ZONE,
  calendarDay,
  createPractitioner,
  facilityDay,
  readAppointment,
  readPatient,
  showMonth,
  slotButton,
} from "tests/helper/appointments";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import {
  adminApiHeaders,
  apiBaseUrl,
  createFacilityQuestionnaireViaApi,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { newSignedInPage } from "tests/helper/roleUser";
import { createSchedule } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A doctor books the patient's next visit with themself from an encounter,
 * through an Appointment form (a form with an appointment question).
 */

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: FACILITY_TIME_ZONE,
});

/** A column of the appointments board, by its heading. */
const boardColumn = (page: Page, name: string) =>
  page
    .getByRole("heading", { level: 2, name, exact: true })
    .locator(
      "xpath=ancestor::div[descendant::ul or descendant::p[normalize-space()='No appointments found']][1]",
    );

const boardCard = (column: Locator, patientName: string) =>
  column
    .getByRole("listitem")
    .filter({ has: column.page().getByRole("heading", { name: patientName }) });

test("books a slot from the encounter's Appointment form", async ({
  browser,
  request,
}) => {
  const facilityId = getFacilityId();
  // The doctor of the encounter, with a schedule of their own.
  const doctor = await createPractitioner();
  const day = facilityDay(2);
  const schedule = await createSchedule(request, {
    resourceId: doctor.id,
    day,
    start: "10:00",
    end: "11:00",
    slotMinutes: 15,
  });
  const patientId = await createTestPatient("Appointment form");
  const patient = await readPatient(request, patientId);
  const encounterId = await createTestEncounter(facilityId, patientId);
  const reason = `Review blood sugar ${faker.string.alphanumeric(6)}`;
  // The deployment's Appointment form: a facility form with one appointment
  // question. Care's built-in appointment form is not offered under Forms.
  const suffix = faker.string.alphanumeric(8);
  const form = await createFacilityQuestionnaireViaApi({
    facilityId,
    title: `Appointment ${suffix}`,
    slug: `appointment-${suffix.toLowerCase()}`,
    questions: [
      {
        id: faker.string.uuid(),
        link_id: "1",
        text: "Next appointment",
        type: "structured",
        structured_type: "appointment",
        required: true,
      },
    ],
  });
  const { context, page } = await newSignedInPage(browser, doctor, {
    timezoneId: FACILITY_TIME_ZONE,
  });
  try {
    await test.step("Open the Appointment form from the encounter's Forms", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
      );
      await page.getByRole("button", { name: "Forms", exact: true }).click();
      await page.locator("[cmdk-input]").fill(form.title);
      await page
        .getByRole("option")
        .filter({ has: page.getByText(form.title, { exact: true }) })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/encounter/${encounterId}/questionnaire/${form.id}\\b`),
      );
    });

    const question = questionBlock(page, "Next appointment");
    const slotSheet = page.getByRole("dialog", {
      name: "Select appointment slot",
    });

    await test.step("The practitioner is the doctor; add the reason and pick a slot", async () => {
      await expect(
        question.getByRole("combobox", { name: "Select Practitioner" }),
      ).toContainText(doctor.name);
      await question
        .getByRole("textbox", { name: "Reason for visit (Optional)" })
        .fill(reason);
      await question
        .getByRole("button", { name: "Select appointment slot" })
        .click();
      await expect(slotSheet).toBeVisible();
      await showMonth(slotSheet, day);
      await calendarDay(slotSheet, day).click();
      await slotButton(slotSheet, "10:30").click();
      await expect(slotButton(slotSheet, "10:30")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await slotSheet
        .getByRole("button", { name: "Submit", exact: true })
        .click();
      await expect(slotSheet).toBeHidden();
    });

    await test.step("The field shows the chosen date and time", async () => {
      await expect(
        question.getByRole("button", {
          name: `on ${format(parseISO(day), "dd MMM, yyyy")} between 10:30 AM & 10:45 AM`,
          exact: true,
        }),
      ).toBeVisible();
    });

    let appointmentId: string;

    await test.step("Save Changes submits the form and books the appointment", async () => {
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire submitted successfully");
      const appointments = await request.get(
        `${apiBaseUrl()}/api/v1/facility/${facilityId}/appointments/`,
        {
          headers: adminApiHeaders(),
          params: {
            patient: patientId,
            resource_type: "practitioner",
            resource_ids: doctor.id,
          },
        },
      );
      expect(appointments.ok()).toBe(true);
      const { results } = (await appointments.json()) as {
        results: { id: string }[];
      };
      expect(results).toHaveLength(1);
      appointmentId = results[0].id;
      const saved = await readAppointment(request, facilityId, appointmentId);
      expect(saved.status).toBe("booked");
      expect(saved.note).toContain(reason);
      expect(saved.token_slot.availability.schedule.id).toBe(schedule.id);
    });

    await test.step("The practitioner's board lists it as Booked", async () => {
      await page.goto(
        `/facility/${facilityId}/appointments?practitioners=${doctor.id}&date_from=${day}&date_to=${day}`,
      );
      await expect(
        boardCard(boardColumn(page, "Booked"), patient.name),
      ).toBeVisible();
    });
  } finally {
    await context.close();
  }
});
