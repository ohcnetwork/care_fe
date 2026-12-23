import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createDepartment, createFacility } from "tests/helper/facilitySeed";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Opens the Users tab of a department, found with the department search:
 * other specs add many departments to a facility.
 */
async function openDepartmentUsers(
  page: Page,
  facilityId: string,
  name: string,
) {
  await page.goto(`/facility/${facilityId}/settings/departments`);
  await page
    .getByRole("textbox", { name: "Search by department/team name" })
    .fill(name);
  await page.getByText(name, { exact: true }).click();
  await page.getByRole("tab", { name: "Users" }).click();
}

const USER_TYPES = ["Doctor", "Nurse", "Staff", "Volunteer", "Administrator"];
const GENDERS = ["Male", "Female", "Non Binary", "Transgender"];
const ROLES = ["Nurse", "Doctor", "Staff"];

test.describe("User Management in Departments", () => {
  let facilityId: string;

  // A department of its own facility, so the users it links never join a
  // shared department.
  test.beforeEach(async ({ page, request }) => {
    facilityId = (await createFacility(request)).id;
    const department = await createDepartment(request, facilityId);
    await openDepartmentUsers(page, facilityId, department.name);
  });

  test("Create and link a new user to department", async ({ page }) => {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const username = `${firstName.toLowerCase()}${faker.string.numeric(4)}`;
    const email = faker.internet.email({ firstName, lastName });
    const password = "Test@123";
    const phoneNumber = `${faker.helpers.arrayElement([7, 8, 9])}${faker.string.numeric(9)}`;

    await test.step("Navigate to user creation form", async () => {
      await page.getByRole("button", { name: "Add User" }).click();
      await expect(
        page.getByRole("heading", { name: "Add New User" }),
      ).toBeVisible();
    });

    await test.step("Fill and submit user creation form", async () => {
      const userType = faker.helpers.arrayElement(USER_TYPES);
      const gender = faker.helpers.arrayElement(GENDERS);
      await page.getByRole("textbox", { name: "First Name *" }).fill(firstName);
      await page.getByRole("textbox", { name: "Last Name *" }).fill(lastName);
      await page.getByRole("textbox", { name: "Username" }).fill(username);
      await page.getByRole("textbox", { name: "Email *" }).fill(email);
      await page
        .getByRole("textbox", { name: "Password", exact: true })
        .fill(password);
      await page
        .getByRole("textbox", { name: "Confirm Password *" })
        .fill(password);
      await page
        .getByRole("textbox", { name: "Phone Number *" })
        .fill(phoneNumber);
      await page.getByRole("radio", { name: gender, exact: true }).check();

      await page
        .getByRole("combobox")
        .filter({ hasText: "Select organization" })
        .click();
      await page.getByPlaceholder("Search organization").fill(userType);
      await page.getByRole("option", { name: userType }).click();
      await page
        .getByRole("combobox")
        .filter({ hasText: "Select designation" })
        .click();
      await page.getByPlaceholder("Search Roles").fill("Member");
      await page.getByRole("option", { name: "Member" }).click();

      const createButton = page.getByRole("button", { name: "Create User" });
      await createButton.click();
    });

    await test.step("Link user to organization", async () => {
      const role = faker.helpers.arrayElement(ROLES);
      await page
        .getByRole("combobox")
        .filter({ hasText: "Select Role" })
        .click();
      await page.getByPlaceholder("Search Roles").fill(role);
      await page.getByRole("option", { name: role }).click();
      await page.getByRole("button", { name: "Add to Organization" }).click();

      await expect(
        page
          .getByRole("region", { name: "Notifications" })
          .getByText("User added successfully"),
      ).toBeVisible({ timeout: 10000 });
      await expect(
        page
          .getByRole("region", { name: "Notifications" })
          .getByText("User added to organization successfully"),
      ).toBeVisible({ timeout: 10000 });
    });

    await test.step("Verify user appears in department users list", async () => {
      await page
        .getByRole("textbox", { name: "Search by username" })
        .fill(username);
      await expect(page.getByText(username)).toBeVisible();
    });
  });

  test("Open user creation form with default values", async ({ page }) => {
    await page.getByRole("button", { name: "Add User" }).click();

    await expect(
      page.getByRole("heading", { name: "Add New User" }),
    ).toBeVisible();
    await expect(
      page.getByRole("radio", { name: "Set password now" }),
    ).toBeChecked();
  });
});

test.describe("Department users without create permission", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  test("staff without create permission see no Add User", async ({ page }) => {
    await test.step("Find care-staff among the Administration members", async () => {
      // care-staff holds Staff in "Administration", a role without
      // "Can create User in care" or the manage-users permission.
      await openDepartmentUsers(page, getFacilityId(), "Administration");
      // Other specs add members to Administration, past the first page.
      await page
        .getByRole("textbox", { name: "Search by username" })
        .fill("care-staff");
      await expect(
        page.locator('[data-slot="card"]').filter({ hasText: "care-staff" }),
      ).toBeVisible();
    });

    await test.step("Add User and Link User are not offered", async () => {
      await expect(
        page.getByRole("button", { name: "Add User", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Link User", exact: true }),
      ).toHaveCount(0);
    });
  });
});
