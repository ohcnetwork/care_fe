import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  createPractitioner,
  facilityDay,
} from "tests/helper/appointments";
import { selectDepartment } from "tests/helper/departmentSelect";
import { createDepartment } from "tests/helper/facilitySeed";
import {
  adminApiHeaders,
  apiBaseUrl,
  createFacilityQuestionnaireViaApi,
} from "tests/helper/questionnaireV2";
import { PRACTITIONER_ROLES } from "tests/helper/referrals";
import { createRoleUser } from "tests/helper/roleUser";
import {
  closeEditTemplateSheet,
  openEditTemplateSheet,
  practitionerSchedulePath,
  showScheduleMonth,
} from "tests/helper/scheduleHome";
import { createSchedule } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { addCareTeamMember, careTeamMember } from "../referrals/referralUi";

/**
 * Changing a template's encounter defaults (department, care team, type of
 * encounter and form to open) in Edit Schedule Template, as Staff, on the
 * real backend.
 */

test.use({
  storageState: "tests/.auth/staff.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/**
 * An active encounter form of the facility, as the Form to open. The backend
 * shares a facility form with the facility's root organization, where the
 * staff user works.
 */
async function createEncounterForm(facilityId: string, title: string) {
  return createFacilityQuestionnaireViaApi({
    facilityId,
    title,
    slug: `schedule-form-${faker.string.alphanumeric(10).toLowerCase()}`,
  });
}

async function readSchedule(
  request: APIRequestContext,
  facilityId: string,
  scheduleId: string,
) {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/facility/${facilityId}/schedule/${scheduleId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as {
    encounter_type: string | null;
    questionnaire_id: string | null;
    organizations: { id: string }[];
    care_team: { member: { id: string }; role: { code: string } }[];
  };
}

const encounterType = (sheet: Locator) =>
  sheet.getByRole("combobox", { name: "Type of Encounter" });

const formToOpen = (sheet: Locator) =>
  sheet.getByRole("combobox", { name: "Form to open" });

/** The remove button of a selected department: present while it is selected. */
const removeDepartment = (sheet: Locator, name: string) =>
  sheet.getByRole("button", { name: `Remove ${name}`, exact: true });

const careTeam = (sheet: Locator) =>
  sheet.getByRole("group", { name: "Care Team", exact: true });

async function chooseEncounterType(page: Page, sheet: Locator, type: string) {
  await encounterType(sheet).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await expect(encounterType(sheet)).toHaveText(type);
}

test("changes a template's department, care team, type of encounter and form, and clears the type", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();
  const suffix = faker.string.alphanumeric(8);
  const [oldDepartment, newDepartment] = [
    await createDepartment(request, facilityId, {
      name: `Old clinic ${suffix}`,
    }),
    await createDepartment(request, facilityId, {
      name: `New clinic ${suffix}`,
    }),
  ];
  const [oldMember, newMember] = [
    await createRoleUser({ role: "Doctor", lastName: `Oldteam${suffix}` }),
    await createRoleUser({ role: "Doctor", lastName: `Newteam${suffix}` }),
  ];
  const nameOf = (user: { firstName: string; lastName: string }) =>
    `${user.firstName} ${user.lastName}`;
  const oldForm = await createEncounterForm(facilityId, `Old intake ${suffix}`);
  const newForm = await createEncounterForm(facilityId, `New intake ${suffix}`);
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day: facilityDay(1),
    until: facilityDay(3),
    name: `Encounter defaults ${suffix}`,
    encounterDefaults: {
      encounter_type: "amb",
      organizations: [oldDepartment.id],
      care_team: [
        { user_id: oldMember.id, role: PRACTITIONER_ROLES.cardiologist },
      ],
      questionnaire_id: oldForm.id,
    },
  });

  await page.goto(practitionerSchedulePath(facilityId, practitioner.username));
  await showScheduleMonth(page, schedule.day);
  let sheet = await openEditTemplateSheet(page, schedule.name);

  await test.step("The sheet shows the saved encounter defaults", async () => {
    await expect(
      sheet.getByText("Encounter defaults", { exact: true }),
    ).toBeVisible();
    await expect(removeDepartment(sheet, oldDepartment.name)).toBeVisible();
    await expect(
      careTeamMember(careTeam(sheet), nameOf(oldMember)),
    ).toContainText("Cardiologist");
    await expect(encounterType(sheet)).toHaveText("Ambulatory");
    await expect(formToOpen(sheet)).toHaveText(oldForm.title);
  });

  await test.step("Change the department, care team, type and form, and save", async () => {
    await removeDepartment(sheet, oldDepartment.name).click();
    await expect(removeDepartment(sheet, oldDepartment.name)).toHaveCount(0);
    await selectDepartment(page, sheet, newDepartment.name, { multiple: true });
    await expect(removeDepartment(sheet, newDepartment.name)).toBeVisible();

    await careTeam(sheet)
      .getByRole("button", {
        name: `Remove ${nameOf(oldMember)} from the default care team`,
      })
      .click();
    await addCareTeamMember(page, careTeam(sheet), {
      username: newMember.username,
      role: "Medical practitioner",
    });
    await expect(
      careTeamMember(careTeam(sheet), nameOf(oldMember)),
    ).toHaveCount(0);

    await chooseEncounterType(page, sheet, "Virtual");

    await formToOpen(sheet).click();
    await page
      .getByRole("combobox", { name: "Search Forms" })
      .fill(newForm.title);
    await page.getByRole("option", { name: newForm.title }).click();
    await expect(formToOpen(sheet)).toHaveText(newForm.title);

    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expectToast(page, "Schedule template updated successfully");
  });

  await test.step("The sheet reopens with the new values", async () => {
    await closeEditTemplateSheet(page);
    sheet = await openEditTemplateSheet(page, schedule.name);
    await expect(removeDepartment(sheet, newDepartment.name)).toBeVisible();
    await expect(removeDepartment(sheet, oldDepartment.name)).toHaveCount(0);
    await expect(
      careTeamMember(careTeam(sheet), nameOf(newMember)),
    ).toContainText("Medical practitioner");
    await expect(
      careTeamMember(careTeam(sheet), nameOf(oldMember)),
    ).toHaveCount(0);
    await expect(encounterType(sheet)).toHaveText("Virtual");
    await expect(formToOpen(sheet)).toHaveText(newForm.title);
    const saved = await readSchedule(request, facilityId, schedule.id);
    expect(saved.encounter_type).toBe("vr");
    expect(saved.questionnaire_id).toBe(newForm.id);
    expect(saved.organizations.map(({ id }) => id)).toEqual([newDepartment.id]);
    expect(
      saved.care_team.map(({ member, role }) => [member.id, role.code]),
    ).toEqual([[newMember.id, PRACTITIONER_ROLES.medicalPractitioner.code]]);
  });

  await test.step("Not Specified clears the type of encounter", async () => {
    await chooseEncounterType(page, sheet, "Not Specified");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expectToast(page, "Schedule template updated successfully");
    await closeEditTemplateSheet(page);
    sheet = await openEditTemplateSheet(page, schedule.name);
    await expect(encounterType(sheet)).toHaveText("Not Specified");
    const saved = await readSchedule(request, facilityId, schedule.id);
    expect(saved.encounter_type).toBeNull();
    // The other defaults stay as they were.
    expect(saved.questionnaire_id).toBe(newForm.id);
    expect(saved.organizations.map(({ id }) => id)).toEqual([newDepartment.id]);
  });
});
