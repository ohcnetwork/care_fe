import { type Page, expect, test } from "@playwright/test";
import { createDepartment } from "tests/helper/facilitySeed";
import { createServiceAccount } from "tests/helper/governanceApi";
import { pickRole } from "tests/helper/responsibility";
import { apiRequest, setFacilityOrganizationRole } from "tests/helper/roleUser";
import {
  fillServiceAccountForm,
  newServiceAccountDetails,
} from "tests/helper/serviceAccounts";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

// Flows: "Create a service account", "Add a service account to an
// organization or department" and "Change a service account's role or
// remove it", in a department. Each test uses its own department of the
// fixture facility.

test.use({ storageState: "tests/.auth/user.json" });

async function openServiceAccountsTab(
  page: Page,
  facilityId: string,
  departmentId: string,
) {
  await page.goto(
    `/facility/${facilityId}/settings/departments/${departmentId}/service_accounts`,
  );
  await expect(
    page.getByRole("tab", { name: "Service accounts" }),
  ).toHaveAttribute("aria-selected", "true");
}

/** The card of a service account on the tab, found by its username. */
const accountCard = (page: Page, username: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByText(username, { exact: true }) });

test.describe("Service accounts of a department", () => {
  test("creates and links a service account in a department", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId);
    const account = newServiceAccountDetails();
    await openServiceAccountsTab(page, facilityId, department.id);
    await expect(page.getByText("No service accounts found")).toBeVisible();

    await test.step("Create the service account", async () => {
      await page.getByRole("button", { name: "Add Service Account" }).click();
      const sheet = page.getByRole("dialog", {
        name: "Add New Service Account",
      });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByText("Password Setup Method")).toHaveCount(0);
      await fillServiceAccountForm(sheet, account);
      await sheet
        .getByRole("button", { name: "Create Service Account" })
        .click();
      await expectAndDismissToast(page, "Service account created successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("Give it a role in the department", async () => {
      const link = page.getByRole("dialog", {
        name: "Link Service Account to Facility",
      });
      await expect(link).toBeVisible();
      await expect(
        link.getByText(account.username, { exact: true }),
      ).toBeVisible();
      await link
        .getByRole("combobox")
        .filter({ hasText: "Select Role" })
        .click();
      // A department offers Volunteer, Doctor, Nurse, Staff, Pharmacist,
      // Administrator and Facility Admin. The list shows the newest roles
      // first, 10 at a time, and other specs add Facility roles, so each is
      // looked up by name.
      for (const role of [
        "Volunteer",
        "Doctor",
        "Nurse",
        "Staff",
        "Pharmacist",
        "Administrator",
        "Facility Admin",
      ]) {
        await page.getByRole("combobox", { name: "Search Roles" }).fill(role);
        await expect(
          page.getByRole("option", { name: new RegExp(`^${role}\\b`) }),
        ).toBeVisible();
      }
      await pickRole(page, "Staff");
      await link.getByRole("button", { name: "Add to Organization" }).click();
      await expectToast(
        page,
        "Service account added to organization successfully",
      );
      await expect(link).toBeHidden();
    });

    await test.step("The tab lists the service account with its role", async () => {
      const card = accountCard(page, account.username);
      await expect(card).toContainText(
        `${account.firstName} ${account.lastName}`,
      );
      await expect(card.getByText("Staff", { exact: true })).toBeVisible();
      await page.reload();
      await expect(
        accountCard(page, account.username).getByText("Staff", { exact: true }),
      ).toBeVisible();
    });
  });

  test("edits and removes a service account in a department", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId);
    const account = await createServiceAccount();
    await setFacilityOrganizationRole({
      userId: account.id,
      role: "Staff",
      facilityId,
      organizationId: department.id,
    });
    await openServiceAccountsTab(page, facilityId, department.id);
    const card = accountCard(page, account.username);
    await expect(card.getByText("Staff", { exact: true })).toBeVisible();

    await test.step("Change the role", async () => {
      await card.getByRole("button", { name: "Edit", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "Edit User Role" });
      await expect(sheet).toBeVisible();
      const update = sheet.getByRole("button", { name: "Update Role" });
      await expect(update).toBeDisabled();
      await sheet.getByRole("combobox").click();
      await pickRole(page, "Nurse");
      await update.click();
      await expectAndDismissToast(page, "User role updated successfully");
      await expect(sheet).toBeHidden();
      await expect(card.getByText("Nurse", { exact: true })).toBeVisible();
    });

    await test.step("Remove it from the department", async () => {
      await card.getByRole("button", { name: "Edit", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Edit User Role" })
        .getByRole("button", { name: "Remove User" })
        .click();
      const confirm = page.getByRole("alertdialog", {
        name: "Remove User from Organization",
      });
      await expect(confirm).toBeVisible();
      await confirm.getByRole("button", { name: "Remove" }).click();
      await expectToast(page, "User removed from organization successfully");
      await expect(page.getByText("No service accounts found")).toBeVisible();
      await expect(accountCard(page, account.username)).toHaveCount(0);
    });

    await test.step("The service account still exists", async () => {
      const kept = await apiRequest<{ is_service_account: boolean }>(
        `/api/v1/users/${account.username}/`,
      );
      expect(kept.is_service_account).toBe(true);
    });
  });
});
