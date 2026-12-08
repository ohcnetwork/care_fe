import { expect, test, type Page } from "@playwright/test";
import { type OrganizationRead } from "tests/helper/governanceApi";
import {
  createArea,
  deleteOrganizationIfPresent,
} from "tests/helper/governmentOrganization";
import {
  findMembership,
  pickRole,
  responsibilityIdByName,
} from "tests/helper/responsibility";
import { apiRequest } from "tests/helper/roleUser";
import {
  fillServiceAccountForm,
  newServiceAccountDetails,
} from "tests/helper/serviceAccounts";
import { expectToast } from "tests/helper/ui";

// Flow: "Create a service account", from the Service accounts tab of a
// government organization. The admin is the creator. Each test uses its own
// government organization, so its list starts empty.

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

async function openServiceAccounts(page: Page, organization: OrganizationRead) {
  await page.goto(`/organization/${organization.id}/service_accounts`);
  await expect(
    page.getByRole("heading", { name: organization.name, exact: true }),
  ).toBeVisible();
  await expect(page.getByText("No Users Found")).toBeVisible();
}

async function openAddServiceAccount(page: Page) {
  await page.getByRole("button", { name: "Add Service Account" }).click();
  const sheet = page.getByRole("dialog", { name: "Add New Service Account" });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe("Create a service account", () => {
  test("creates a service account in a government organization and gives it a role", async ({
    page,
  }) => {
    const organization = await newArea();
    const nurseId = await responsibilityIdByName("Nurse");
    const account = newServiceAccountDetails();
    const fullName = `${account.firstName} ${account.lastName}`;
    await openServiceAccounts(page, organization);
    const sheet = await openAddServiceAccount(page);

    await test.step("The form has no password and no professional profile", async () => {
      await expect(sheet.getByText("Password Setup Method")).toHaveCount(0);
      await expect(sheet.getByText("Professional profile")).toHaveCount(0);
      await expect(sheet.getByLabel("Password", { exact: true })).toHaveCount(
        0,
      );
      await expect(
        sheet.getByRole("button", { name: "Create Service Account" }),
      ).toBeDisabled();
    });

    await test.step("Fill the details and add a responsibility", async () => {
      await fillServiceAccountForm(sheet, account);
      await expect(sheet.getByText("Role in this organization")).toBeVisible();
      await sheet
        .getByRole("combobox")
        .filter({ hasText: "Select organization" })
        .click();
      await page.getByPlaceholder("Search organization").fill("Nurse");
      await page.getByRole("option", { name: "Nurse", exact: true }).click();
      await sheet
        .getByRole("combobox")
        .filter({ hasText: "Select designation" })
        .click();
      await pickRole(page, "Member");
    });

    await test.step("Create the service account", async () => {
      await sheet
        .getByRole("button", { name: "Create Service Account" })
        .click();
      await expectToast(page, "Service account created successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("Give it a role in the organization", async () => {
      const link = page.getByRole("dialog", {
        name: "Link Service Account to Organization",
      });
      await expect(link).toBeVisible();
      await expect(
        link.getByText(account.username, { exact: true }),
      ).toBeVisible();
      const submit = link.getByRole("button", { name: "Link to Organization" });
      await expect(submit).toBeDisabled();

      await link
        .getByRole("combobox")
        .filter({ hasText: "Select Role" })
        .click();
      // A government organization offers Volunteer, Doctor, Nurse, Staff and Administrator.
      for (const role of [
        "Volunteer",
        "Doctor",
        "Nurse",
        "Staff",
        "Administrator",
      ]) {
        await expect(
          page.getByRole("option", { name: new RegExp(`^${role}\\b`) }),
        ).toBeVisible();
      }
      await expect(page.getByRole("option")).toHaveCount(5);
      await pickRole(page, "Staff");
      await submit.click();
      await expectToast(page, "User added to organization successfully");
      await expect(link).toBeHidden();
    });

    await test.step("The list shows the service account with its role", async () => {
      const headers = page.getByRole("columnheader");
      await expect(headers.nth(0)).toHaveText("User");
      await expect(headers.nth(1)).toHaveText(`Role in ${organization.name}`);
      await expect(
        page.getByRole("columnheader", { name: "Last Login" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("columnheader", { name: "Status" }),
      ).toHaveCount(0);
      const row = page
        .getByRole("row")
        .filter({ hasText: `@${account.username}` });
      await expect(row.getByRole("cell").nth(0)).toContainText(fullName);
      await expect(row.getByRole("cell").nth(1)).toHaveText("Staff");
    });

    await test.step("The profile marks it as a service account of its creator", async () => {
      await page.getByRole("link", { name: `View ${fullName}` }).click();
      await expect(page).toHaveURL(new RegExp(`/users/${account.username}$`));
      await expect(
        page.getByRole("heading", { name: fullName, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Service account", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Manage Token" }),
      ).toBeVisible();
      const assignments = page.getByRole("region", {
        name: "Responsibility Assignments",
      });
      await expect(
        assignments
          .getByRole("listitem")
          .filter({ hasText: "Nurse" })
          .getByText("Member", { exact: true }),
      ).toBeVisible();
      expect(
        (
          await findMembership(nurseId, account.username, {
            serviceAccount: true,
          })
        )?.role.name,
      ).toBe("Member");
    });
  });

  test("a service account closed before linking does not show in the list", async ({
    page,
  }) => {
    const organization = await newArea();
    const account = newServiceAccountDetails();
    await openServiceAccounts(page, organization);
    const sheet = await openAddServiceAccount(page);

    await test.step("A username in use is reported as not available", async () => {
      await sheet.getByRole("textbox", { name: "Username" }).fill("care-staff");
      await expect(sheet.getByText("Username is not available")).toBeVisible();
    });

    await fillServiceAccountForm(sheet, account);
    await sheet.getByRole("button", { name: "Create Service Account" }).click();
    await expectToast(page, "Service account created successfully");

    const link = page.getByRole("dialog", {
      name: "Link Service Account to Organization",
    });
    await expect(
      link.getByText(account.username, { exact: true }),
    ).toBeVisible();
    await link.getByRole("button", { name: "Close" }).click();
    await expect(link).toBeHidden();

    await page
      .getByRole("textbox", { name: "Search by username" })
      .fill(account.username);
    await expect(page).toHaveURL(new RegExp(`[?&]name=${account.username}`));
    await expect(page.getByText("No Users Found")).toBeVisible();

    // The account exists; it only has no role here.
    const created = await apiRequest<{ is_service_account: boolean }>(
      `/api/v1/users/${account.username}/`,
    );
    expect(created.is_service_account).toBe(true);
    expect(
      await findMembership(organization.id, account.username, {
        serviceAccount: true,
      }),
    ).toBeUndefined();
  });
});
