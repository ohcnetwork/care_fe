import { type Locator, type Page, expect, test } from "@playwright/test";
import {
  createUserViaApi,
  linkUserToOrganization,
} from "tests/helper/governanceApi";
import {
  RESPONSIBILITY_ADMIN,
  RESPONSIBILITY_MANAGER,
  findMembership,
  pickRole,
  removeMembershipIfPresent,
  responsibilityIdByName,
} from "tests/helper/responsibility";
import { type ApiUser, newSignedInPage } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

// Flow: "Add or remove a person's responsibilities from their profile".
// "Health Department" manages "Nurse" and "Doctor"; its Admin and Manager
// hold "Can Manage Connected Role Organizations" there
// (tests/helper/responsibility.ts). Each test works on a disposable person,
// and takes it out of those fixture responsibilities again in `finally`:
// their Users lists show the newest members first.

const NO_ASSIGNMENTS = "No responsibility assignments added";
const REFUSED = "User does not have permission for this action";

const assignmentsSection = (page: Page) =>
  page.getByRole("region", { name: "Responsibility Assignments" });

const assignmentsSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Responsibility Assignments" });

async function openProfile(page: Page, person: ApiUser) {
  await page.goto(`/users/${person.username}`);
  await expect(
    page.getByRole("heading", {
      name: `${person.firstName} ${person.lastName}`,
    }),
  ).toBeVisible();
  await expect(assignmentsSection(page)).toBeVisible();
}

async function openAssignmentsSheet(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Manage Assignments" }).click();
  const sheet = assignmentsSheet(page);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      "See which responsibilities this user is assigned to and the designation they hold in each one.",
    ),
  ).toBeVisible();
  return sheet;
}

async function pickResponsibility(page: Page, sheet: Locator, name: string) {
  await sheet
    .getByRole("combobox")
    .filter({ hasText: "Select organization" })
    .click();
  await page.getByPlaceholder("Search organization").fill(name);
  await page.getByRole("option", { name, exact: true }).click();
  await expect(
    sheet.getByRole("combobox").filter({ hasText: name }),
  ).toBeVisible();
}

async function pickDesignation(page: Page, sheet: Locator, role: string) {
  await sheet
    .getByRole("combobox")
    .filter({ hasText: "Select designation" })
    .click();
  await pickRole(page, role);
}

async function addAssignment(
  page: Page,
  sheet: Locator,
  responsibility: string,
  designation: string,
) {
  await pickResponsibility(page, sheet, responsibility);
  await pickDesignation(page, sheet, designation);
  await sheet.getByRole("button", { name: "Add Assignment" }).click();
}

/**
 * The name of an assigned responsibility in the sheet. A paragraph, unlike
 * the responsibility picker, which keeps showing its pick after a refusal.
 */
function sheetAssignmentName(sheet: Locator, responsibility: string): Locator {
  return sheet
    .getByRole("paragraph")
    .filter({ hasText: new RegExp(`^${responsibility}$`) });
}

/** An assignment in the sheet: the responsibility, its designation and a delete icon. */
function sheetAssignment(sheet: Locator, responsibility: string): Locator {
  // The card has no accessible name: go up from the responsibility name.
  return sheetAssignmentName(sheet, responsibility).locator("xpath=../..");
}

async function closeSheet(sheet: Locator) {
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
}

/** The unlabelled delete icon of an assignment in the sheet. */
function deleteIcon(sheet: Locator, responsibility: string): Locator {
  return sheetAssignment(sheet, responsibility).getByRole("button");
}

/** An assignment in the profile section: the responsibility and a designation badge. */
function sectionAssignment(page: Page, responsibility: string): Locator {
  return assignmentsSection(page)
    .getByRole("listitem")
    .filter({ hasText: responsibility });
}

test.describe("Responsibility Assignments on a profile", () => {
  test("a responsibility Admin adds and removes a person's assignment", async ({
    browser,
  }) => {
    const nurseId = await responsibilityIdByName("Nurse");
    const person = await createUserViaApi();
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_ADMIN,
    );
    try {
      await openProfile(page, person);
      await expect(assignmentsSection(page)).toContainText(NO_ASSIGNMENTS);

      await test.step("Add Assignment needs a responsibility and a designation", async () => {
        const sheet = await openAssignmentsSheet(page);
        await expect(sheet.getByText(NO_ASSIGNMENTS)).toBeVisible();
        const add = sheet.getByRole("button", { name: "Add Assignment" });
        await expect(add).toBeDisabled();
        await pickResponsibility(page, sheet, "Nurse");
        await expect(add).toBeDisabled();
        await pickDesignation(page, sheet, "Member");
        await expect(add).toBeEnabled();

        await add.click();
        await expectToast(page, "User role updated successfully");
        await expect(sheetAssignment(sheet, "Nurse")).toContainText("Member");
        await expect(sheet.getByText(NO_ASSIGNMENTS)).toHaveCount(0);
        await closeSheet(sheet);
      });

      await test.step("The profile lists the assignment, also after a reload", async () => {
        await expect(
          sectionAssignment(page, "Nurse").getByText("Member", { exact: true }),
        ).toBeVisible();
        await page.reload();
        await expect(
          sectionAssignment(page, "Nurse").getByText("Member", { exact: true }),
        ).toBeVisible();
        expect(
          (await findMembership(nurseId, person.username))?.role.name,
        ).toBe("Member");
      });

      await test.step("The person's dashboard shows the responsibility with the designation", async () => {
        const own = await newSignedInPage(browser, person);
        try {
          await own.page.goto("/");
          await own.page.getByRole("tab", { name: "Responsibilities" }).click();
          const card = own.page
            .getByRole("tabpanel")
            .getByRole("link")
            .filter({
              has: own.page.getByRole("heading", {
                name: "Nurse",
                exact: true,
              }),
            });
          await expect(card.getByText("Member", { exact: true })).toBeVisible();
        } finally {
          await own.context.close();
        }
      });

      await test.step("The delete icon removes the assignment at once", async () => {
        const sheet = await openAssignmentsSheet(page);
        await deleteIcon(sheet, "Nurse").click();
        await expectToast(page, "User removed from organization successfully");
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
        await expect(sheet.getByText(NO_ASSIGNMENTS)).toBeVisible();
        await closeSheet(sheet);
        await expect(assignmentsSection(page)).toContainText(NO_ASSIGNMENTS);
        expect(await findMembership(nurseId, person.username)).toBeUndefined();
      });
    } finally {
      await context.close();
      await removeMembershipIfPresent(nurseId, person.username);
    }
  });

  test.describe("as a staff member without the permission", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("Manage shows, but adding or removing an assignment is refused", async ({
      page,
    }) => {
      const nurseId = await responsibilityIdByName("Nurse");
      const staffId = await responsibilityIdByName("Staff");
      const person = await createUserViaApi();
      await linkUserToOrganization(nurseId, person.id, "Member");
      try {
        await openProfile(page, person);
        const sheet = await openAssignmentsSheet(page);

        await test.step("Adding an assignment is refused", async () => {
          // care-staff belongs only to the "Staff" responsibility, as Staff.
          await addAssignment(page, sheet, "Staff", "Member");
          await expectAndDismissToast(page, REFUSED);
          await expect(sheetAssignmentName(sheet, "Staff")).toHaveCount(0);
          expect(
            await findMembership(staffId, person.username),
          ).toBeUndefined();
        });

        await test.step("Removing an assignment is refused", async () => {
          await deleteIcon(sheet, "Nurse").click();
          await expectToast(page, REFUSED);
          await expect(sheetAssignment(sheet, "Nurse")).toContainText("Member");
        });

        await page.reload();
        await expect(
          sectionAssignment(page, "Nurse").getByText("Member", { exact: true }),
        ).toBeVisible();
        await expect(sectionAssignment(page, "Staff")).toHaveCount(0);
        expect(
          (await findMembership(nurseId, person.username))?.role.name,
        ).toBe("Member");
      } finally {
        await removeMembershipIfPresent(nurseId, person.username);
        await removeMembershipIfPresent(staffId, person.username);
      }
    });
  });

  test("a duplicate assignment is refused", async ({ browser }) => {
    const nurseId = await responsibilityIdByName("Nurse");
    const person = await createUserViaApi();
    await linkUserToOrganization(nurseId, person.id, "Member");
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_ADMIN,
    );
    try {
      await openProfile(page, person);
      const sheet = await openAssignmentsSheet(page);
      await addAssignment(page, sheet, "Nurse", "Manager");
      await expectToast(page, "User association already exists");
      await expect(sheetAssignmentName(sheet, "Nurse")).toHaveCount(1);
      await expect(sheetAssignment(sheet, "Nurse")).toContainText("Member");
      expect((await findMembership(nurseId, person.username))?.role.name).toBe(
        "Member",
      );
    } finally {
      await context.close();
      await removeMembershipIfPresent(nurseId, person.username);
    }
  });

  test("a Manager gives Member but not Admin in a managed responsibility", async ({
    browser,
  }) => {
    const nurseId = await responsibilityIdByName("Nurse");
    const doctorId = await responsibilityIdByName("Doctor");
    const person = await createUserViaApi();
    await linkUserToOrganization(doctorId, person.id, "Admin");
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_MANAGER,
    );
    try {
      await openProfile(page, person);
      const sheet = await openAssignmentsSheet(page);

      await test.step("Giving Admin is refused: it holds more than Manager", async () => {
        await addAssignment(page, sheet, "Nurse", "Admin");
        await expectAndDismissToast(page, REFUSED);
        await expect(sheetAssignmentName(sheet, "Nurse")).toHaveCount(0);
        expect(await findMembership(nurseId, person.username)).toBeUndefined();
      });

      await test.step("Giving Member is accepted", async () => {
        // The form keeps both picks after a refusal: change the designation.
        await sheet.getByRole("combobox").filter({ hasText: "Admin" }).click();
        await pickRole(page, "Member");
        await sheet.getByRole("button", { name: "Add Assignment" }).click();
        await expectToast(page, "User role updated successfully");
        await expect(sheetAssignment(sheet, "Nurse")).toContainText("Member");
        expect(
          (await findMembership(nurseId, person.username))?.role.name,
        ).toBe("Member");
      });

      await test.step("Removing an Admin assignment is refused", async () => {
        await deleteIcon(sheet, "Doctor").click();
        await expectToast(page, REFUSED);
        await expect(sheetAssignment(sheet, "Doctor")).toContainText("Admin");
        expect(
          (await findMembership(doctorId, person.username))?.role.name,
        ).toBe("Admin");
      });
    } finally {
      await context.close();
      await removeMembershipIfPresent(nurseId, person.username);
      await removeMembershipIfPresent(doctorId, person.username);
    }
  });
});
