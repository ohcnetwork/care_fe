import { expect, test, type Page } from "@playwright/test";
import {
  createServiceAccount,
  type ServiceAccount,
} from "tests/helper/governanceApi";
import {
  createArea,
  deleteOrganizationIfPresent,
} from "tests/helper/governmentOrganization";
import { findMembership, pickRole } from "tests/helper/responsibility";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

// Flow: "Change a service account's role or remove it", in a government
// organization. Each test uses its own organization.

test.use({ storageState: "tests/.auth/user.json" });

// Government organizations go below this worker's test district, never at
// the top level, where they would join every superuser's Governance tab.
// Each test deletes the ones it made.
const areas: string[] = [];

async function newArea(options: { parent?: string } = {}) {
  const area = await createArea(options);
  areas.push(area.id);
  return area;
}

test.afterEach(async () => {
  for (const id of areas.splice(0).reverse()) {
    await deleteOrganizationIfPresent(id);
  }
});

const fullName = (account: ServiceAccount) =>
  `${account.firstName} ${account.lastName}`;

const roleCell = (page: Page, account: ServiceAccount) =>
  page
    .getByRole("row")
    .filter({ hasText: `@${account.username}` })
    .getByRole("cell")
    .nth(1);

async function openServiceAccounts(page: Page, organizationId: string) {
  await page.goto(`/organization/${organizationId}/service_accounts`);
  await expect(
    page.getByRole("heading", { name: "Service accounts" }),
  ).toBeVisible();
}

async function openEditRole(page: Page, account: ServiceAccount) {
  await page
    .getByRole("button", { name: `Change role ${fullName(account)}` })
    .click();
  const sheet = page.getByRole("dialog", { name: "Edit User Role" });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe("Change or remove a service account in a government organization", () => {
  test("changes the role and removes the service account without deleting it", async ({
    page,
  }) => {
    const organization = await newArea();
    const account = await createServiceAccount({
      organizationId: organization.id,
      roleName: "Staff",
    });
    await openServiceAccounts(page, organization.id);
    await expect(roleCell(page, account)).toHaveText("Staff");

    await test.step("Update Role waits for a different role", async () => {
      const sheet = await openEditRole(page, account);
      await expect(
        sheet.getByText(account.username, { exact: true }),
      ).toBeVisible();
      await expect(sheet.getByText("Staff", { exact: true })).toBeVisible();
      const update = sheet.getByRole("button", { name: "Update Role" });
      await expect(update).toBeDisabled();
      await sheet.getByRole("combobox").click();
      await pickRole(page, "Nurse");
      await expect(update).toBeEnabled();
      await update.click();
      await expectAndDismissToast(page, "User role updated successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("The list shows the new role, also after a reload", async () => {
      await expect(roleCell(page, account)).toHaveText("Nurse");
      await page.reload();
      await expect(roleCell(page, account)).toHaveText("Nurse");
    });

    await test.step("Remove User takes it off the list", async () => {
      const sheet = await openEditRole(page, account);
      await sheet.getByRole("button", { name: "Remove User" }).click();
      const confirm = page.getByRole("alertdialog", {
        name: "Remove User from Organization",
      });
      await expect(confirm).toContainText("This action cannot be undone.");
      await confirm.getByRole("button", { name: "Remove" }).click();
      await expectToast(page, "User removed from organization successfully");
      await expect(page.getByText("No Users Found")).toBeVisible();
      expect(
        await findMembership(organization.id, account.username, {
          serviceAccount: true,
        }),
      ).toBeUndefined();
    });

    await test.step("The service account still exists", async () => {
      await page.goto(`/users/${account.username}`);
      await expect(
        page.getByRole("heading", { name: fullName(account), exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Service account", { exact: true }),
      ).toBeVisible();
    });
  });

  test("an Administrator cannot give a role with more access than their own", async ({
    browser,
  }) => {
    const organization = await newArea();
    const account = await createServiceAccount({
      organizationId: organization.id,
      roleName: "Volunteer",
    });
    const administrator = await createRoleUser({
      role: "Administrator",
      governmentOrganizationId: organization.id,
    });
    const { context, page } = await newSignedInPage(browser, administrator);
    try {
      await openServiceAccounts(page, organization.id);
      await expect(roleCell(page, account)).toHaveText("Volunteer");

      await test.step("Doctor is refused: it holds clinical permissions Administrator lacks", async () => {
        const sheet = await openEditRole(page, account);
        await sheet.getByRole("combobox").click();
        await pickRole(page, "Doctor");
        await sheet.getByRole("button", { name: "Update Role" }).click();
        await expectToast(
          page,
          "User does not have permission for this action",
        );
        await expect(sheet).toBeVisible();

        await page.reload();
        await expect(roleCell(page, account)).toHaveText("Volunteer");
        expect(
          (
            await findMembership(organization.id, account.username, {
              serviceAccount: true,
            })
          )?.role.name,
        ).toBe("Volunteer");
      });

      await test.step("Administrator, a role the giver holds, is accepted", async () => {
        const sheet = await openEditRole(page, account);
        await sheet.getByRole("combobox").click();
        await pickRole(page, "Administrator");
        await sheet.getByRole("button", { name: "Update Role" }).click();
        await expectToast(page, "User role updated successfully");
        await expect(sheet).toBeHidden();
        await expect(roleCell(page, account)).toHaveText("Administrator");
      });
    } finally {
      await context.close();
    }
  });
});
