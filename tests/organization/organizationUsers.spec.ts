import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { parsePhoneNumberWithError } from "libphonenumber-js";
import {
  type ApiUser,
  createUserViaApi,
  linkUserToOrganization,
} from "tests/helper/governanceApi";
import {
  bodyRows,
  createArea,
  deleteOrganizationIfPresent,
  openLinkUser,
  pickLinkUser,
  submitLinkUser,
  userRow,
} from "tests/helper/governmentOrganization";
import { findMembership, pickRole } from "tests/helper/responsibility";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Flows: "Assign a role to a user", "Change or remove a user's role" and
// "Search for a user", in the Users tab of a government organization. Each
// test makes its own organization below the fixture district; deleting it
// afterwards removes its memberships.

const GOVERNMENT_ROLES = [
  "Volunteer",
  "Doctor",
  "Nurse",
  "Staff",
  "Administrator",
];

const roleCell = (row: Locator) => row.getByRole("cell").nth(1);

const fullName = (user: ApiUser) => `${user.firstName} ${user.lastName}`;

async function openUsers(
  page: Page,
  organization: { id: string; name: string },
) {
  await page.goto(`/organization/${organization.id}/users`);
  await expect(
    page.getByRole("columnheader", { name: `Role in ${organization.name}` }),
  ).toBeVisible();
}

async function searchUsername(page: Page, text: string) {
  await page.getByRole("textbox", { name: "Search by username" }).fill(text);
  await expect(page).toHaveURL(
    new RegExp(`[?&]name=${encodeURIComponent(text)}(&|$)`),
  );
}

/** Opens Change role in the row of `user`; returns the Edit User Role sheet. */
async function openChangeRole(page: Page, user: ApiUser) {
  await page
    .getByRole("button", { name: `Change role ${fullName(user)}` })
    .click();
  const sheet = page.getByRole("dialog", { name: "Edit User Role" });
  await expect(sheet).toBeVisible();
  return sheet;
}

async function removeFromOrganization(page: Page, user: ApiUser) {
  const sheet = await openChangeRole(page, user);
  await sheet.getByRole("button", { name: "Remove User" }).click();
  const confirm = page.getByRole("alertdialog", {
    name: "Remove User from Organization",
  });
  await expect(confirm).toContainText(
    `Are you sure you want to remove ${fullName(user)} from this organization? This action cannot be undone.`,
  );
  await confirm.getByRole("button", { name: "Remove" }).click();
  await expectToast(page, "User removed from organization successfully");
}

test.describe("Users of a government organization", () => {
  test("links an existing user with a government role", async ({ page }) => {
    const area = await createArea();
    const person = await createUserViaApi();
    try {
      await openUsers(page, area);
      await expect(page.getByText("No Users Found")).toBeVisible();
      const { sheet, submit } = await openLinkUser(page);

      await test.step("The picker shows the person's username and phone number", async () => {
        await expect(submit).toBeDisabled();
        await pickLinkUser(page, sheet, person.username);
        await expect(
          sheet.getByText(
            parsePhoneNumberWithError(person.phoneNumber).formatInternational(),
          ),
        ).toBeVisible();
        await expect(submit).toBeDisabled();
      });

      await test.step("Only government roles are offered", async () => {
        await sheet
          .getByRole("combobox")
          .filter({ hasText: "Select Role" })
          .click();
        const roleSearch = page.getByRole("combobox", { name: "Search Roles" });
        for (const role of GOVERNMENT_ROLES) {
          await roleSearch.fill(role);
          await expect(
            page.getByRole("option", { name: new RegExp(`^${role}\\b`) }),
          ).toBeVisible();
        }
        // Facility-only roles and responsibility designations are not offered.
        for (const role of [
          "Facility Admin",
          "Pharmacist",
          "Manager",
          "Member",
        ]) {
          await roleSearch.fill(role);
          await expect(page.getByText("No roles found")).toBeVisible();
        }
        await roleSearch.fill("Admin");
        await expect(
          page.getByRole("option", { name: /^Administrator\b/ }),
        ).toBeVisible();
        await expect(
          page.getByRole("option", { name: /^Admin\b/ }),
        ).toHaveCount(0);
        await pickRole(page, "Nurse");
      });

      await test.step("Link the person as Nurse", async () => {
        await expect(submit).toBeEnabled();
        await submit.click();
        await expectToast(page, "User added to organization successfully");
        await expect(sheet).toBeHidden();
        const cells = userRow(page, person.username).getByRole("cell");
        await expect(cells.nth(0)).toContainText(fullName(person));
        await expect(cells.nth(1)).toHaveText("Nurse");
        await expect(cells.nth(2)).toHaveText("Never");
        await expect(cells.nth(3)).toHaveText("Never Logged In");
      });

      await test.step("The membership is kept after a reload", async () => {
        await page.reload();
        await expect(roleCell(userRow(page, person.username))).toHaveText(
          "Nurse",
        );
      });
    } finally {
      await deleteOrganizationIfPresent(area.id);
    }
  });

  test("refuses a user already linked here, in a parent or in a child organization", async ({
    page,
  }) => {
    const parent = await createArea();
    const child = await createArea({ parent: parent.id });
    const inParent = await createUserViaApi();
    await linkUserToOrganization(parent.id, inParent.id, "Staff");
    const inChild = await createUserViaApi();
    await linkUserToOrganization(child.id, inChild.id, "Staff");

    async function expectRefused(
      organization: { id: string; name: string },
      user: ApiUser,
      message: string,
    ) {
      await openUsers(page, organization);
      const { sheet } = await submitLinkUser(page, user.username, "Volunteer");
      await expectAndDismissToast(page, message);
      await expect(sheet).toBeVisible();
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(sheet).toBeHidden();
    }

    try {
      await test.step("Already linked to this organization", async () => {
        await expectRefused(
          parent,
          inParent,
          "User association already exists",
        );
        await expect(roleCell(userRow(page, inParent.username))).toHaveText(
          "Staff",
        );
      });

      await test.step("Already linked to a parent organization", async () => {
        await expectRefused(
          child,
          inParent,
          "User is already linked to a parent organization",
        );
        await expect(userRow(page, inParent.username)).toHaveCount(0);
      });

      await test.step("Already linked to a child organization", async () => {
        await expectRefused(
          parent,
          inChild,
          "User has association to some child organization",
        );
        await expect(userRow(page, inParent.username)).toBeVisible();
        await expect(userRow(page, inChild.username)).toHaveCount(0);
      });
    } finally {
      await deleteOrganizationIfPresent(child.id);
      await deleteOrganizationIfPresent(parent.id);
    }
  });

  test("changes a member's role and removes them", async ({ page }) => {
    const area = await createArea();
    const person = await createUserViaApi();
    await linkUserToOrganization(area.id, person.id, "Volunteer");
    try {
      await openUsers(page, area);

      await test.step("Edit User Role shows the member", async () => {
        const sheet = await openChangeRole(page, person);
        await expect(sheet.getByText(fullName(person))).toBeVisible();
        await expect(sheet.getByText("Username")).toBeVisible();
        await expect(
          sheet.getByText(person.username, { exact: true }),
        ).toBeVisible();
        await expect(sheet.getByText("Current Role")).toBeVisible();
        await expect(
          sheet.getByText("Volunteer", { exact: true }),
        ).toBeVisible();
        await expect(sheet.getByText("Last Login")).toBeVisible();
      });

      await test.step("Update Role needs a different role", async () => {
        const sheet = page.getByRole("dialog", { name: "Edit User Role" });
        const update = sheet.getByRole("button", { name: "Update Role" });
        await expect(update).toBeDisabled();
        await sheet.getByRole("combobox").click();
        await pickRole(page, "Volunteer");
        await expect(update).toBeDisabled();
        await sheet.getByRole("combobox").click();
        await pickRole(page, "Staff");
        await expect(update).toBeEnabled();
        await update.click();
        await expectToast(page, "User role updated successfully");
        await expect(sheet).toBeHidden();
        await expect(roleCell(userRow(page, person.username))).toHaveText(
          "Staff",
        );
        await page.reload();
        await expect(roleCell(userRow(page, person.username))).toHaveText(
          "Staff",
        );
      });

      await test.step("Remove the member", async () => {
        await removeFromOrganization(page, person);
        await expect(page.getByText("No Users Found")).toBeVisible();
        await page.reload();
        await expect(page.getByText("No Users Found")).toBeVisible();
        expect(await findMembership(area.id, person.username)).toBeUndefined();
      });
    } finally {
      await deleteOrganizationIfPresent(area.id);
    }
  });

  test("a person removed from an organization loses access to it", async ({
    page,
    browser,
  }) => {
    const area = await createArea();
    const person = await createUserViaApi();
    await linkUserToOrganization(area.id, person.id, "Volunteer");
    const { context, page: personPage } = await newSignedInPage(
      browser,
      person,
    );
    try {
      await test.step("As a member, the person opens the organization's users", async () => {
        await personPage.goto("/");
        await personPage.getByRole("tab", { name: "Governance" }).click();
        await personPage
          .getByRole("link")
          .filter({ hasText: area.name })
          .click();
        await expect(
          personPage.getByRole("heading", { name: area.name, level: 1 }),
        ).toBeVisible();
        await personPage.getByRole("tab", { name: "Users" }).click();
        await expect(roleCell(userRow(personPage, person.username))).toHaveText(
          "Volunteer",
        );
      });

      await test.step("The admin removes the person", async () => {
        await openUsers(page, area);
        await removeFromOrganization(page, person);
      });

      await test.step("Signed in again, the person has no access", async () => {
        await personPage.goto("/");
        await expect(
          personPage.getByRole("heading", { level: 1, name: person.firstName }),
        ).toBeVisible();
        await expect(
          personPage.getByRole("tab", { name: "Governance" }),
        ).toHaveCount(0);

        await personPage.goto(`/organization/${area.id}/users`);
        await expectToast(
          personPage,
          "User does not have the required permission to list users",
        );
        await expect(personPage.getByText("No Users Found")).toBeVisible();
        await expect(personPage.getByRole("tab")).toHaveCount(0);
      });
    } finally {
      await context.close();
      await deleteOrganizationIfPresent(area.id);
    }
  });

  test("an Administrator cannot give a role with more access than their own", async ({
    browser,
  }) => {
    // Doctor holds clinical permissions that Administrator does not;
    // Volunteer holds a subset of Administrator's.
    const area = await createArea();
    const administrator = await createRoleUser({
      role: "Administrator",
      governmentOrganizationId: area.id,
    });
    const colleague = await createUserViaApi();
    await linkUserToOrganization(area.id, colleague.id, "Staff");
    const target = await createUserViaApi();
    const { context, page } = await newSignedInPage(browser, administrator);
    try {
      await openUsers(page, area);

      await test.step("Linking a person as Doctor is refused", async () => {
        const { sheet } = await submitLinkUser(page, target.username, "Doctor");
        await expectAndDismissToast(
          page,
          "User does not have permission for this action",
        );
        await expect(sheet).toBeVisible();
        await expect(userRow(page, target.username)).toHaveCount(0);
        expect(await findMembership(area.id, target.username)).toBeUndefined();
      });

      await test.step("Linking the person as Volunteer works", async () => {
        const sheet = page.getByRole("dialog", {
          name: "Link User to Organization",
        });
        await sheet.getByRole("combobox").filter({ hasText: "Doctor" }).click();
        await pickRole(page, "Volunteer");
        await sheet
          .getByRole("button", { name: "Link to Organization" })
          .click();
        await expectAndDismissToast(
          page,
          "User added to organization successfully",
        );
        await expect(sheet).toBeHidden();
        await expect(roleCell(userRow(page, target.username))).toHaveText(
          "Volunteer",
        );
      });

      await test.step("Changing the person's role to Doctor is refused", async () => {
        const sheet = await openChangeRole(page, target);
        await sheet.getByRole("combobox").click();
        await pickRole(page, "Doctor");
        await sheet.getByRole("button", { name: "Update Role" }).click();
        await expectToast(
          page,
          "User does not have permission for this action",
        );
        await sheet.getByRole("button", { name: "Close" }).click();
        await page.reload();
        await expect(roleCell(userRow(page, target.username))).toHaveText(
          "Volunteer",
        );
      });

      await test.step("Edit User shows only on the Administrator's own row", async () => {
        const own = await openChangeRole(page, administrator);
        await expect(
          own.getByRole("button", { name: "Edit User" }),
        ).toBeVisible();
        await own.getByRole("button", { name: "Close" }).click();
        await expect(own).toBeHidden();

        const other = await openChangeRole(page, colleague);
        await expect(
          other.getByRole("button", { name: "Remove User" }),
        ).toBeVisible();
        await expect(
          other.getByRole("button", { name: "Edit User" }),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
      await deleteOrganizationIfPresent(area.id);
    }
  });

  test("Link User and Change role are hidden without the manage permission", async ({
    browser,
  }) => {
    const area = await createArea();
    const staff = await createRoleUser({
      role: "Staff",
      governmentOrganizationId: area.id,
    });
    const colleague = await createUserViaApi();
    await linkUserToOrganization(area.id, colleague.id, "Nurse");
    const { context, page } = await newSignedInPage(browser, staff);
    try {
      await openUsers(page, area);
      await expect(roleCell(userRow(page, colleague.username))).toHaveText(
        "Nurse",
      );
      await expect(roleCell(userRow(page, staff.username))).toHaveText("Staff");
      await expect(
        page.getByRole("link", { name: `View ${fullName(colleague)}` }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Link User" })).toHaveCount(
        0,
      );
      await expect(page.getByRole("button", { name: "Add User" })).toHaveCount(
        0,
      );
      await expect(
        page.getByRole("button", { name: /^Change role/ }),
      ).toHaveCount(0);
    } finally {
      await context.close();
      await deleteOrganizationIfPresent(area.id);
    }
  });

  test("searches users by username and full phone number, 15 a page", async ({
    page,
  }) => {
    const area = await createArea();
    const prefix = `e2e-os${faker.string.alphanumeric({ length: 6, casing: "lower" })}`;
    const people: ApiUser[] = [];
    for (let index = 0; index < 16; index += 1) {
      const person = await createUserViaApi({ usernamePrefix: prefix });
      await linkUserToOrganization(area.id, person.id, "Volunteer");
      people.push(person);
    }
    const target = people[0];
    /** The usernames listed on the current page ("@username" lines). */
    const listedUsernames = async () =>
      (
        await bodyRows(page)
          .getByText(new RegExp(`^@${prefix}`))
          .allTextContents()
      ).map((text) => text.slice(1));
    try {
      await openUsers(page, area);

      await test.step("15 users a page", async () => {
        await expect(bodyRows(page)).toHaveCount(15);
        const firstPage = await listedUsernames();
        await page.getByRole("button", { name: "Go to page 2" }).click();
        await expect(page).toHaveURL(/[?&]page=2(&|$)/);
        await expect(bodyRows(page)).toHaveCount(1);
        const secondPage = await listedUsernames();
        expect([...firstPage, ...secondPage].sort()).toEqual(
          people.map((person) => person.username).sort(),
        );
      });

      await test.step("Username search matches part of a username", async () => {
        await searchUsername(page, target.username.slice(0, -3));
        await expect(bodyRows(page)).toHaveCount(1);
        const cells = userRow(page, target.username).getByRole("cell");
        await expect(cells.nth(1)).toHaveText("Volunteer");
        await expect(cells.nth(3)).toHaveText("Never Logged In");

        await searchUsername(page, `${prefix}zz`);
        await expect(page.getByText("No Users Found")).toBeVisible();
      });

      await test.step("Phone search needs the full number", async () => {
        await page.getByRole("combobox", { name: "Search by" }).click();
        await page.getByRole("option", { name: "Phone Number" }).click();
        const phone = page.getByRole("textbox", {
          name: "Search by phone number",
        });
        const national = target.phoneNumber.replace(/^\+91/, "");

        await phone.fill(national.slice(0, 6));
        await expect(bodyRows(page)).toHaveCount(15);
        await expect(page).not.toHaveURL(/phone_number=/);

        await phone.fill(national);
        await expect(page).toHaveURL(/[?&]phone_number=/);
        await expect(bodyRows(page)).toHaveCount(1);
        await expect(userRow(page, target.username)).toBeVisible();
      });
    } finally {
      await deleteOrganizationIfPresent(area.id);
    }
  });
});
