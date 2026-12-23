import { expect, test, type Page } from "@playwright/test";
import {
  expectSignInRefused,
  expectSignInSucceeds,
} from "tests/helper/accountSecurity";
import { createDepartment } from "tests/helper/facilitySeed";
import {
  createUserViaApi,
  linkUserToOrganization,
  type ApiUser,
} from "tests/helper/governanceApi";
import {
  createArea,
  deleteOrganizationIfPresent,
} from "tests/helper/governmentOrganization";
import { setFacilityOrganizationRole } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

// The admin (a superuser) deletes disposable users only. The admin's own
// account is opened read-only (the dialog is cancelled).
test.use({ storageState: "tests/.auth/user.json" });

const CONFIRMATION_TEXT = "Delete Account";

async function deleteFromSecurityTab(page: Page, user: ApiUser) {
  await page.goto(`/users/${user.username}/security`);
  const section = page.getByRole("region", {
    name: "Delete Account",
    exact: true,
  });
  await expect(
    page.getByRole("heading", { name: "Delete Account", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Deleting this account will remove all associated data and cannot be undone.",
      { exact: true },
    ),
  ).toBeVisible();
  // Another user's Security tab has no password or 2FA controls.
  await expect(
    page.getByRole("button", { name: "Update Password", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Two Factor Authentication" }),
  ).toHaveCount(0);

  await section
    .getByRole("button", { name: CONFIRMATION_TEXT, exact: true })
    .click();
  const dialog = page.getByRole("alertdialog", {
    name: "Verify Account Deletion request",
    exact: true,
  });
  const confirm = dialog.getByRole("button", {
    name: CONFIRMATION_TEXT,
    exact: true,
  });
  await expect(confirm).toBeDisabled();
  await dialog.getByPlaceholder(CONFIRMATION_TEXT).fill(CONFIRMATION_TEXT);
  const deleted = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/v1/users/${user.username}/` &&
      response.request().method() === "DELETE",
  );
  await confirm.click();
  expect((await deleted).ok()).toBe(true);
  await expectToast(page, "User Deleted Successfully");
  await expect(dialog).toBeHidden();
  // Care leaves the deleted profile (to the home page, with no history).
  await expect(page).not.toHaveURL(new RegExp(`/users/${user.username}`));
}

async function searchOrganizationUsers(
  page: Page,
  organizationId: string,
  username: string,
) {
  await page.goto(`/organization/${organizationId}/users`);
  const search = page.getByRole("textbox", { name: "Search by username" });
  const results = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/v1/organization/${organizationId}/users/` &&
      new URL(response.url()).searchParams.get("username") === username,
  );
  await search.fill(username);
  await results;
}

test.describe("Deactivate a user account", () => {
  // Areas below this worker's test district, deleted after each test: a new
  // top-level organization joins every superuser's Governance lists.
  const areaIds: string[] = [];

  test.afterEach(async () => {
    for (const id of areaIds.splice(0)) await deleteOrganizationIfPresent(id);
  });

  test("deleting a user who has signed in archives them and blocks sign-in", async ({
    page,
    browser,
    request,
  }) => {
    const facilityId = getFacilityId();
    const area = await createArea();
    areaIds.push(area.id);
    const department = await createDepartment(request, facilityId);
    const user = await createUserViaApi({ usernamePrefix: "e2e-archive" });
    await linkUserToOrganization(area.id, user.id, "Staff");
    await setFacilityOrganizationRole({
      userId: user.id,
      role: "Staff",
      facilityId,
      organizationId: department.id,
    });

    await test.step("The user signs in once", async () => {
      await expectSignInSucceeds(browser, user);
    });

    await test.step("The admin deletes the account from the Security tab", async () => {
      await deleteFromSecurityTab(page, user);
    });

    await test.step("The organization lists the user as Archived, with no View", async () => {
      await searchOrganizationUsers(page, area.id, user.username);
      const row = page
        .getByRole("row")
        .filter({ hasText: `@${user.username}` });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("cell").nth(3)).toHaveText("Archived");
      await expect(row.getByRole("link", { name: /^View / })).toHaveCount(0);
    });

    await test.step("The department card shows Archived in place of See Details", async () => {
      await page.goto(
        `/facility/${facilityId}/settings/departments/${department.id}/users`,
      );
      const card = page
        .locator('[data-slot="card"]')
        .filter({ hasText: user.username });
      await expect(card).toHaveCount(1);
      await expect(card).toContainText("Archived");
      await expect(card.getByRole("link", { name: "See Details" })).toHaveCount(
        0,
      );
    });

    await test.step("The archived user can no longer sign in", async () => {
      await expectSignInRefused(browser, user);
    });
  });

  test("deleting a user who never signed in removes them", async ({ page }) => {
    const area = await createArea();
    areaIds.push(area.id);
    const user = await createUserViaApi({ usernamePrefix: "e2e-remove" });
    await linkUserToOrganization(area.id, user.id, "Staff");

    await test.step("The user is listed as Never Logged In", async () => {
      await searchOrganizationUsers(page, area.id, user.username);
      const row = page
        .getByRole("row")
        .filter({ hasText: `@${user.username}` });
      await expect(row.getByRole("cell").nth(3)).toHaveText("Never Logged In");
    });

    await test.step("The admin deletes the account", async () => {
      await deleteFromSecurityTab(page, user);
    });

    await test.step("Care removes the user from the organization", async () => {
      await searchOrganizationUsers(page, area.id, user.username);
      await expect(
        page.getByRole("cell", { name: "No Users Found", exact: true }),
      ).toBeVisible();
      await expect(page.getByText(`@${user.username}`)).toHaveCount(0);
    });
  });

  test("on your own profile the confirm button reads Delete My Account", async ({
    page,
  }) => {
    const dialog = page.getByRole("alertdialog", {
      name: "Verify Account Deletion request",
      exact: true,
    });
    const confirm = dialog.getByRole("button", {
      name: "Delete My Account",
      exact: true,
    });

    await test.step("Open the deletion request on your own profile", async () => {
      await page.goto("/users/admin/security");
      await page
        .getByRole("region", { name: "Delete Account", exact: true })
        .getByRole("button", { name: CONFIRMATION_TEXT, exact: true })
        .click();
    });

    await test.step("The dialog offers a disabled Delete My Account", async () => {
      await expect(confirm).toBeDisabled();
      await expect(
        dialog.getByRole("button", { name: CONFIRMATION_TEXT, exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Cancel closes the dialog", async () => {
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
    });
  });
});
