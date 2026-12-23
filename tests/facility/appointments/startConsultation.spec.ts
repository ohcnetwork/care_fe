import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

import type { ScheduleEncounterDefaultsRequest } from "@/types/scheduling/schedule";

import {
  FACILITY_TIME_ZONE,
  IN_WINDOW_SESSION,
  appointmentStatus,
  createPractitioner,
  quickAction,
  readAppointment,
  retryEncounterCreateOnLock,
} from "tests/helper/appointments";
import {
  departmentCards,
  selectDepartment,
} from "tests/helper/departmentSelect";
import {
  KITCHEN_SINK_INSTANCE_SLUG,
  adminApiHeaders,
  apiBaseUrl,
  getQuestionnaireIdBySlug,
} from "tests/helper/questionnaireV2";
import {
  createRoleUser,
  facilityOrganizationIdByName,
} from "tests/helper/roleUser";
import { createTestAppointment } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

/**
 * Starting the consultation of an appointment, or creating its planned
 * encounter, from Appointment Details.
 * Docs: flows/scheduling/appointment/start-consultation.mdx. The schedule's
 * encounter defaults come from create-schedule-template.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test.beforeEach(async ({ page }) => {
  await retryEncounterCreateOnLock(page);
});

const DEPARTMENT = "General Medicine";

/** A SNOMED practitioner role, as the care team takes it. */
const ACUPUNCTURIST = {
  system: "http://snomed.info/sct",
  code: "450044741000087104",
  display: "Acupuncturist",
};

/** A booked appointment in a slot that starts within a day from now. */
async function consultationAppointment(
  request: APIRequestContext,
  encounterDefaults: ScheduleEncounterDefaultsRequest = {},
) {
  const practitioner = await createPractitioner();
  const booked = await createTestAppointment(request, {
    resourceId: practitioner.id,
    day: IN_WINDOW_SESSION.day(),
    start: IN_WINDOW_SESSION.start,
    end: IN_WINDOW_SESSION.end,
    patientNamePrefix: "Start consultation",
    encounterDefaults,
  });
  return {
    ...booked,
    read: () =>
      readAppointment(request, booked.facilityId, booked.appointment.id),
  };
}

const encounterForm = (page: Page) =>
  page.getByRole("dialog", { name: "Initiate Patient Encounter" });

const encounterPath = (facilityId: string, patientId: string) =>
  new RegExp(
    `/facility/${facilityId}/patient/${patientId}/encounter/([0-9a-f-]{36})/updates`,
  );

async function readEncounter(request: APIRequestContext, encounterId: string) {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/encounter/${encounterId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok()).toBe(true);
  return (await response.json()) as {
    status: string;
    encounter_class: string;
    organizations: { name: string }[];
    care_team: { member: { id: string }; role: { code: string } }[];
  };
}

test("starts a consultation with the schedule's departments and care team", async ({
  page,
  request,
}) => {
  const member = await createRoleUser({ role: "Doctor" });
  const memberName = `${member.firstName} ${member.lastName}`;
  const fixture = await consultationAppointment(request, {
    organizations: [await facilityOrganizationIdByName(DEPARTMENT)],
    care_team: [{ user_id: member.id, role: ACUPUNCTURIST }],
  });
  await page.goto(fixture.path);
  await expect(appointmentStatus(page)).toHaveText("Booked");

  // The defaults have no encounter type, so the form opens.
  await page.keyboard.press("1");
  const form = encounterForm(page);
  await expect(form).toBeVisible();
  await expect(form.getByRole("combobox", { name: "Status" })).toContainText(
    "In Progress",
  );
  await expect(departmentCards(form)).toHaveCount(1);
  await expect(departmentCards(form)).toContainText(DEPARTMENT);
  await expect(form.getByRole("group", { name: "Care Team" })).toContainText(
    `${memberName}${ACUPUNCTURIST.display}`,
  );
  await form.getByRole("button", { name: /^Ambulatory/ }).click();
  await form.getByRole("button", { name: /^Create Encounter/ }).click();

  await expect(page).toHaveURL(
    encounterPath(fixture.facilityId, fixture.patientId),
  );
  const encounterId = encounterPath(fixture.facilityId, fixture.patientId).exec(
    page.url(),
  )![1];

  await test.step("The encounter has the schedule's department and care team", async () => {
    await expect(
      page.getByRole("button", { name: "Status History: In Progress" }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Manage Care Team" }),
    ).toContainText(memberName);
    await expect(
      page.getByRole("region", { name: "Manage Care Team" }),
    ).toContainText(ACUPUNCTURIST.display);
    await expect(
      page.getByRole("region", { name: "Departments and Teams" }),
    ).toContainText(DEPARTMENT);
  });

  await test.step("The appointment is in consultation, with its encounter", async () => {
    await expect
      .poll(async () => (await fixture.read()).status)
      .toBe("in_consultation");
    expect((await fixture.read()).associated_encounter?.id).toBe(encounterId);
    await page.goto(fixture.path);
    await expect(appointmentStatus(page)).toHaveText("In-Consultation");
    await expect(quickAction(page, "Start Consultation")).toHaveCount(0);
    await page.getByRole("button", { name: "View Encounter" }).click();
    await expect(page).toHaveURL(
      encounterPath(fixture.facilityId, fixture.patientId),
    );
    expect(page.url()).toContain(encounterId);
  });
});

test("creates a planned encounter without starting the consultation", async ({
  page,
  request,
}) => {
  const fixture = await consultationAppointment(request);
  const form = encounterForm(page);

  await test.step("Open the booked appointment", async () => {
    await page.goto(fixture.path);
    await expect(appointmentStatus(page)).toHaveText("Booked");
  });

  await test.step("Create a planned encounter from the appointment", async () => {
    await quickAction(page, "Create Planned Encounter").click();
    await expect(form.getByRole("combobox", { name: "Status" })).toContainText(
      "Planned",
    );
    await form.getByRole("button", { name: /^Ambulatory/ }).click();
    await selectDepartment(page, form, DEPARTMENT, { multiple: true });
    await form.getByRole("button", { name: /^Create Encounter/ }).click();
  });

  await test.step("The appointment stays booked, with a planned encounter", async () => {
    await expectToast(page, "Encounter created successfully");
    await expect(form).toBeHidden();
    // Care stays on Appointment Details; the appointment keeps its status.
    await expect(page).toHaveURL(new RegExp(`${fixture.appointment.id}$`));
    await expect(appointmentStatus(page)).toHaveText("Booked");
    await expect(quickAction(page, "Create Planned Encounter")).toHaveCount(0);
    await expect(quickAction(page, "Start Consultation")).toBeVisible();
    const saved = await fixture.read();
    expect(saved.status).toBe("booked");
    expect(saved.associated_encounter?.status).toBe("planned");
  });

  await test.step("The planned encounter offers Start Encounter", async () => {
    // The planned encounter's appointment bar offers Start Encounter.
    await page.getByRole("button", { name: "View Encounter" }).click();
    await expect(page).toHaveURL(
      encounterPath(fixture.facilityId, fixture.patientId),
    );
    const actions = page.getByRole("group", { name: "Encounter Actions" });
    await expect(
      actions.getByRole("button", { name: "Start Encounter", exact: true }),
    ).toBeVisible();
    await expect(
      actions.getByRole("button", { name: "More Actions" }),
    ).toHaveCount(0);
  });
});

test("a schedule with an encounter type and a department starts without the form", async ({
  page,
  request,
}) => {
  const fixture = await consultationAppointment(request, {
    encounter_type: "amb",
    organizations: [await facilityOrganizationIdByName(DEPARTMENT)],
  });

  await test.step("Start the consultation", async () => {
    await page.goto(fixture.path);
    await expect(appointmentStatus(page)).toHaveText("Booked");

    await quickAction(page, "Start Consultation").click();
  });

  await test.step("The encounter starts in progress with the department, without the form", async () => {
    await expect(page).toHaveURL(
      encounterPath(fixture.facilityId, fixture.patientId),
    );
    await expect(encounterForm(page)).toHaveCount(0);
    const encounterId = encounterPath(
      fixture.facilityId,
      fixture.patientId,
    ).exec(page.url())![1];
    await expect
      .poll(async () => (await fixture.read()).status)
      .toBe("in_consultation");
    expect((await fixture.read()).associated_encounter?.id).toBe(encounterId);
    const encounter = await readEncounter(request, encounterId);
    expect(encounter).toMatchObject({
      status: "in_progress",
      encounter_class: "amb",
    });
    expect(encounter.organizations.map(({ name }) => name)).toEqual([
      DEPARTMENT,
    ]);
  });
});

test("a schedule's Form to open opens right after the encounter is created", async ({
  page,
  request,
}) => {
  // Encounter defaults have a fourth field the docs do not list yet.
  const questionnaireId = await getQuestionnaireIdBySlug(
    KITCHEN_SINK_INSTANCE_SLUG,
  );
  const fixture = await consultationAppointment(request, {
    encounter_type: "amb",
    organizations: [await facilityOrganizationIdByName(DEPARTMENT)],
    questionnaire_id: questionnaireId,
  });

  await test.step("Start the consultation", async () => {
    await page.goto(fixture.path);
    await expect(appointmentStatus(page)).toHaveText("Booked");

    await quickAction(page, "Start Consultation").click();
  });

  await test.step("The schedule's form opens and the appointment is in consultation", async () => {
    await expect(page).toHaveURL(
      new RegExp(
        `/patient/${fixture.patientId}/encounter/[0-9a-f-]{36}/questionnaire/${questionnaireId}$`,
      ),
    );
    await expect(
      page.getByRole("heading", { name: "E2E Kitchen Sink (Instance)" }),
    ).toBeVisible();
    await expect
      .poll(async () => (await fixture.read()).status)
      .toBe("in_consultation");
  });
});

test.describe("Staff", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  test("staff cannot create the encounter, and the appointment stays booked", async ({
    page,
    request,
  }) => {
    const fixture = await consultationAppointment(request);
    const form = encounterForm(page);

    await test.step("Open the booked appointment", async () => {
      await page.goto(fixture.path);
      await expect(appointmentStatus(page)).toHaveText("Booked");
    });

    await test.step("Try to create the encounter", async () => {
      // Care shows Start Consultation without checking Can Create encounter.
      await quickAction(page, "Start Consultation").click();
      await form.getByRole("button", { name: /^Ambulatory/ }).click();
      await selectDepartment(page, form, DEPARTMENT, { multiple: true });
      await form.getByRole("button", { name: /^Create Encounter/ }).click();
    });

    await test.step("Care refuses the encounter and the appointment stays booked", async () => {
      await expectToast(page, "You do not have permission to create encounter");
      await expect(form).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${fixture.appointment.id}$`));
      const saved = await fixture.read();
      expect(saved.status).toBe("booked");
      // The API sends an empty object when no encounter is linked.
      expect(saved.associated_encounter?.id).toBeUndefined();
    });
  });
});
