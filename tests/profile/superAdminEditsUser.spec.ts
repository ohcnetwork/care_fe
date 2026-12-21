import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import { homeGreeting } from "tests/helper/accountSecurity";
import {
  apiRequest,
  newSignedInPage,
  type Credentials,
} from "tests/helper/roleUser";
import { DEFAULT_DISPOSABLE_USER_PASSWORD } from "tests/helper/user";

/**
 * A super admin edits another user's name and a qualification from the
 * user's page, and the user sees the new values when signed in.
 */

test.use({ storageState: "tests/.auth/user.json" });

/** A qualification degree, as `/api/v1/users/degrees/` lists it. */
interface Code {
  code: string;
  system: string;
  display?: string;
}

const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

interface EditedUser extends Credentials {
  firstName: string;
  lastName: string;
}

async function createQualifiedUser(
  degree: Code,
  registrationNumber: string,
): Promise<EditedUser> {
  const username = `e2e-edited-${faker.string.alphanumeric(8).toLowerCase()}`;
  const user = {
    username,
    password: DEFAULT_DISPOSABLE_USER_PASSWORD,
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
  };
  await apiRequest("/api/v1/users/", {
    body: {
      username,
      password: user.password,
      first_name: user.firstName,
      last_name: user.lastName,
      email: `${username}@example.test`,
      phone_number: `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`,
      gender: "non_binary",
      role_orgs: [],
      qualification: [
        {
          degree: { code: degree.code, system: degree.system },
          issuer: "Test Council",
          registration_number: registrationNumber,
        },
      ],
    },
  });
  return user;
}

/** The profile shows the first name and the one registration number. */
async function expectProfileValues(
  page: Page,
  firstName: string,
  registrationNumber: string,
  oldRegistrationNumber: string,
) {
  await expect(region(page, "Personal Information")).toContainText(firstName);
  const qualifications = region(page, "Qualifications");
  await expect(qualifications).toContainText(registrationNumber);
  await expect(qualifications).not.toContainText(oldRegistrationNumber);
}

test.describe("Super admin edits another user", () => {
  test("the new first name and registration number show after a reload and to the user", async ({
    page,
    browser,
  }) => {
    const degrees = await apiRequest<Code[]>("/api/v1/users/degrees/");
    test.skip(
      !degrees.length,
      "This deployment has no qualification degrees configured",
    );
    const oldRegistration = `REG-${faker.string.alphanumeric(8)}`;
    const newRegistration = `REG-${faker.string.alphanumeric(8)}`;
    const newFirstName = `Edited${faker.string.alpha(6)}`;
    const user = await createQualifiedUser(degrees[0], oldRegistration);

    await page.goto(`/users/${user.username}`);
    await expectProfileValues(
      page,
      user.firstName,
      oldRegistration,
      newRegistration,
    );

    await test.step("Edit User: change the first name and the registration number", async () => {
      await page
        .getByRole("button", { name: "Edit User", exact: true })
        .click();
      const sheet = page.getByRole("dialog", {
        name: "Edit User",
        exact: true,
      });
      await sheet
        .getByRole("textbox", { name: /^First Name/ })
        .fill(newFirstName);
      const registration = sheet
        .getByRole("group", { name: "Qualification 1", exact: true })
        .getByRole("textbox", { name: "Registration number", exact: true });
      await expect(registration).toHaveValue(oldRegistration);
      await registration.fill(newRegistration);

      const saved = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            `/api/v1/users/${user.username}/` &&
          response.request().method() === "PUT",
      );
      await sheet
        .getByRole("button", { name: "Update User", exact: true })
        .click();
      expect((await saved).ok()).toBe(true);
      await expect(sheet).toBeHidden();
    });

    await test.step("The profile shows the new values after a reload", async () => {
      await page.reload();
      await expectProfileValues(
        page,
        newFirstName,
        newRegistration,
        oldRegistration,
      );
    });

    await test.step("The user sees them when signed in", async () => {
      const { context, page: userPage } = await newSignedInPage(browser, user);
      try {
        await userPage.goto("/");
        await expect(homeGreeting(userPage)).toContainText(newFirstName);
        await userPage.goto(`/users/${user.username}`);
        await expectProfileValues(
          userPage,
          newFirstName,
          newRegistration,
          oldRegistration,
        );
      } finally {
        await context.close();
      }
    });
  });
});
