import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createDepartment,
  createDevice,
  createFacility,
  createLocation,
  linkLocationToDepartment,
} from "tests/helper/facilitySeed";
import {
  createUserViaApi,
  setFacilityOrganizationRole,
  userIdByUsername,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  childrenIcon,
  deleteIcon,
  departmentRow,
  departmentsUrl,
  editIcon,
  expectTooltip,
  rowActionButtons,
  searchDepartments,
} from "./departmentPage";

// Flow: "Delete a department or team"
// (flows/facility/department/delete-department.mdx). Each test seeds its own
// departments through the API.

test.use({ storageState: "tests/.auth/user.json" });

/** Opens the Remove dialog of a department row and returns it. */
async function openRemoveDialog(page: Page, name: string) {
  await (await deleteIcon(page, departmentRow(page, name))).click();
  const dialog = page.getByRole("alertdialog", { name: `Remove ${name}` });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    `Are you sure you want to delete ${name}?`,
  );
  return dialog;
}

test.describe("Delete a department or team", () => {
  test("deletes a department whose only member is you", async ({
    page,
    request,
  }) => {
    // A facility of its own: the admin joins the department, and other tests
    // read the admin's departments of the fixture facility (the department
    // picker preselects a user's only department).
    const { id: facilityId } = await createFacility(request);
    const department = await createDepartment(request, facilityId, {
      name: `Delete me ${faker.string.alphanumeric(8)}`,
    });
    // A department may still be deleted when you are its only member.
    await setFacilityOrganizationRole({
      userId: await userIdByUsername("admin"),
      role: "Staff",
      facilityId,
      organizationId: department.id,
    });

    await page.goto(departmentsUrl(facilityId));
    await searchDepartments(page, department.name);
    const row = departmentRow(page, department.name);
    await expect(row).toBeVisible();

    await test.step("Cancel keeps the department", async () => {
      const dialog = await openRemoveDialog(page, department.name);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await expect(row).toBeVisible();
    });

    await test.step("Remove deletes it", async () => {
      const dialog = await openRemoveDialog(page, department.name);
      await dialog.getByRole("button", { name: "Remove" }).click();
      await expectToast(page, "Organization deleted successfully");
      await expect(row).toHaveCount(0);
      await expect(
        page.getByText("No Departments or Teams found"),
      ).toBeVisible();
    });

    await test.step("It stays deleted after a reload", async () => {
      await page.reload();
      await expect(
        page.getByRole("textbox", { name: "Search by department/team name" }),
      ).toHaveValue(department.name);
      await expect(
        page.getByText("No Departments or Teams found"),
      ).toBeVisible();
    });
  });

  test("a parent offers no Delete until its last sub-department is deleted", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const suffix = faker.string.alphanumeric(8);
    const parent = await createDepartment(request, facilityId, {
      name: `Parent ${suffix}`,
    });
    const child = await createDepartment(request, facilityId, {
      name: `Child ${suffix}`,
      parent: parent.id,
      orgType: "team",
    });

    await page.goto(departmentsUrl(facilityId));
    await searchDepartments(page, parent.name);
    const parentRow = departmentRow(page, parent.name);

    await test.step("The parent shows the folder icon and only Edit", async () => {
      await expectTooltip(
        page,
        childrenIcon(parentRow),
        "Has child organizations",
      );
      await expect(rowActionButtons(parentRow)).toHaveCount(1);
      await editIcon(page, parentRow);
    });

    await test.step("Delete the sub-department from the parent's tab", async () => {
      await parentRow.click();
      await expect(
        page.getByRole("heading", { name: parent.name, exact: true }),
      ).toBeVisible();
      const dialog = await openRemoveDialog(page, child.name);
      await dialog.getByRole("button", { name: "Remove" }).click();
      await expectToast(page, "Organization deleted successfully");
      await expect(
        page.getByText("No Departments or Teams found"),
      ).toBeVisible();
    });

    await test.step("The parent can now be deleted", async () => {
      await page.goto(departmentsUrl(facilityId));
      await searchDepartments(page, parent.name);
      await expect(parentRow).toBeVisible();
      await expect(childrenIcon(parentRow)).toHaveCount(0);
      await deleteIcon(page, parentRow);
    });
  });

  test("refuses a department that still has a member, a location or a device", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const suffix = faker.string.alphanumeric(8);
    const withMember = await createDepartment(request, facilityId, {
      name: `With member ${suffix}`,
    });
    const member = await createUserViaApi();
    await setFacilityOrganizationRole({
      userId: member.id,
      role: "Nurse",
      facilityId,
      organizationId: withMember.id,
    });
    const withLocation = await createDepartment(request, facilityId, {
      name: `With location ${suffix}`,
    });
    const location = await createLocation(request, facilityId, {
      name: `Department room ${suffix}`,
    });
    await linkLocationToDepartment(
      request,
      facilityId,
      location.id,
      withLocation.id,
    );
    const withDevice = await createDepartment(request, facilityId, {
      name: `With device ${suffix}`,
    });
    await createDevice(request, facilityId, {
      managingOrganizationId: withDevice.id,
    });

    await page.goto(departmentsUrl(facilityId));
    for (const [department, message] of [
      [withMember, "Cannot delete organization with users"],
      [withLocation, "Cannot delete organization with locations"],
      [withDevice, "Cannot delete organization with devices"],
    ] as const) {
      await test.step(`"${message}"`, async () => {
        await searchDepartments(page, department.name);
        const dialog = await openRemoveDialog(page, department.name);
        await dialog.getByRole("button", { name: "Remove" }).click();
        await expectToast(page, message);
        await page.reload();
        await expect(departmentRow(page, department.name)).toBeVisible();
      });
    }
  });
});
