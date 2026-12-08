import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectSignInSucceeds } from "tests/helper/accountSecurity";
import { getFieldErrorMessage } from "tests/helper/error";
import {
  createOrganization,
  createUserViaApi,
} from "tests/helper/governanceApi";
import {
  createArea,
  deleteOrganizationIfPresent,
} from "tests/helper/governmentOrganization";
import { openFixtureGovernmentOrganization } from "tests/helper/organization";
import { apiLogin, apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("User Creation", () => {
  const validateFieldError = async (
    page: Page,
    label: string,
    errorMessage: string,
  ) => {
    const formItem = page
      .locator('div[data-slot="form-item"]')
      .filter({ hasText: label });
    await expect(formItem.locator('p[data-slot="form-message"]')).toContainText(
      errorMessage,
    );
  };

  test.beforeEach(async ({ page }) => {
    await openFixtureGovernmentOrganization(page);
    await page.getByRole("tab", { name: "Users" }).click();
  });

  test("Verify validation errors in user creation form", async ({ page }) => {
    const email = faker.internet.email();

    await page.getByRole("button", { name: "Add User" }).click();
    await page.getByRole("textbox", { name: "Email" }).fill(email);
    await page.getByRole("button", { name: "Create User" }).click();

    await validateFieldError(page, "First Name", "This field is required");
    await validateFieldError(page, "Last Name", "This field is required");
    await validateFieldError(page, "Username", "This field is required");
    await validateFieldError(page, "Phone Number", "This field is required");
    await validateFieldError(page, "Gender", "Gender is required");
  });

  test("Require both responsibility and designation in a responsibility assignment", async ({
    page,
  }) => {
    const incompleteMessage =
      "Select both a responsibility and a designation for each assignment, or remove the incomplete one.";

    await page.getByRole("button", { name: "Add User" }).click();
    const sheet = page.getByRole("dialog");

    await sheet
      .getByRole("combobox")
      .filter({ hasText: "Select organization" })
      .click();
    await page.getByPlaceholder("Search organization").fill("Nurse");
    await page.getByRole("option", { name: "Nurse" }).click();

    await sheet.getByRole("button", { name: "Create User" }).click();
    await expect(sheet.getByText(incompleteMessage).first()).toBeVisible();

    await sheet.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(sheet.getByText(incompleteMessage)).toHaveCount(0);
  });

  test("Keep focus in the mobile language list when adding and removing cards", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Add User" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    const sheet = page.getByRole("dialog");
    const add = sheet.getByRole("button", { name: "Add language" });
    const card = (number: number) =>
      sheet.getByRole("group", { name: `Language ${number}`, exact: true });

    await add.click();
    await expect(card(1).getByRole("combobox").first()).toBeFocused();
    await add.click();
    await expect(card(2).getByRole("combobox").first()).toBeFocused();
    await card(1).getByRole("button", { name: "Remove language 1" }).click();
    await expect(card(1).getByRole("combobox").first()).toBeFocused();
    await card(1).getByRole("button", { name: "Remove language 1" }).click();
    await expect(add).toBeFocused();
  });

  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Add User" }).click();

    const whitespace = "   ";
    const fields = ["First Name", "Last Name"];

    for (const field of fields) {
      await page.getByRole("textbox", { name: field }).fill(whitespace);
    }

    await page.getByRole("button", { name: "Create User" }).click();

    for (const field of fields) {
      const errorMessage = getFieldErrorMessage(
        page.getByRole("textbox", { name: field }),
      );
      await expect(errorMessage).toBeVisible();
      await expect(errorMessage).toHaveText("This field is required");
    }
  });

  test("Create a new user and link to organization", async ({ page }) => {
    // A responsibility of the test's own: the fixture ones list their newest
    // members first, and other specs expect their own members on page 1.
    const responsibility = await createOrganization({ org_type: "role" });
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const username = `${firstName.toLowerCase()}${faker.string.numeric(4)}`;
    const email = faker.internet.email({ firstName, lastName });
    const phoneNumber = `${faker.helpers.arrayElement([7, 8, 9])}${faker.string.numeric(9)}`;
    const password = "Test@123";
    const gender = faker.helpers.arrayElement([
      "Male",
      "Female",
      "Non Binary",
      "Transgender",
    ]);

    await test.step("Open add user form", async () => {
      await page.getByRole("button", { name: "Add User" }).click();
    });

    await test.step("Fill user details", async () => {
      await page.getByRole("textbox", { name: "First Name" }).fill(firstName);
      await page.getByRole("textbox", { name: "Last Name" }).fill(lastName);
      await page.getByRole("textbox", { name: "Username" }).fill(username);
      await page.locator('input[name="password"]').fill(password);
      await page.locator('input[name="c_password"]').fill(password);
      await page.getByRole("textbox", { name: "Email" }).fill(email);
      await page
        .getByRole("textbox", { name: "Phone Number" })
        .fill(phoneNumber);
      await page.getByRole("radio", { name: gender, exact: true }).check();
    });

    await test.step("Add Responsibilities", async () => {
      await page
        .getByRole("combobox")
        .filter({ hasText: "Select organization" })
        .click();
      await page
        .getByPlaceholder("Search organization")
        .fill(responsibility.name);
      await page
        .getByRole("option", { name: responsibility.name, exact: true })
        .click();
      await page
        .getByRole("combobox")
        .filter({ hasText: "Select designation" })
        .click();
      await page.getByPlaceholder("Search Roles").fill("Member");
      await page.getByRole("option", { name: "Member" }).click();
    });

    await test.step("Submit user creation", async () => {
      const createUserResponse = page.waitForResponse(
        (response) =>
          response.url().includes("/api/v1/users/") &&
          response.request().method() === "POST",
      );
      await page.getByRole("button", { name: "Create User" }).click();
      const response = await createUserResponse;
      expect(response.status()).toBe(200);
      await expectToast(page, "User added successfully");
    });

    await test.step("Link user to organization", async () => {
      const linkUserResponse = page.waitForResponse(
        (response) =>
          response.url().includes("/api/v1/organization/") &&
          response.url().includes("/users/") &&
          response.request().method() === "POST",
      );
      await page
        .getByRole("combobox")
        .filter({ hasText: "Select Role" })
        .click();
      await page.getByPlaceholder("Search Roles").fill("Nurse");
      await page.getByRole("option", { name: "Nurse" }).click();
      await page.getByRole("button", { name: "Link to Organization" }).click();
      const response = await linkUserResponse;
      expect(response.status()).toBe(200);
      await expectToast(page, "User added to organization successfully");
    });

    await test.step("Verify user in organization user list", async () => {
      await page
        .getByRole("textbox", { name: "Search by username" })
        .fill(username);
      const row = page.getByRole("row").filter({ hasText: `@${username}` });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("cell").nth(1)).toHaveText("Nurse");
      await expect(row.getByRole("cell").nth(3)).toHaveText("Never Logged In");
    });

    await test.step("The new user signs in with the password that was set", async () => {
      await expectSignInSucceeds(page.context().browser()!, {
        username,
        password,
      });
    });

    await test.step("The profile lists the responsibility with its designation", async () => {
      await page.goto(`/users/${username}`);
      const assignment = page
        .getByRole("region", {
          name: "Responsibility Assignments",
          exact: true,
        })
        .getByRole("listitem")
        .filter({ hasText: responsibility.name });
      await expect(assignment).toHaveCount(1);
      await expect(assignment).toContainText("Member");
    });
  });
});

/** The username field of the Add New User form and the feedback under it. */
function usernameField(sheet: Locator) {
  return sheet.getByRole("textbox", { name: /^Username/ });
}

async function fillNewUser(
  sheet: Locator,
  user: {
    firstName: string;
    lastName: string;
    username: string;
    email: string;
    phoneNumber: string;
  },
) {
  await sheet
    .getByRole("textbox", { name: /^First Name/ })
    .fill(user.firstName);
  await sheet.getByRole("textbox", { name: /^Last Name/ }).fill(user.lastName);
  await usernameField(sheet).fill(user.username);
  await sheet.getByRole("textbox", { name: /^Email/ }).fill(user.email);
  await sheet
    .getByRole("textbox", { name: /^Phone Number/ })
    .fill(user.phoneNumber);
  await sheet.getByRole("radio", { name: "Non Binary", exact: true }).check();
}

function newUserDetails() {
  const firstName = faker.person.firstName();
  const lastName = faker.person.lastName();
  return {
    firstName,
    lastName,
    username: `e2e-new-${faker.string.alphanumeric(6).toLowerCase()}`,
    email: faker.internet.email({ firstName, lastName }).toLowerCase(),
    phoneNumber: `9${faker.string.numeric(9)}`,
  };
}

test.describe("User creation checks in a new government organization", () => {
  let organizationId: string;

  async function openAddUser(page: Page) {
    await page.goto(`/organization/${organizationId}/users`);
    await page.getByRole("button", { name: "Add User", exact: true }).click();
    const sheet = page.getByRole("dialog");
    await expect(
      sheet.getByRole("heading", { name: "Add New User", exact: true }),
    ).toBeVisible();
    return sheet;
  }

  // Below this worker's test district, never at the top level, where it
  // would join every superuser's Governance tab.
  test.beforeEach(async () => {
    organizationId = (await createArea()).id;
  });

  test.afterEach(async () => {
    await deleteOrganizationIfPresent(organizationId);
  });

  test("checks username availability and format before creating", async ({
    page,
  }) => {
    // An archived user: signed in once, then deleted. The username must
    // pass the 16-character rule for Care to check its availability.
    const archived = await createUserViaApi({ usernamePrefix: "e2e-gn" });
    await apiLogin(archived);
    await apiRequest(`/api/v1/users/${archived.username}/`, {
      method: "DELETE",
    });
    const sheet = await openAddUser(page);
    const username = usernameField(sheet);

    await test.step("Care checks availability while the username is typed", async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        "**/api/v1/users/*/check_availability/",
        async (route) => {
          await held;
          await route.continue();
        },
      );
      await username.fill("care-doctor");
      await expect(
        sheet.getByText("Checking Availability", { exact: true }),
      ).toBeVisible();
      release();
      await expect(
        sheet.getByText("Username is not available", { exact: true }),
      ).toBeVisible();
      await page.unroute("**/api/v1/users/*/check_availability/");
    });

    await test.step("The username of an archived user is not available", async () => {
      await username.fill(archived.username);
      await expect(
        sheet.getByText("Username is not available", { exact: true }),
      ).toBeVisible();
    });

    await test.step("The format rules are checked", async () => {
      await username.fill("ab");
      await expect(
        sheet
          .getByRole("listitem")
          .filter({ hasText: "Use at least 4 characters" }),
      ).toContainText("Incomplete:");
      await username.fill("a__b");
      await expect(
        sheet.getByRole("listitem").filter({
          hasText: "Cannot contain consecutive special characters",
        }),
      ).toContainText("Incomplete:");
      await expect(
        sheet.getByText("Username is available", { exact: true }),
      ).toHaveCount(0);
      // Leaving the field shows the error.
      await sheet.getByRole("textbox", { name: /^First Name/ }).focus();
      await expect(
        username
          .locator("xpath=ancestor::*[@data-slot='form-item'][1]")
          .locator('[data-slot="form-message"]'),
      ).toHaveText("Username is not valid");
    });

    await test.step("A unique username is available", async () => {
      await username.fill(
        `e2e-free-${faker.string.alphanumeric(6).toLowerCase()}`,
      );
      await expect(
        sheet.getByText("All set! Your username is strong", { exact: true }),
      ).toBeVisible();
      await expect(
        sheet.getByText("Username is available", { exact: true }),
      ).toBeVisible();
    });
  });

  test("refuses a duplicate phone number or email", async ({ page }) => {
    const existing = await createUserViaApi({ usernamePrefix: "e2e-taken" });
    const details = newUserDetails();
    const password = "Ohcn@123";
    const sheet = await openAddUser(page);
    const create = sheet.getByRole("button", {
      name: "Create User",
      exact: true,
    });

    await fillNewUser(sheet, {
      ...details,
      phoneNumber: existing.phoneNumber.replace("+91", ""),
    });
    await sheet.locator('input[name="password"]').fill(password);
    await sheet.locator('input[name="c_password"]').fill(password);

    await test.step("A phone number in use is refused", async () => {
      await create.click();
      await expectToast(page, "Value error, Phone Number already exists");
      await expect(sheet).toBeVisible();
    });

    await test.step("An email in use is refused", async () => {
      await sheet
        .getByRole("textbox", { name: /^Phone Number/ })
        .fill(details.phoneNumber);
      await sheet.getByRole("textbox", { name: /^Email/ }).fill(existing.email);
      await create.click();
      await expectToast(page, "Value error, Email already exists");
      await expect(sheet).toBeVisible();
    });

    await test.step("No user was created", async () => {
      await expect(
        apiRequest(`/api/v1/users/${details.username}/`),
      ).rejects.toThrow(/404/);
    });
  });

  test("creates a user with an email invitation, listed as Never Logged In", async ({
    page,
  }) => {
    const details = newUserDetails();
    const sheet = await openAddUser(page);

    await test.step("Send email invitation hides the password fields", async () => {
      await expect(
        sheet.getByRole("radio", { name: /Set password now/ }),
      ).toBeChecked();
      await expect(sheet.locator('input[name="password"]')).toHaveCount(1);
      await sheet.getByRole("radio", { name: /Send email invitation/ }).check();
      await expect(
        sheet.getByText(
          "The user will receive an email with a link to set their password",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(sheet.locator('input[name="password"]')).toHaveCount(0);
      await expect(sheet.locator('input[name="c_password"]')).toHaveCount(0);
    });

    await test.step("Create the user", async () => {
      await fillNewUser(sheet, details);
      const created = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/users/" &&
          response.request().method() === "POST",
      );
      await sheet
        .getByRole("button", { name: "Create User", exact: true })
        .click();
      const response = await created;
      expect(response.status()).toBe(200);
      expect(response.request().postDataJSON().password).toBeUndefined();
      await expectToast(page, "User added successfully");
    });

    await test.step("Link the user and find them as Never Logged In", async () => {
      const link = page.getByRole("dialog");
      await expect(
        link.getByRole("heading", { name: "Link User to Organization" }),
      ).toBeVisible();
      await link
        .getByRole("combobox")
        .filter({ hasText: "Select Role" })
        .click();
      await page.getByPlaceholder("Search Roles").fill("Staff");
      await page.getByRole("option", { name: /^Staff/ }).click();
      await link
        .getByRole("button", { name: "Link to Organization", exact: true })
        .click();
      await expectToast(page, "User added to organization successfully");
      const row = page
        .getByRole("row")
        .filter({ hasText: `@${details.username}` });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("cell").nth(1)).toHaveText("Staff");
      await expect(row.getByRole("cell").nth(3)).toHaveText("Never Logged In");
    });
  });
});
