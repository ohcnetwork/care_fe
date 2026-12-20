import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createDepartment } from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createReferralFixture,
  PRACTITIONER_ROLES,
  sendReferral,
} from "tests/helper/referrals";
import { createRoleUser, type CurrentUser } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  addCareTeamMember,
  applyReferralFilter,
  assignedTo,
  careTeamMember,
  departmentReferralsUrl,
  encounterReferralsUrl,
  expectCurrentStep,
  openReferralActions,
  referralRow,
} from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Start, assign and edit a referral", () => {
  test("manages assignees and starts the referral with list feedback", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Referral desk ${faker.string.alphanumeric(8)}`,
    });
    const colleague = await createRoleUser({
      role: "Doctor",
      firstName: "Assignee",
      lastName: faker.string.alpha(8),
    });
    const colleagueName = `${colleague.firstName} ${colleague.lastName}`;
    const fixture = await createReferralFixture(request, {
      destinationDepartmentId: department.id,
    });
    // A second referral at the same destination that stays unassigned.
    const other = await sendReferral(request, fixture, {
      title: `Unassigned ${fixture.title}`,
    });
    const listUrl = departmentReferralsUrl(facilityId, department.id);
    // The dialog lists the facilities of the user the page loaded. Other
    // workers add facilities for the admin all the time, so a fresh fetch
    // can list them differently: keep the page's own response instead.
    let pageUser: Promise<CurrentUser> | undefined;
    page.on("response", (response) => {
      if (
        response.request().method() === "GET" &&
        response.ok() &&
        new URL(response.url()).pathname === "/api/v1/users/getcurrentuser/"
      ) {
        const user = response.json() as Promise<CurrentUser>;
        // Read below; a body that is gone by then fails the test there.
        user.catch(() => {});
        pageUser = user;
      }
    });

    await test.step("The department list shows the new referral as Unassigned", async () => {
      await page.goto(listUrl);
      const row = referralRow(page, fixture.title);
      await expect(row).toContainText("Unassigned");
      await expect(row).toContainText("Pending");
      await row.getByRole("link", { name: fixture.title, exact: true }).click();
      await expect(
        page.getByRole("heading", { name: fixture.title, level: 1 }),
      ).toBeVisible();
      await expect(assignedTo(page)).toContainText("Unassigned");
    });

    await test.step("Add, reject a duplicate, remove and save assignees", async () => {
      await page
        .getByRole("button", { name: "Manage assignees", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Manage assignees",
        exact: true,
      });
      const save = dialog.getByRole("button", {
        name: "Save Changes",
        exact: true,
      });
      // The member directory starts on the user's first facility.
      expect(pageUser, "The page loaded the current user").toBeDefined();
      const { facilities } = await pageUser!;
      await expect(
        dialog.getByRole("combobox", {
          name: "Find team members in",
          exact: true,
        }),
      ).toHaveText(facilities[0].name);
      await expect(save).toBeDisabled();
      await expect(
        dialog.getByRole("button", { name: "Add", exact: true }),
      ).toBeDisabled();
      // Look in the referral's facility, where the colleague is: facilities
      // other tests create for the admin can come first.
      const home = facilities.find(({ id }) => id === facilityId);
      expect(
        home,
        "The admin is a member of the fixture facility",
      ).toBeTruthy();
      await dialog
        .getByRole("combobox", { name: "Find team members in", exact: true })
        .click();
      await page.getByRole("option", { name: home!.name, exact: true }).click();
      await addCareTeamMember(page, dialog, {
        username: colleague.username,
        role: PRACTITIONER_ROLES.cardiologist.display,
      });
      await expect(careTeamMember(dialog, colleagueName)).toContainText(
        "Cardiologist",
      );
      await expect(save).toBeEnabled();
      await addCareTeamMember(page, dialog, {
        username: "admin",
        role: PRACTITIONER_ROLES.medicalPractitioner.display,
      });
      await expect(careTeamMember(dialog, "Admin User")).toContainText(
        "Medical practitioner",
      );
      await addCareTeamMember(page, dialog, {
        username: "admin",
        role: PRACTITIONER_ROLES.cardiologist.display,
      });
      await expectToast(page, "Member already added");
      await expect(careTeamMember(dialog, "Admin User")).toHaveCount(1);
      await expect(careTeamMember(dialog, "Admin User")).toContainText(
        "Medical practitioner",
      );
      await dialog
        .getByRole("button", {
          name: `Remove ${colleagueName} from the default care team`,
          exact: true,
        })
        .click();
      await expect(careTeamMember(dialog, colleagueName)).toHaveCount(0);
      await save.click();
      await expect(dialog).toBeHidden();
      await expectAndDismissToast(page, "Referral updated");
      const assignee = assignedTo(page).getByRole("listitem");
      await expect(assignee).toHaveCount(1);
      await expect(assignee).toContainText("Admin User");
      await expect(assignee).toContainText("Medical practitioner");
      await expect(assignedTo(page)).not.toContainText(colleagueName);
    });

    await test.step("Start referral moves it to In progress", async () => {
      const start = page.getByRole("button", {
        name: "Start referral",
        exact: true,
      });
      await start.click();
      await expectAndDismissToast(page, "Referral updated");
      await expect(start).toHaveCount(0);
      await expectCurrentStep(page, "In progress");
      await page.reload();
      await expectCurrentStep(page, "In progress");
      await expect(assignedTo(page)).toContainText("Admin User");
    });

    await test.step("The list shows the assignee and Assigned to me keeps it", async () => {
      await page.goto(listUrl);
      const row = referralRow(page, fixture.title);
      await expect(row).toContainText("Admin User");
      await expect(row).toContainText("In progress");
      await expect(referralRow(page, other.title)).toContainText("Unassigned");
      await applyReferralFilter(page, /^Assigned to me\b/, "Yes");
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("referralAssignedToMe") === "true",
      );
      await expect(row).toBeVisible();
      await expect(referralRow(page, other.title)).toHaveCount(0);
    });
  });

  test("validates and saves title and note edits", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const fixture = await createReferralFixture(request, {
      patientId,
      encounterId,
    });
    const title = `Cardiology review ${fixture.suffix}`;
    const note = `Breathless on exertion for two weeks ${fixture.suffix}`;
    const dialog = page.getByRole("dialog", {
      name: "Edit referral",
      exact: true,
    });
    const titleInput = dialog.getByRole("textbox", {
      name: "Referral title",
      exact: true,
    });
    const noteInput = dialog.getByRole("textbox", {
      name: "Note",
      exact: true,
    });
    const save = dialog.getByRole("button", {
      name: "Save Changes",
      exact: true,
    });
    const openEdit = async () => {
      const menu = await openReferralActions(page);
      await menu
        .getByRole("menuitem", { name: "Edit referral", exact: true })
        .click();
      await expect(dialog).toBeVisible();
    };
    await page.goto(fixture.path);

    await test.step("Save stays disabled until a valid change", async () => {
      await openEdit();
      await expect(titleInput).toHaveValue(fixture.title);
      await expect(noteInput).toHaveValue("");
      await expect(save).toBeDisabled();
      await titleInput.fill("");
      await expect(save).toBeDisabled();
      await titleInput.fill("   ");
      await expect(save).toBeDisabled();
      await titleInput.fill(title);
      await expect(save).toBeEnabled();
    });

    await test.step("Cancel keeps the saved title", async () => {
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(
        page.getByRole("heading", { name: fixture.title, level: 1 }),
      ).toBeVisible();
    });

    await test.step("Save a new title and note", async () => {
      await openEdit();
      await expect(titleInput).toHaveValue(fixture.title);
      await titleInput.fill(title);
      await noteInput.fill(note);
      await save.click();
      await expect(dialog).toBeHidden();
      await expectAndDismissToast(page, "Referral updated");
      await expect(
        page.getByRole("heading", { name: title, level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          name: "Reason and clinical context",
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.getByText(note, { exact: true })).toBeVisible();
    });

    await test.step("Clearing the note hides the clinical context", async () => {
      await openEdit();
      await expect(titleInput).toHaveValue(title);
      await expect(noteInput).toHaveValue(note);
      await noteInput.fill("");
      await save.click();
      await expect(dialog).toBeHidden();
      await expectAndDismissToast(page, "Referral updated");
      await page.reload();
      await expect(
        page.getByRole("heading", { name: title, level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          name: "Reason and clinical context",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(page.getByText(note, { exact: true })).toHaveCount(0);
    });

    await test.step("The encounter's referral list shows the new title", async () => {
      await page.goto(
        encounterReferralsUrl(facilityId, patientId, encounterId),
      );
      await expect(referralRow(page, title)).toContainText("Pending");
      await expect(referralRow(page, fixture.title)).toHaveCount(0);
    });
  });
});
