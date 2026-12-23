import { faker } from "@faker-js/faker";
import { type Locator, type Page, expect, test } from "@playwright/test";
import {
  createUserViaApi,
  linkUserToOrganization,
} from "tests/helper/governanceApi";
import {
  HEALTH_DEPARTMENT,
  RESPONSIBILITY_ADMIN,
  RESPONSIBILITY_MANAGER,
  findMembership,
  pickRole,
  removeMembershipIfPresent,
  responsibilityIdByName,
} from "tests/helper/responsibility";
import { apiLogin, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

// Flow: "Add or manage users in a responsibility". The tests act in the
// fixture "Health Department" as its Admin and Manager, on disposable users
// that each test removes again.

const usernameSearch = (page: Page) =>
  page.getByRole("textbox", { name: "Search by username" });

/** The row of a user in the Users table, found by the "@username" line. */
const userRow = (page: Page, username: string) =>
  page.getByRole("row").filter({ hasText: `@${username}` });

/** The rows of the table body (the header row has no cells). */
const bodyRows = (page: Page) =>
  page.getByRole("row").filter({ has: page.getByRole("cell") });

const roleCell = (row: Locator) => row.getByRole("cell").nth(1);

async function searchUsername(page: Page, username: string) {
  await usernameSearch(page).fill(username);
  await expect(page).toHaveURL(
    new RegExp(`[?&]name=${encodeURIComponent(username)}(&|$)`),
  );
}

async function openUsers(page: Page, organizationId: string) {
  await page.goto(`/responsibilities/${organizationId}/users`);
  await expect(
    page.getByRole("columnheader", { name: `Role in ${HEALTH_DEPARTMENT}` }),
  ).toBeVisible();
}

test.describe("Users of a responsibility", () => {
  let healthDepartmentId: string;

  test.beforeAll(async () => {
    healthDepartmentId = await responsibilityIdByName(HEALTH_DEPARTMENT);
  });

  test("lists users with role, last login and status, and searches them", async ({
    browser,
  }) => {
    const member = await createUserViaApi();
    await linkUserToOrganization(healthDepartmentId, member.id, "Member");
    // The membership list serves users from a cache that a later sign-in does
    // not refresh, so this user signs in before joining.
    const signedIn = await createUserViaApi();
    await apiLogin(signedIn);
    await linkUserToOrganization(healthDepartmentId, signedIn.id, "Member");
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_ADMIN,
    );
    try {
      await openUsers(page, healthDepartmentId);

      await test.step("The table has the documented columns", async () => {
        const headers = page.getByRole("columnheader");
        await expect(headers.nth(0)).toHaveText("User");
        await expect(headers.nth(1)).toHaveText(`Role in ${HEALTH_DEPARTMENT}`);
        await expect(headers.nth(2)).toHaveText("Last Login");
        await expect(headers.nth(3)).toHaveText("Status");
      });

      await test.step("A row shows the name, username, role, last login and status", async () => {
        const row = userRow(page, member.username);
        const cells = row.getByRole("cell");
        await expect(cells.nth(0)).toContainText(
          `${member.firstName} ${member.lastName}`,
        );
        await expect(roleCell(row)).toHaveText("Member");
        await expect(cells.nth(2)).toHaveText("Never");
        await expect(cells.nth(3)).toHaveText("Never Logged In");

        const active = userRow(page, signedIn.username).getByRole("cell");
        await expect(active.nth(2)).not.toHaveText("Never");
        await expect(active.nth(2)).toHaveText(/ago|now/);
        await expect(active.nth(3)).toHaveText("Active");
      });

      await test.step("Username search matches part of a username", async () => {
        await searchUsername(page, member.username.slice(0, -3));
        await expect(bodyRows(page)).toHaveCount(1);
        await expect(userRow(page, member.username)).toBeVisible();

        await searchUsername(page, `${member.username}zz`);
        await expect(page.getByText("No Users Found")).toBeVisible();
      });

      await test.step("Phone search needs a complete number", async () => {
        await page.getByRole("combobox", { name: "Search by" }).click();
        await page.getByRole("option", { name: "Phone Number" }).click();
        const phone = page.getByRole("textbox", {
          name: "Search by phone number",
        });
        const national = member.phoneNumber.replace(/^\+91/, "");

        // A partial number does not filter the list.
        await phone.fill(national.slice(0, 6));
        await expect(
          userRow(page, RESPONSIBILITY_ADMIN.username),
        ).toBeVisible();
        await expect(page).not.toHaveURL(/phone_number=/);

        await phone.fill(national);
        await expect(page).toHaveURL(/[?&]phone_number=/);
        await expect(bodyRows(page)).toHaveCount(1);
        await expect(userRow(page, member.username)).toBeVisible();
      });
    } finally {
      await context.close();
      await removeMembershipIfPresent(healthDepartmentId, member.username);
      await removeMembershipIfPresent(healthDepartmentId, signedIn.username);
    }
  });

  test("a responsibility Admin links a person, changes the role and removes them", async ({
    browser,
  }) => {
    const person = await createUserViaApi();
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_ADMIN,
    );
    try {
      await openUsers(page, healthDepartmentId);

      await test.step("Link the person as Member", async () => {
        await page.getByRole("button", { name: "Link User" }).click();
        const sheet = page.getByRole("dialog", {
          name: "Link User to Organization",
        });
        await expect(sheet).toBeVisible();
        const submit = sheet.getByRole("button", {
          name: "Link to Organization",
        });
        await expect(submit).toBeDisabled();

        await sheet
          .getByRole("combobox")
          .filter({ hasText: "Search for a user" })
          .click();
        await page
          .getByRole("combobox", { name: "Search", exact: true })
          .fill(person.username);
        await page
          .getByRole("option", { name: new RegExp(`${person.username}$`) })
          .click();
        await expect(
          sheet.getByText(person.username, { exact: true }),
        ).toBeVisible();
        await expect(submit).toBeDisabled();

        await sheet
          .getByRole("combobox")
          .filter({ hasText: "Select Role" })
          .click();
        // A responsibility offers the designations Admin, Manager and Member.
        const options = page.getByRole("option");
        await expect(options).toHaveCount(3);
        await expect(
          page.getByRole("option", { name: /^Admin\b/ }),
        ).toBeVisible();
        await expect(
          page.getByRole("option", { name: /^Manager\b/ }),
        ).toBeVisible();
        await pickRole(page, "Member");

        await expect(submit).toBeEnabled();
        await submit.click();
        await expectToast(page, "User added to organization successfully");
        await expect(sheet).toBeHidden();

        await searchUsername(page, person.username);
        await expect(roleCell(userRow(page, person.username))).toHaveText(
          "Member",
        );
      });

      await test.step("Change the role to Manager", async () => {
        await page
          .getByRole("button", {
            name: `Change role ${person.firstName} ${person.lastName}`,
          })
          .click();
        const sheet = page.getByRole("dialog", { name: "Edit User Role" });
        await expect(sheet).toBeVisible();
        await expect(sheet.getByText("Current Role")).toBeVisible();
        const update = sheet.getByRole("button", { name: "Update Role" });
        await expect(update).toBeDisabled();

        await sheet.getByRole("combobox").click();
        await pickRole(page, "Manager");
        await expect(update).toBeEnabled();
        await update.click();
        await expectToast(page, "User role updated successfully");
        await expect(sheet).toBeHidden();
        await expect(roleCell(userRow(page, person.username))).toHaveText(
          "Manager",
        );

        await page.reload();
        await expect(roleCell(userRow(page, person.username))).toHaveText(
          "Manager",
        );
      });

      await test.step("Remove the person", async () => {
        await page
          .getByRole("button", {
            name: `Change role ${person.firstName} ${person.lastName}`,
          })
          .click();
        await page
          .getByRole("dialog", { name: "Edit User Role" })
          .getByRole("button", { name: "Remove User" })
          .click();
        const confirm = page.getByRole("alertdialog", {
          name: "Remove User from Organization",
        });
        await expect(confirm).toContainText(
          `Are you sure you want to remove ${person.firstName} ${person.lastName} from this organization? This action cannot be undone.`,
        );
        await confirm.getByRole("button", { name: "Remove" }).click();
        await expectToast(page, "User removed from organization successfully");
        await expect(page.getByText("No Users Found")).toBeVisible();
        expect(
          await findMembership(healthDepartmentId, person.username),
        ).toBeUndefined();
      });
    } finally {
      await context.close();
      await removeMembershipIfPresent(healthDepartmentId, person.username);
    }
  });

  test("Add User from a responsibility prefills it and skips the link step", async ({
    browser,
  }) => {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const username = `e2e${faker.string.alphanumeric({ length: 9, casing: "lower" })}`;
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_ADMIN,
    );
    try {
      await openUsers(page, healthDepartmentId);
      await page.getByRole("button", { name: "Add User" }).click();
      const sheet = page.getByRole("dialog", { name: "Add New User" });
      await expect(sheet).toBeVisible();

      await test.step("The first Responsibility row is this responsibility", async () => {
        await expect(
          sheet.getByText("Role in this organization"),
        ).toBeVisible();
        await expect(
          sheet.getByRole("combobox").filter({ hasText: HEALTH_DEPARTMENT }),
        ).toBeVisible();
      });

      await test.step("Fill the account and pick a designation", async () => {
        await sheet
          .getByRole("textbox", { name: "First Name" })
          .fill(firstName);
        await sheet.getByRole("textbox", { name: "Last Name" }).fill(lastName);
        await sheet.getByRole("radio", { name: "Female", exact: true }).check();
        await sheet.getByRole("textbox", { name: "Username" }).fill(username);
        await expect(sheet.getByText("Username is available")).toBeVisible();
        await sheet
          .getByRole("textbox", { name: "Email" })
          .fill(`${username}@example.test`);
        await sheet.locator('input[name="password"]').fill("Ohcn@1234");
        await sheet.locator('input[name="c_password"]').fill("Ohcn@1234");
        await sheet
          .getByRole("textbox", { name: "Phone Number" })
          .fill(faker.helpers.fromRegExp(/[6-9][0-9]{9}/));
        await sheet
          .getByRole("combobox")
          .filter({ hasText: "Select designation" })
          .click();
        await pickRole(page, "Member");
      });

      await test.step("Create User adds the person without the link step", async () => {
        await sheet.getByRole("button", { name: "Create User" }).click();
        await expectToast(page, "User added successfully");
        await expect(sheet).toBeHidden();
        await expect(
          page.getByRole("dialog", { name: "Link User to Organization" }),
        ).toHaveCount(0);

        await searchUsername(page, username);
        const row = userRow(page, username);
        await expect(row.getByRole("cell").nth(0)).toContainText(
          `${firstName} ${lastName}`,
        );
        await expect(roleCell(row)).toHaveText("Member");
      });
    } finally {
      await context.close();
      await removeMembershipIfPresent(healthDepartmentId, username);
    }
  });

  test("a Manager can list users but cannot link, add or change roles", async ({
    browser,
  }) => {
    const nurseId = await responsibilityIdByName("Nurse");
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_MANAGER,
    );
    try {
      await test.step("In the Manager's own responsibility", async () => {
        await openUsers(page, healthDepartmentId);
        await searchUsername(page, RESPONSIBILITY_ADMIN.username);
        await expect(
          roleCell(userRow(page, RESPONSIBILITY_ADMIN.username)),
        ).toHaveText("Admin");
        await expect(
          page.getByRole("button", { name: "Link User" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Add User" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: /^Change role/ }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("link", { name: /^View / }).first(),
        ).toBeVisible();
      });

      await test.step("In a responsibility that Health Department manages", async () => {
        await page.goto(`/responsibilities/${nurseId}/users`);
        await expect(
          page.getByRole("columnheader", { name: "Role in Nurse" }),
        ).toBeVisible();
        // Other specs add people to "Nurse", newest first: search for
        // care-nurse instead of expecting it on the first page.
        await searchUsername(page, "care-nurse");
        await expect(roleCell(userRow(page, "care-nurse"))).toHaveText("Nurse");
        await expect(
          page.getByRole("button", { name: "Link User" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Add User" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: /^Change role/ }),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});
