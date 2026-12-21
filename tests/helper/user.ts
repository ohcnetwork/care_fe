import { faker } from "@faker-js/faker";
import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
} from "@playwright/test";
import { openFixtureGovernmentOrganization } from "tests/helper/organization";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";

export const DEFAULT_DISPOSABLE_USER_PASSWORD = "Ohcn@123";

/** A signed-in browser state, as `browser.newContext({ storageState })` takes it. */
export type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

/**
 * Signs `username` in through the login page and returns the signed-in
 * storage state, for specs that act as a user they created. The login
 * context is closed even when the sign-in fails.
 */
export async function signIn(
  browser: Browser,
  { username, password }: { username: string; password: string },
): Promise<StorageState> {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  try {
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByRole("textbox", { name: /username/i }).fill(username);
    await page.getByLabel(/^password$/i).fill(password);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(
      page.getByRole("heading", {
        name: /^Good (Morning|Afternoon|Evening), .+/,
      }),
    ).toBeVisible();
    return await context.storageState();
  } finally {
    await context.close();
  }
}

export interface DisposableUser {
  username: string;
  phoneNumber: string;
  password: string;
}

export interface CreateDisposableUserOptions {
  password?: string;
  organizationSearch?: string;
  organizationOption?: string;
  roleSearch?: string;
  roleOption?: string;
}

/** Creates a responsibility (role organization) with a unique name, as the admin. */
async function createDisposableResponsibility(): Promise<string> {
  const name = `E2E Responsibility ${faker.string.alphanumeric(8)}`;
  const response = await fetch(`${apiBaseUrl()}/api/v1/organization/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({ name, description: "", org_type: "role" }),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to create a responsibility: ${response.status} — ${await response.text()}`,
    );
  }
  return name;
}

/**
 * Creates a disposable governance user through the Users UI.
 * Caller must use an authenticated page (e.g. admin storageState).
 * Without `organizationSearch`/`organizationOption`, the user gets its
 * designation in a new responsibility of its own, not in a fixture one
 * whose Users list other specs read.
 */
export async function createDisposableUserViaUi(
  page: Page,
  options: CreateDisposableUserOptions = {},
): Promise<DisposableUser> {
  const password = options.password ?? DEFAULT_DISPOSABLE_USER_PASSWORD;
  const ownResponsibility =
    options.organizationSearch || options.organizationOption
      ? undefined
      : await createDisposableResponsibility();
  const organizationSearch =
    options.organizationSearch ?? ownResponsibility ?? "Nurse";
  const organizationOption =
    options.organizationOption ?? ownResponsibility ?? "Nurse";
  const roleSearch = options.roleSearch ?? "Member";
  const roleOption = options.roleOption ?? "Member";

  const firstName = faker.person.firstName();
  const lastName = faker.person.lastName();
  const username = `${firstName.toLowerCase()}${faker.string.numeric(4)}`;
  const email = faker.internet.email({ firstName, lastName });
  const phoneNumber = `${faker.helpers.arrayElement([7, 8, 9])}${faker.string.numeric(9)}`;
  const gender = faker.helpers.arrayElement([
    "Male",
    "Female",
    "Non Binary",
    "Transgender",
  ]);

  await openFixtureGovernmentOrganization(page);
  await page.getByRole("tab", { name: "Users" }).click();

  await page.getByRole("button", { name: "Add User" }).click();
  await page.getByRole("textbox", { name: "First Name" }).fill(firstName);
  await page.getByRole("textbox", { name: "Last Name" }).fill(lastName);
  await page.getByRole("textbox", { name: "Username" }).fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('input[name="c_password"]').fill(password);
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByRole("textbox", { name: "Phone Number" }).fill(phoneNumber);
  await page.getByRole("radio", { name: gender, exact: true }).check();

  await page
    .getByRole("combobox")
    .filter({ hasText: "Select organization" })
    .click();
  await page.getByPlaceholder("Search organization").fill(organizationSearch);
  await page.getByRole("option", { name: organizationOption }).click();
  await page
    .getByRole("combobox")
    .filter({ hasText: "Select designation" })
    .click();
  await page.getByPlaceholder("Search Roles").fill(roleSearch);
  await page.getByRole("option", { name: roleOption }).click();

  const createUserResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v1/users/") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Create User" }).click();
  const response = await createUserResponse;
  expect(response.status()).toBe(200);

  return { username, phoneNumber, password };
}
