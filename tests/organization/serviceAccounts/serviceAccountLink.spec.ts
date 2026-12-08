import { faker } from "@faker-js/faker";
import { type Locator, type Page, expect, test } from "@playwright/test";
import { createServiceAccount } from "tests/helper/governanceApi";
import {
  createArea,
  deleteOrganizationIfPresent,
} from "tests/helper/governmentOrganization";
import { findMembership, pickRole } from "tests/helper/responsibility";
import {
  apiLogin,
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

// Flow: "Add a service account to an organization or department", in a
// government organization. Each test uses its own organization.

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

interface CreatedAccount {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  created_by: { username: string };
}

/** Creates a service account as care-fac-admin, so the admin is not its creator. */
async function createServiceAccountAsFacilityAdmin(): Promise<CreatedAccount> {
  const session = await apiLogin({
    username: "care-fac-admin",
    password: "Ohcn@123",
  });
  const username = `sa-${faker.string.alphanumeric({ length: 10, casing: "lower" })}`;
  return apiRequest<CreatedAccount>("/api/v1/users/", {
    headers: session.headers,
    body: {
      username,
      first_name: "Integration",
      last_name: faker.string.alpha({ length: 8, casing: "lower" }),
      email: `${username}@example.test`,
      phone_number: `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`,
      gender: "non_binary",
      is_service_account: true,
      role_orgs: [],
    },
  });
}

async function openServiceAccounts(page: Page, organizationId: string) {
  await page.goto(`/organization/${organizationId}/service_accounts`);
  await expect(
    page.getByRole("heading", { name: "Service accounts" }),
  ).toBeVisible();
}

/** Opens Link Service Account and picks the account and the role. */
async function linkServiceAccount(
  page: Page,
  username: string,
  role: string,
): Promise<{ sheet: Locator; submit: Locator }> {
  await page.getByRole("button", { name: "Link Service Account" }).click();
  const sheet = page.getByRole("dialog", {
    name: "Link Service Account to Organization",
  });
  await expect(sheet).toBeVisible();
  const submit = sheet.getByRole("button", { name: "Link to Organization" });
  await expect(submit).toBeDisabled();

  await sheet
    .getByRole("combobox")
    .filter({ hasText: "Search for service account" })
    .click();
  await page
    .getByRole("combobox", { name: "Search", exact: true })
    .fill(username);
  await page.getByRole("option", { name: new RegExp(`${username}$`) }).click();
  await expect(sheet.getByText(username, { exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();

  await sheet.getByRole("combobox").filter({ hasText: "Select Role" }).click();
  await pickRole(page, role);
  await expect(submit).toBeEnabled();
  return { sheet, submit };
}

const accountRow = (page: Page, username: string) =>
  page.getByRole("row").filter({ hasText: `@${username}` });

test.describe("Link a service account to a government organization", () => {
  test("links a service account someone else created, and refuses a duplicate or nested link", async ({
    page,
  }) => {
    const organization = await newArea();
    const child = await newArea({ parent: organization.id });
    const account = await createServiceAccountAsFacilityAdmin();
    expect(account.created_by.username).toBe("care-fac-admin");

    await test.step("The search finds the account and the link saves", async () => {
      await openServiceAccounts(page, organization.id);
      await expect(page.getByText("No Users Found")).toBeVisible();
      const { sheet, submit } = await linkServiceAccount(
        page,
        account.username,
        "Volunteer",
      );
      await submit.click();
      await expectAndDismissToast(
        page,
        "User added to organization successfully",
      );
      await expect(sheet).toBeHidden();
      await expect(
        accountRow(page, account.username).getByRole("cell").nth(1),
      ).toHaveText("Volunteer");
    });

    await test.step("A second link to the same organization is refused", async () => {
      const { sheet, submit } = await linkServiceAccount(
        page,
        account.username,
        "Staff",
      );
      await submit.click();
      await expectToast(page, "User association already exists");
      await expect(sheet).toBeVisible();
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(
        accountRow(page, account.username).getByRole("cell").nth(1),
      ).toHaveText("Volunteer");
    });

    await test.step("A link below an organization it is in is refused", async () => {
      await openServiceAccounts(page, child.id);
      const { submit } = await linkServiceAccount(
        page,
        account.username,
        "Volunteer",
      );
      await submit.click();
      await expectToast(
        page,
        "User is already linked to a parent organization",
      );
      expect(
        await findMembership(child.id, account.username, {
          serviceAccount: true,
        }),
      ).toBeUndefined();
    });
  });

  test("no Link Service Account without permission to manage users", async ({
    browser,
  }) => {
    const organization = await newArea();
    const account = await createServiceAccount({
      organizationId: organization.id,
      roleName: "Volunteer",
    });
    const staff = await createRoleUser({
      role: "Staff",
      governmentOrganizationId: organization.id,
    });
    const { context, page } = await newSignedInPage(browser, staff);
    try {
      await openServiceAccounts(page, organization.id);
      await expect(
        accountRow(page, account.username).getByRole("cell").nth(1),
      ).toHaveText("Volunteer");
      await expect(
        page.getByRole("button", { name: "Link Service Account" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Add Service Account" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Change role/ }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
