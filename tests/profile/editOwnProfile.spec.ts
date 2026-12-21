import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { parsePhoneNumberWithError } from "libphonenumber-js";
import {
  createArea,
  deleteOrganizationIfPresent,
  FIXTURE_STATE,
  testDistrict,
} from "tests/helper/governmentOrganization";
import {
  createRoleUser,
  newSignedInPage,
  type RoleUser,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

// Each test edits the profile of its own disposable Staff user only.

function editUserSheet(page: Page) {
  return page.getByRole("dialog", { name: "Edit User", exact: true });
}

function profileRegion(page: Page, name: string) {
  return page.getByRole("region", { name, exact: true });
}

/** The validation message under a field of the Edit User form. */
function fieldMessage(field: Locator) {
  return field
    .locator("xpath=ancestor::*[@data-slot='form-item'][1]")
    .locator('[data-slot="form-message"]');
}

/** A unique Indian mobile number, and how Care shows it on a profile. */
function newMobileNumber() {
  const e164 = `+919${faker.string.numeric(9)}`;
  return { e164, shown: parsePhoneNumberWithError(e164).formatInternational() };
}

async function openOwnProfile(page: Page, user: RoleUser) {
  await page.goto(`/users/${user.username}`);
  await expect(profileRegion(page, "Personal Information")).toContainText(
    user.firstName,
  );
}

test.describe("Edit your own profile", () => {
  test("a staff user updates their personal and contact details, and others see them", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff", gender: "male" });
    const colleague = await createRoleUser({ role: "Staff" });
    // Below this worker's test district: a top-level area would join every
    // superuser's Governance tab.
    const district = await testDistrict();
    const area = await createArea({
      name: `E2E Area ${faker.string.alphanumeric(8)}`,
    });
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const phone = newMobileNumber();
    const { context, page } = await newSignedInPage(browser, user);
    try {
      try {
        await openOwnProfile(page, user);
        const sheet = editUserSheet(page);
        const update = sheet.getByRole("button", {
          name: "Update User",
          exact: true,
        });

        await test.step("Edit opens the form; Update User waits for a change", async () => {
          await expect(
            page.getByRole("button", { name: "Edit User", exact: true }),
          ).toBeVisible();
          await page
            .getByRole("button", {
              name: "Edit Contact Information",
              exact: true,
            })
            .click();
          await expect(sheet).toBeVisible();
          await expect(
            sheet.getByRole("textbox", { name: "First Name *", exact: true }),
          ).toHaveValue(user.firstName);
          await expect(update).toBeDisabled();
        });

        await test.step("Username and email cannot be edited", async () => {
          await expect(
            sheet.getByRole("textbox", { name: /^Username/ }),
          ).toHaveCount(0);
          await expect(
            sheet.getByRole("textbox", { name: /^Email/ }),
          ).toHaveCount(0);
        });

        await test.step("Change the name and the gender", async () => {
          await sheet
            .getByRole("textbox", { name: "First Name *", exact: true })
            .fill(firstName);
          await sheet
            .getByRole("textbox", { name: "Last Name *", exact: true })
            .fill(lastName);
          await sheet
            .getByRole("radio", { name: "Female", exact: true })
            .check();
          await expect(update).toBeEnabled();
        });

        await test.step("An invalid phone number is refused", async () => {
          const phoneField = sheet.getByRole("textbox", {
            name: "Phone Number *",
            exact: true,
          });
          await phoneField.fill("+91123");
          await update.click();
          await expect(fieldMessage(phoneField)).toHaveText(
            "Entered phone number is not valid",
          );
          await expect(sheet).toBeVisible();
          await phoneField.fill(phone.e164);
          await expect(fieldMessage(phoneField)).toHaveCount(0);
        });

        await test.step("Choose the government organization", async () => {
          // One level at a time: the state, the district, then the area.
          // Each list closes before the next level opens, so the search
          // never goes to the list of the level above.
          const search = page.getByRole("combobox", {
            name: "Search option...",
            exact: true,
          });
          for (const level of [FIXTURE_STATE, district.name, area.name]) {
            await sheet
              .getByRole("combobox")
              .filter({ hasText: "Select..." })
              .click();
            await search.fill(level);
            await page
              .getByRole("option", { name: level, exact: true })
              .click();
            await expect(
              sheet.getByRole("combobox").filter({ hasText: level }),
            ).toBeVisible();
            await expect(search).toBeHidden();
          }
        });

        await test.step("Update User saves the changes", async () => {
          const saved = page.waitForResponse(
            (response) =>
              new URL(response.url()).pathname ===
                `/api/v1/users/${user.username}/` &&
              response.request().method() === "PUT",
          );
          await update.click();
          expect((await saved).status()).toBe(200);
          await expectToast(page, "User updated successfully");
          await expect(sheet).toBeHidden();
        });

        await test.step("The profile shows the new details, also after a reload", async () => {
          for (const reload of [false, true]) {
            if (reload) await page.reload();
            const personal = profileRegion(page, "Personal Information");
            await expect(personal).toContainText(firstName);
            await expect(personal).toContainText(lastName);
            await expect(personal).toContainText("Female");
            await expect(profileRegion(page, "Contact")).toContainText(
              phone.shown,
            );
            await expect(profileRegion(page, "Contact")).toContainText(
              user.email,
            );
            await expect(
              profileRegion(page, "Location Information"),
            ).toContainText(area.name);
          }
        });
      } finally {
        await context.close();
      }

      await test.step("Another staff user sees the new details but cannot edit them", async () => {
        const other = await newSignedInPage(browser, colleague);
        try {
          await other.page.goto(`/users/${user.username}`);
          const personal = profileRegion(other.page, "Personal Information");
          await expect(personal).toContainText(firstName);
          await expect(personal).toContainText(lastName);
          await expect(profileRegion(other.page, "Contact")).toContainText(
            phone.shown,
          );
          await expect(
            other.page.getByRole("button", { name: "Edit User", exact: true }),
          ).toHaveCount(0);
          await expect(
            other.page.getByRole("button", {
              name: "Edit Personal Information",
              exact: true,
            }),
          ).toHaveCount(0);
        } finally {
          await other.context.close();
        }
      });
    } finally {
      await deleteOrganizationIfPresent(area.id);
    }
  });

  test("qualifications cannot be added when no degrees are set up or they fail to load", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);
    let degreesResponse: { status: number; json: unknown } = {
      status: 200,
      json: [],
    };
    await page.route("**/api/v1/users/degrees/", (route) =>
      route.fulfill(degreesResponse),
    );

    async function openQualifications() {
      const qualifications = profileRegion(page, "Qualifications");
      await expect(qualifications).toContainText("No qualifications added.");
      await qualifications
        .getByRole("button", { name: "Add qualification", exact: true })
        .click();
      const list = editUserSheet(page).getByRole("group", {
        name: "Qualifications",
        exact: true,
      });
      await expect(list).toBeVisible();
      return list;
    }

    try {
      await test.step("No degrees configured", async () => {
        await openOwnProfile(page, user);
        const list = await openQualifications();
        await expect(
          list.getByText(
            "No degrees have been configured for this deployment.",
            {
              exact: true,
            },
          ),
        ).toBeVisible();
        await expect(
          list.getByRole("button", { name: "Add qualification", exact: true }),
        ).toBeDisabled();
      });

      await test.step("The degrees cannot be loaded", async () => {
        degreesResponse = { status: 500, json: { detail: "Server error" } };
        await openOwnProfile(page, user);
        const list = await openQualifications();
        await expect(list.getByRole("alert")).toContainText(
          "Could not load available degrees.",
        );
        await expect(
          list.getByRole("button", { name: "Add qualification", exact: true }),
        ).toBeDisabled();
      });
    } finally {
      await context.close();
    }
  });
});
