import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createArea,
  deleteOrganizationIfPresent,
} from "tests/helper/governmentOrganization";
import { expectToast } from "tests/helper/ui";
import { DEFAULT_DISPOSABLE_USER_PASSWORD } from "tests/helper/user";

test.use({ storageState: "tests/.auth/user.json" });

// Add User's Professional profile: a qualification and a preferred language
// entered on creation show on the new user's profile. The user is created in
// an area of the spec's own, whose Users list no other spec reads.

async function openAddUser(page: Page, organizationId: string) {
  await page.goto(`/organization/${organizationId}/users`);
  await page.getByRole("button", { name: "Add User", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(
    sheet.getByRole("heading", { name: "Add New User", exact: true }),
  ).toBeVisible();
  return sheet;
}

test.describe("Add User: professional profile", () => {
  let organizationId: string | undefined;

  test.afterEach(async () => {
    if (organizationId) await deleteOrganizationIfPresent(organizationId);
    organizationId = undefined;
  });

  test("a qualification and a preferred language show on the new user's profile", async ({
    page,
  }) => {
    organizationId = (await createArea()).id;
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const username = `e2e-prof-${faker.string.alphanumeric(6).toLowerCase()}`;
    const issuer = `E2E Medical Council ${faker.string.alphanumeric(4)}`;
    const registrationNumber = `REG-${faker.string.numeric(8)}`;
    const sheet = await openAddUser(page, organizationId);

    await test.step("Fill the personal, sign-in and contact details", async () => {
      await sheet.getByRole("textbox", { name: /^First Name/ }).fill(firstName);
      await sheet.getByRole("textbox", { name: /^Last Name/ }).fill(lastName);
      await sheet.getByRole("textbox", { name: /^Username/ }).fill(username);
      await sheet
        .locator('input[name="password"]')
        .fill(DEFAULT_DISPOSABLE_USER_PASSWORD);
      await sheet
        .locator('input[name="c_password"]')
        .fill(DEFAULT_DISPOSABLE_USER_PASSWORD);
      await sheet
        .getByRole("textbox", { name: /^Email/ })
        .fill(`${username}@example.test`);
      await sheet
        .getByRole("textbox", { name: /^Phone Number/ })
        .fill(`9${faker.string.numeric(9)}`);
      await sheet
        .getByRole("radio", { name: "Non Binary", exact: true })
        .check();
    });

    await test.step("Add a preferred language", async () => {
      await sheet.getByRole("button", { name: "Add language" }).click();
      const language = sheet.getByRole("group", {
        name: "Language 1",
        exact: true,
      });
      await language.getByRole("combobox", { name: "Language" }).click();
      await page
        .getByPlaceholder("Search languages", { exact: true })
        .fill("Malayalam");
      await page
        .getByRole("option", { name: "Malayalam", exact: true })
        .click();
      await expect(
        language.getByRole("combobox", { name: "Language" }),
      ).toHaveText("Malayalam");
      const preferred = language.getByRole("switch", {
        name: "Preferred language",
      });
      await preferred.click();
      await expect(preferred).toBeChecked();
    });

    await test.step("Add a qualification", async () => {
      await sheet.getByRole("button", { name: "Add qualification" }).click();
      const qualification = sheet.getByRole("group", {
        name: "Qualification 1",
        exact: true,
      });
      await qualification.getByRole("combobox", { name: "Degree" }).click();
      await page.getByPlaceholder("Search degrees").fill("MBBS");
      await page.getByRole("option", { name: "MBBS", exact: true }).click();
      await expect(
        qualification.getByRole("combobox", { name: "Degree" }),
      ).toHaveText("MBBS");
      await qualification
        .getByRole("textbox", { name: "Issuing authority" })
        .fill(issuer);
      await qualification
        .getByRole("textbox", { name: "Registration number" })
        .fill(registrationNumber);
    });

    await test.step("Create the user and link them to the organization", async () => {
      await sheet
        .getByRole("button", { name: "Create User", exact: true })
        .click();
      await expectToast(page, "User added successfully");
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
    });

    await test.step("The profile shows the qualification and the language", async () => {
      await page.goto(`/users/${username}`);
      const qualifications = page.getByRole("region", {
        name: "Qualifications",
        exact: true,
      });
      await expect(qualifications.getByRole("listitem")).toHaveCount(1);
      await expect(
        qualifications.getByText("MBBS", { exact: true }),
      ).toBeVisible();
      await expect(
        qualifications.getByText(issuer, { exact: true }),
      ).toBeVisible();
      await expect(
        qualifications.getByText(registrationNumber, { exact: true }),
      ).toBeVisible();

      const languages = page.getByRole("region", {
        name: "Languages",
        exact: true,
      });
      await expect(languages.getByRole("listitem")).toHaveCount(1);
      await expect(
        languages.getByText("Malayalam", { exact: true }),
      ).toBeVisible();
      await expect(
        languages.getByText("Preferred language", { exact: true }),
      ).toBeVisible();
    });
  });
});
