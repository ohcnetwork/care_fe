import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  departmentCards,
  departmentTrigger,
  selectDepartment as selectFormDepartment,
} from "tests/helper/departmentSelect";
import { createDepartment } from "tests/helper/facilitySeed";
import { clearSelectedMultiFilter } from "tests/helper/multiFilter";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  createReferralAvailabilityFixture,
  createReferralForm,
  PRACTITIONER_ROLES,
  retireQuestionnaire,
  sendReferral,
  updateReferralAvailability,
} from "tests/helper/referrals";
import { createRoleUser } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  addCareTeamMember,
  applyReferralFilter,
  assignedTo,
  careTeamMember,
  departmentReferralsUrl,
  referralRow,
  selectReferralDepartment,
} from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

const settingsUrl = (facilityId: string) =>
  `/facility/${facilityId}/settings/referrals`;

/** The settings row of an availability, named by its heading. */
function availabilityRow(page: Page, name: string): Locator {
  return page.getByRole("listitem").filter({
    has: page.getByRole("heading", { name, exact: true }),
  });
}

/** Adds a form to the availability sheet as a request or response form. */
async function addForm(
  page: Page,
  sheet: Locator,
  title: string,
  type: "Request form" | "Response form",
) {
  await sheet.getByRole("combobox", { name: "Form type", exact: true }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await sheet
    .getByRole("combobox", { name: "Search active forms", exact: true })
    .click();
  await page.getByPlaceholder("Search option...", { exact: true }).fill(title);
  await page.getByRole("option", { name: title, exact: true }).click();
}

/** A form row in the availability sheet. */
function formRow(sheet: Locator, title: string): Locator {
  return sheet
    .getByRole("listitem")
    .filter({ has: sheet.page().getByText(title, { exact: true }) });
}

/** Opens a department's availabilities and searches for one. */
async function openDepartmentSettings(
  page: Page,
  facilityId: string,
  departmentName: string,
  search?: string,
) {
  await page.goto(settingsUrl(facilityId));
  await selectReferralDepartment(page, departmentName);
  if (search) {
    await page
      .getByRole("textbox", {
        name: "Search referral availability",
        exact: true,
      })
      .fill(search);
  }
}

async function departmentMember(
  departmentId: string,
  firstName: string,
): Promise<{ username: string; name: string; id: string }> {
  const lastName = faker.string.alpha(8);
  const user = await createRoleUser({
    role: "Doctor",
    facilityOrganizationId: departmentId,
    firstName,
    lastName,
  });
  return {
    username: user.username,
    name: `${firstName} ${lastName}`,
    id: user.id,
  };
}

test.describe("Referral availability settings", () => {
  test("validates and creates a restricted destination with a care team", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const suffix = faker.string.alphanumeric(8);
    const department = await createDepartment(request, facilityId, {
      name: `Cardiology ${suffix}`,
    });
    const member = await departmentMember(department.id, "Carey");
    const requestForm = await createReferralForm(request, {
      title: `Cardiology intake ${suffix}`,
      label: "Reason for review",
    });
    const responseForm = await createReferralForm(request, {
      title: `Cardiology reply ${suffix}`,
      label: "Recommendation",
    });
    const name = `Cardiology clinic ${suffix}`;
    await openDepartmentSettings(page, facilityId, department.name);
    await page
      .getByRole("button", { name: "Add referral availability", exact: true })
      .click();
    const sheet = page.getByRole("dialog", {
      name: "Add referral availability",
      exact: true,
    });
    const submit = sheet.getByRole("button", {
      name: "Add referral availability",
      exact: true,
    });

    await test.step("A name is required", async () => {
      await submit.click();
      await expect(
        sheet.getByText("This field is required", { exact: true }),
      ).toBeVisible();
      await expect(sheet).toBeVisible();
      await sheet
        .getByRole("textbox", { name: "Name", exact: true })
        .fill(name);
      await expect(
        sheet.getByRole("combobox", { name: "Status", exact: true }),
      ).toContainText("Draft");
      await expect(
        sheet.getByRole("switch", {
          name: "Accept referrals from other facilities",
          exact: true,
        }),
      ).not.toBeChecked();
    });

    await test.step("Request and response forms are labelled by their type", async () => {
      await addForm(page, sheet, requestForm.title, "Request form");
      await addForm(page, sheet, responseForm.title, "Response form");
      await expect(formRow(sheet, requestForm.title)).toContainText(
        "Request form",
      );
      await expect(formRow(sheet, responseForm.title)).toContainText(
        "Response form",
      );
    });

    await test.step("The default care team takes a member once", async () => {
      await expect(
        sheet.getByRole("button", { name: "Add", exact: true }),
      ).toBeDisabled();
      await addCareTeamMember(page, sheet, {
        username: member.username,
        role: PRACTITIONER_ROLES.cardiologist.display,
      });
      await expect(careTeamMember(sheet, member.name)).toContainText(
        "Cardiologist",
      );
      await addCareTeamMember(page, sheet, {
        username: member.username,
        role: PRACTITIONER_ROLES.medicalPractitioner.display,
      });
      await expectToast(page, "Member already added");
      await expect(careTeamMember(sheet, member.name)).toHaveCount(1);
      await expect(careTeamMember(sheet, member.name)).toContainText(
        "Cardiologist",
      );
    });

    await test.step("Save a restricted draft destination", async () => {
      const created = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            "/api/v1/referral_availability/" &&
          response.request().method() === "POST",
      );
      await submit.click();
      const response = await created;
      expect(response.ok()).toBeTruthy();
      const { id } = (await response.json()) as { id: string };
      await expect(sheet).toBeHidden();
      await expectAndDismissToast(page, "Referral availability created");
      await page
        .getByRole("textbox", {
          name: "Search referral availability",
          exact: true,
        })
        .fill(name);
      const row = availabilityRow(page, name);
      await expect(row).toContainText("Draft");
      await expect(row).toContainText("Consultation");
      await expect(row).toContainText("Restricted destination");
      await expect(row).not.toContainText("Public destination");
      const saved = await request.get(
        `${apiBaseUrl()}/api/v1/referral_availability/${id}/`,
        { headers: adminApiHeaders() },
      );
      expect(saved.ok()).toBeTruthy();
      expect(await saved.json()).toMatchObject({
        name,
        status: "draft",
        is_public: false,
        entity_type: "internal_organization",
        internal_organization: department.id,
        care_team: [
          {
            member: { id: member.id },
            role: { code: PRACTITIONER_ROLES.cardiologist.code },
          },
        ],
        questionnaires: expect.arrayContaining([
          expect.objectContaining({
            id: requestForm.id,
            questionnaire_type: "request",
          }),
          expect.objectContaining({
            id: responseForm.id,
            questionnaire_type: "response",
          }),
        ]),
      });
    });
  });

  test("copies the default care team only to referrals sent after a change", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Nephrology ${faker.string.alphanumeric(8)}`,
    });
    const first = await departmentMember(department.id, "Firstteam");
    const second = await departmentMember(department.id, "Secondteam");
    const availability = await createReferralAvailabilityFixture(request, {
      destinationDepartmentId: department.id,
      careTeam: [{ userId: first.id, role: PRACTITIONER_ROLES.cardiologist }],
    });
    const before = await sendReferral(request, availability, {
      title: `Before the change ${availability.suffix}`,
    });

    await test.step("A new referral is assigned to the default care team", async () => {
      await page.goto(before.path);
      const assignee = assignedTo(page).getByRole("listitem");
      await expect(assignee).toHaveCount(1);
      await expect(assignee).toContainText(first.name);
      await expect(assignee).toContainText("Cardiologist");
    });

    await test.step("Replace the team member in the availability", async () => {
      await openDepartmentSettings(
        page,
        facilityId,
        department.name,
        availability.availabilityName,
      );
      await page
        .getByRole("button", {
          name: `Edit ${availability.availabilityName}`,
          exact: true,
        })
        .click();
      const sheet = page.getByRole("dialog", {
        name: "Edit referral availability",
        exact: true,
      });
      await expect(careTeamMember(sheet, first.name)).toContainText(
        "Cardiologist",
      );
      await sheet
        .getByRole("button", {
          name: `Remove ${first.name} from the default care team`,
          exact: true,
        })
        .click();
      await addCareTeamMember(page, sheet, {
        username: second.username,
        role: PRACTITIONER_ROLES.medicalPractitioner.display,
      });
      await sheet
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expect(sheet).toBeHidden();
      await expectAndDismissToast(page, "Referral availability updated");
    });

    await test.step("The earlier referral keeps its team; a new one gets the new team", async () => {
      await page.goto(before.path);
      await expect(assignedTo(page)).toContainText(first.name);
      await expect(assignedTo(page)).not.toContainText(second.name);
      const after = await sendReferral(request, availability, {
        title: `After the change ${availability.suffix}`,
      });
      await page.goto(after.path);
      const assignee = assignedTo(page).getByRole("listitem");
      await expect(assignee).toHaveCount(1);
      await expect(assignee).toContainText(second.name);
      await expect(assignee).toContainText("Medical practitioner");
      await page.goto(departmentReferralsUrl(facilityId, department.id));
      await expect(referralRow(page, before.title)).toContainText(first.name);
      await expect(referralRow(page, after.title)).toContainText(second.name);
    });
  });

  test("edits, filters and deletes an availability", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Oncology ${faker.string.alphanumeric(8)}`,
    });
    const active = await createReferralAvailabilityFixture(request, {
      destinationDepartmentId: department.id,
    });
    const inactive = await createReferralAvailabilityFixture(request, {
      destinationDepartmentId: department.id,
    });
    await updateReferralAvailability(request, inactive.availabilityId, {
      status: "inactive",
    });
    const replacement = await createReferralForm(request, {
      title: `Replacement intake ${active.suffix}`,
      label: "Replacement reason",
    });
    const description = `Weekday clinic ${active.suffix}`;
    const sheet = page.getByRole("dialog", {
      name: "Edit referral availability",
      exact: true,
    });
    const openEdit = async () => {
      await page
        .getByRole("button", {
          name: `Edit ${active.availabilityName}`,
          exact: true,
        })
        .click();
      await expect(
        sheet.getByRole("textbox", { name: "Name", exact: true }),
      ).toHaveValue(active.availabilityName);
    };
    await openDepartmentSettings(page, facilityId, department.name);

    await test.step("The status filter lists only inactive destinations", async () => {
      await expect(
        availabilityRow(page, active.availabilityName),
      ).toContainText("Active");
      await expect(
        availabilityRow(page, inactive.availabilityName),
      ).toContainText("Inactive");
      await applyReferralFilter(page, /^Status\b/, "Inactive");
      await expect(
        availabilityRow(page, inactive.availabilityName),
      ).toBeVisible();
      await expect(availabilityRow(page, active.availabilityName)).toHaveCount(
        0,
      );
      await clearSelectedMultiFilter(page, /^Status$/);
      await expect(
        availabilityRow(page, active.availabilityName),
      ).toBeVisible();
    });

    await test.step("Edit keeps the referral type fixed and saves", async () => {
      await openEdit();
      await expect(
        sheet.getByRole("combobox", { name: "Referral type", exact: true }),
      ).toBeDisabled();
      await expect(
        sheet.getByRole("combobox", { name: "Status", exact: true }),
      ).toContainText("Active");
      await sheet
        .getByRole("textbox", { name: "Description", exact: true })
        .fill(description);
      await sheet
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expect(sheet).toBeHidden();
      await expectAndDismissToast(page, "Referral availability updated");
      await expect(
        availabilityRow(page, active.availabilityName),
      ).toContainText(description);
    });

    await test.step("A retired form must be replaced before saving form changes", async () => {
      await retireQuestionnaire(request, active.requestForms[0].id);
      await page.reload();
      await selectReferralDepartment(page, department.name);
      await openEdit();
      const retired = formRow(sheet, active.requestForms[0].title);
      await expect(retired).toContainText("Request form");
      await expect(retired).toContainText("Inactive form");
      await addForm(page, sheet, replacement.title, "Request form");
      await sheet
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expect(
        sheet.getByText(
          "Remove inactive forms or replace them with active forms before saving.",
          { exact: true },
        ),
      ).toBeVisible();
      await sheet
        .getByRole("button", {
          name: `Remove ${active.requestForms[0].title}`,
          exact: true,
        })
        .click();
      await sheet
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expect(sheet).toBeHidden();
      await expectAndDismissToast(page, "Referral availability updated");
      await openEdit();
      await expect(formRow(sheet, replacement.title)).toContainText(
        "Request form",
      );
      await expect(formRow(sheet, active.requestForms[0].title)).toHaveCount(0);
      await expect(
        sheet.getByText("Inactive form", { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Delete the destination from its sheet", async () => {
      await sheet
        .getByRole("button", { name: "Delete availability", exact: true })
        .click();
      const confirmation = page.getByRole("dialog", {
        name: "Delete availability",
        exact: true,
      });
      await expect(confirmation).toContainText(
        `Delete ${active.availabilityName}? It will no longer be available for new referrals. Existing referrals will be kept.`,
      );
      await confirmation
        .getByRole("button", { name: "Delete availability", exact: true })
        .click();
      await expectAndDismissToast(page, "Referral availability deleted");
      await expect(confirmation).toBeHidden();
      await expect(sheet).toBeHidden();
      await expect(availabilityRow(page, active.availabilityName)).toHaveCount(
        0,
      );
      await expect(
        availabilityRow(page, inactive.availabilityName),
      ).toBeVisible();
    });
  });

  test("chooses a facility or department destination from the facility list", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const suffix = faker.string.alphanumeric(8);
    const department = await createDepartment(request, facilityId, {
      name: `Dermatology ${suffix}`,
    });
    const member = await departmentMember(department.id, "Levelteam");
    const departmentDestination = `Dermatology clinic ${suffix}`;
    const facilityDestination = `Facility clinic ${suffix}`;
    const sheet = page.getByRole("dialog", {
      name: "Add referral availability",
      exact: true,
    });
    const submit = sheet.getByRole("button", {
      name: "Add referral availability",
      exact: true,
    });
    const careTeam = sheet.getByRole("group", {
      name: "Default care team",
      exact: true,
    });
    const memberPicker = careTeam.getByRole("combobox", {
      name: "Select Member",
      exact: true,
    });
    const openAddSheet = () =>
      page
        .getByRole("button", { name: "Add referral availability", exact: true })
        .click();
    const waitForCreate = () =>
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            "/api/v1/referral_availability/" &&
          response.request().method() === "POST",
      );
    await page.goto(settingsUrl(facilityId));
    await openAddSheet();

    await test.step("Changing the destination level clears the care team", async () => {
      await expect(
        sheet.getByRole("radio", { name: "Facility", exact: true }),
      ).toBeChecked();
      await expect(departmentTrigger(sheet)).toBeHidden();
      await addCareTeamMember(page, careTeam, {
        username: member.username,
        role: PRACTITIONER_ROLES.cardiologist.display,
      });
      await expect(careTeamMember(careTeam, member.name)).toHaveCount(1);
      // A member picked but not yet added is dropped as well.
      await memberPicker.click();
      await page
        .getByRole("combobox", { name: "Search", exact: true })
        .fill(member.username);
      await page
        .getByRole("option")
        .filter({ has: page.getByText(member.username, { exact: true }) })
        .click();
      await expect(memberPicker).toContainText(member.name);

      await sheet
        .getByRole("radio", { name: "Department", exact: true })
        .click();
      await expect(careTeam.getByRole("listitem")).toHaveCount(0);
      await expect(memberPicker).toHaveText("Select Member");
      // Department members can be added only once a department is chosen.
      await expect(memberPicker).toBeDisabled();
    });

    await test.step("A department destination needs a department", async () => {
      await sheet
        .getByRole("textbox", { name: "Name", exact: true })
        .fill(departmentDestination);
      await submit.click();
      await expect(
        sheet.getByText("Select a department", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Save a department destination from the facility list", async () => {
      await selectFormDepartment(page, sheet, department.name);
      await expect(departmentCards(sheet)).toContainText(department.name);
      await expect(
        sheet.getByText("Select a department", { exact: true }),
      ).toBeHidden();
      const created = waitForCreate();
      await submit.click();
      const response = await created;
      expect(response.ok()).toBeTruthy();
      expect(await response.json()).toMatchObject({
        name: departmentDestination,
        entity_type: "internal_organization",
        facility: facilityId,
        internal_organization: department.id,
      });
      await expect(sheet).toBeHidden();
      await expectAndDismissToast(page, "Referral availability created");
    });

    await test.step("Save a facility destination", async () => {
      await openAddSheet();
      await sheet
        .getByRole("textbox", { name: "Name", exact: true })
        .fill(facilityDestination);
      await expect(
        sheet.getByRole("radio", { name: "Facility", exact: true }),
      ).toBeChecked();
      const created = waitForCreate();
      await submit.click();
      const response = await created;
      expect(response.ok()).toBeTruthy();
      expect(await response.json()).toMatchObject({
        name: facilityDestination,
        entity_type: "facility",
        facility: facilityId,
        internal_organization: null,
      });
      await expect(sheet).toBeHidden();
      await expectAndDismissToast(page, "Referral availability created");
    });

    await test.step("Editing keeps the level and department fixed", async () => {
      await openDepartmentSettings(
        page,
        facilityId,
        department.name,
        departmentDestination,
      );
      await page
        .getByRole("button", {
          name: `Edit ${departmentDestination}`,
          exact: true,
        })
        .click();
      const editSheet = page.getByRole("dialog", {
        name: "Edit referral availability",
        exact: true,
      });
      await expect(
        editSheet.getByRole("textbox", { name: "Name", exact: true }),
      ).toHaveValue(departmentDestination);
      const departmentLevel = editSheet.getByRole("radio", {
        name: "Department",
        exact: true,
      });
      await expect(departmentLevel).toBeChecked();
      await expect(departmentLevel).toBeDisabled();
      await expect(
        editSheet.getByRole("radio", { name: "Facility", exact: true }),
      ).toBeDisabled();
      await expect(departmentCards(editSheet)).toContainText(department.name);
      await expect(departmentTrigger(editSheet)).toBeDisabled();
    });
  });
});
