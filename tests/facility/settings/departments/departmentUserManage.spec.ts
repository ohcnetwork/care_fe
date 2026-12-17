import { expect, test, type Page } from "@playwright/test";
import { createDepartment, createFacility } from "tests/helper/facilitySeed";
import { pickRole } from "tests/helper/responsibility";
import {
  createRoleUser,
  createUserViaApi,
  facilityOrganizationIdByName,
  facilityRootOrganizationId,
  newSignedInPage,
  setFacilityOrganizationRole,
  type ApiUser,
} from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  departmentsUrl,
  memberCard,
  openEditUserRole,
  pickNewRole,
} from "./departmentPage";

// Flow: "Add users to a department"
// (flows/facility/department/add-users-to-department.mdx): link a user,
// change a member's role, remove a member. Each test uses its own department
// of the fixture facility and its own user, created through the API.

async function openUsersTab(page: Page, facilityId: string, orgId: string) {
  await page.goto(departmentsUrl(facilityId, orgId, "users"));
  await expect(page.getByRole("tab", { name: "Users" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

/** Opens Link User and picks the user; returns the sheet. */
async function linkUserSheet(page: Page, user: ApiUser) {
  await page.getByRole("button", { name: "Link User" }).click();
  const sheet = page.getByRole("dialog", { name: "Link User to Facility" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("combobox").click();
  await page
    .getByRole("combobox", { name: "Search", exact: true })
    .fill(user.username);
  await page.getByRole("option", { name: user.username }).click();
  await expect(sheet.getByText(user.username, { exact: true })).toBeVisible();
  return sheet;
}

test.describe("Department members", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  let facilityId: string;
  let departmentId: string;
  let user: ApiUser;

  test.beforeEach(async ({ request }) => {
    facilityId = getFacilityId();
    departmentId = (await createDepartment(request, facilityId)).id;
    user = await createUserViaApi();
  });

  test("closing Link User without a role adds nobody", async ({ page }) => {
    await test.step("The department starts without members", async () => {
      await openUsersTab(page, facilityId, departmentId);
      await expect(page.getByText("No Users Found")).toBeVisible();
    });

    await test.step("Close Link User without picking a role", async () => {
      const sheet = await linkUserSheet(page, user);
      await expect(
        sheet.getByRole("button", { name: "Add to Organization" }),
      ).toBeDisabled();
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(sheet).toBeHidden();
    });

    await test.step("Nobody is added", async () => {
      await page.reload();
      await expect(page.getByText("No Users Found")).toBeVisible();
    });
  });

  test("links a user with a role", async ({ page }) => {
    await test.step("Link the user as a Doctor", async () => {
      await openUsersTab(page, facilityId, departmentId);

      const sheet = await linkUserSheet(page, user);
      const add = sheet.getByRole("button", { name: "Add to Organization" });
      await expect(add).toBeDisabled();
      await sheet
        .getByRole("combobox")
        .filter({ hasText: "Select Role" })
        .click();
      await pickRole(page, "Doctor");
      await expect(add).toBeEnabled();
      await add.click();
      await expectToast(page, "User added to organization successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("The member card shows the Doctor role, also after a reload", async () => {
      const card = memberCard(page, user.username);
      await expect(card).toContainText(`${user.firstName} ${user.lastName}`);
      await expect(card.getByText("Doctor", { exact: true })).toBeVisible();
      await page.reload();
      await expect(
        memberCard(page, user.username).getByText("Doctor", { exact: true }),
      ).toBeVisible();
    });
  });

  test("changes a member's role", async ({ page }) => {
    await setFacilityOrganizationRole({
      userId: user.id,
      role: "Staff",
      facilityId,
      organizationId: departmentId,
    });
    await openUsersTab(page, facilityId, departmentId);
    await expect(
      memberCard(page, user.username).getByText("Staff", { exact: true }),
    ).toBeVisible();

    await test.step("Update Role stays disabled until a new role is picked, and closing discards the pick", async () => {
      const sheet = await openEditUserRole(page, user.username);
      const update = sheet.getByRole("button", { name: "Update Role" });
      await expect(sheet).toContainText("Current Role");
      await expect(update).toBeDisabled();
      await pickNewRole(page, sheet, "Nurse");
      await expect(update).toBeEnabled();
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(sheet).toBeHidden();
      await openEditUserRole(page, user.username);
      await expect(sheet.getByRole("combobox")).toHaveText("Staff");
      await expect(update).toBeDisabled();
    });

    await test.step("Save the new role", async () => {
      const sheet = page.getByRole("dialog", { name: "Edit User Role" });
      await pickNewRole(page, sheet, "Nurse");
      await sheet.getByRole("button", { name: "Update Role" }).click();
      await expectToast(page, "User role updated successfully");
      await expect(sheet).toBeHidden();
      await expect(
        memberCard(page, user.username).getByText("Nurse", { exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(
        memberCard(page, user.username).getByText("Nurse", { exact: true }),
      ).toBeVisible();
    });
  });

  test("removes a member", async ({ page }) => {
    await setFacilityOrganizationRole({
      userId: user.id,
      role: "Facility Admin",
      facilityId,
      organizationId: departmentId,
    });

    await test.step("Remove the member from Edit User Role", async () => {
      await openUsersTab(page, facilityId, departmentId);

      const sheet = await openEditUserRole(page, user.username);
      await sheet.getByRole("button", { name: "Remove User" }).click();
      const confirm = page.getByRole("alertdialog", {
        name: "Remove User from Organization",
      });
      await expect(confirm).toContainText(
        `Are you sure you want to remove ${user.firstName} ${user.lastName} from this organization? This action cannot be undone.`,
      );
      await confirm.getByRole("button", { name: "Remove" }).click();
    });

    await test.step("The department has no members, also after a reload", async () => {
      await expectToast(page, "User removed from organization successfully");
      await expect(memberCard(page, user.username)).toHaveCount(0);
      await expect(page.getByText("No Users Found")).toBeVisible();

      await page.reload();
      await expect(page.getByText("No Users Found")).toBeVisible();
    });
  });

  test("keeps the last Facility Admin of the root department", async ({
    page,
    request,
  }) => {
    // A new facility: its creator, the admin, is the only Facility Admin.
    const facility = await createFacility(request);
    const rootId = await facilityRootOrganizationId(facility.id);
    await setFacilityOrganizationRole({
      userId: user.id,
      role: "Staff",
      facilityId: facility.id,
      organizationId: rootId,
    });
    await openUsersTab(page, facility.id, rootId);
    const adminRole = memberCard(page, "admin").getByText("Facility Admin", {
      exact: true,
    });
    await expect(adminRole).toBeVisible();

    await test.step("Changing the last Facility Admin's role is refused", async () => {
      const sheet = await openEditUserRole(page, "admin");
      await pickNewRole(page, sheet, "Staff");
      await sheet.getByRole("button", { name: "Update Role" }).click();
      await expectAndDismissToast(
        page,
        "Cannot change the role of the last admin user in the root organization",
      );
      await expect(sheet).toBeVisible();
      await sheet.getByRole("button", { name: "Close" }).click();
      await page.reload();
      await expect(adminRole).toBeVisible();
    });

    await test.step("With a second Facility Admin, the change is allowed", async () => {
      const promote = await openEditUserRole(page, user.username);
      await pickNewRole(page, promote, "Facility Admin");
      await promote.getByRole("button", { name: "Update Role" }).click();
      await expectAndDismissToast(page, "User role updated successfully");
      await expect(
        memberCard(page, user.username).getByText("Facility Admin", {
          exact: true,
        }),
      ).toBeVisible();

      const demote = await openEditUserRole(page, "admin");
      await pickNewRole(page, demote, "Staff");
      await demote.getByRole("button", { name: "Update Role" }).click();
      await expectToast(page, "User role updated successfully");
      await expect(
        memberCard(page, "admin").getByText("Staff", { exact: true }),
      ).toBeVisible();
    });
  });
});

test.describe("Department members: role limits", () => {
  test("an Administrator cannot give a role with more permissions than their own", async ({
    browser,
    request,
  }) => {
    // Administrator holds "Can Manage Users in a Facility Organization", but
    // of the facility roles only Volunteer's permissions are a subset of its
    // own: Facility Admin carries more.
    const facility = await createFacility(request);
    const department = await createDepartment(request, facility.id);
    const administrator = await createRoleUser({
      role: "Administrator",
      facilityId: facility.id,
    });
    const user = await createUserViaApi();

    const { context, page } = await newSignedInPage(browser, administrator);
    try {
      const sheet =
        await test.step("Open Link User as the Administrator", async () => {
          await openUsersTab(page, facility.id, department.id);
          return linkUserSheet(page, user);
        });

      await test.step("Facility Admin is refused", async () => {
        const roleSelect = sheet
          .getByRole("combobox")
          .filter({ hasText: "Select Role" });
        await roleSelect.click();
        await pickRole(page, "Facility Admin");
        await sheet
          .getByRole("button", { name: "Add to Organization" })
          .click();
        await expectAndDismissToast(
          page,
          "User does not have permission for this action",
        );
        await expect(sheet).toBeVisible();
        await expect(
          page.getByText("User added to organization successfully"),
        ).toHaveCount(0);
      });

      await test.step("Volunteer is allowed", async () => {
        await sheet
          .getByRole("combobox")
          .filter({ hasText: "Facility Admin" })
          .click();
        await pickRole(page, "Volunteer");
        await sheet
          .getByRole("button", { name: "Add to Organization" })
          .click();
        await expectToast(page, "User added to organization successfully");
        await expect(
          memberCard(page, user.username).getByText("Volunteer", {
            exact: true,
          }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });
});

test.describe("Department members: permissions", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse sees the members but cannot link, edit or remove", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const administration = await facilityOrganizationIdByName(
      "Administration",
      facilityId,
    );

    await test.step("The members of Administration are listed with their roles", async () => {
      await openUsersTab(page, facilityId, administration);

      for (const [username, role] of [
        ["care-fac-admin", "Facility Admin"],
        ["care-nurse", "Nurse"],
      ]) {
        // Other specs add many users to Administration, so the list (12 a
        // page) is searched for each.
        await page
          .getByRole("textbox", { name: "Search by username" })
          .fill(username);
        // The fixture users also hold a same-named responsibility, shown as a
        // badge after the role line: the first match is the department role.
        await expect(
          memberCard(page, username).getByText(role, { exact: true }).first(),
        ).toBeVisible();
      }
    });

    await test.step("Link User, Add User and Edit are not offered", async () => {
      await expect(page.getByRole("button", { name: "Link User" })).toHaveCount(
        0,
      );
      await expect(page.getByRole("button", { name: "Add User" })).toHaveCount(
        0,
      );
      await expect(
        page.getByRole("button", { name: "Edit", exact: true }),
      ).toHaveCount(0);
    });
  });
});
