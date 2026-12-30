import {
  createServiceAccount,
  generateServiceAccountToken,
  type ServiceAccount,
} from "tests/helper/governanceApi";
import {
  createArea,
  deleteOrganizationIfPresent,
} from "tests/helper/governmentOrganization";
import { ApiError, apiLogin, apiRequest } from "tests/helper/roleUser";
import { currentUserWithToken } from "tests/helper/serviceAccounts";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { expect, test, type Page } from "tests/test";

// Flows: "Generate a token for a service account" and "Revoke a service
// account's token". The admin creates each service account through the API,
// so the admin is its creator. Applications send the token as
// `Authorization: Token <token>`.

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

/** Care's answer to a token that no longer exists. */
const INVALID_TOKEN = { status: 403, detail: "Invalid token." };

async function openProfile(page: Page, account: ServiceAccount) {
  await page.goto(`/users/${account.username}`);
  await expect(
    page.getByRole("heading", {
      name: `${account.firstName} ${account.lastName}`,
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("Service account", { exact: true }),
  ).toBeVisible();
}

/** Generates a token on the profile and returns it, from the dialog. */
async function generateToken(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Generate Token" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Token generated successfully",
  });
  await expect(dialog).toBeVisible();
  const token = (await dialog.locator("code").textContent())?.trim() ?? "";
  expect(token).toMatch(/^[0-9a-f]{40}$/);
  return token;
}

async function closeTokenDialog(page: Page) {
  const dialog = page.getByRole("dialog", {
    name: "Token generated successfully",
  });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
}

async function newAccount(): Promise<ServiceAccount> {
  const organization = await newArea();
  return createServiceAccount({
    organizationId: organization.id,
    roleName: "Staff",
  });
}

test.describe("Service account tokens", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("the creator generates a token that authenticates and replaces the previous one", async ({
    page,
    request,
  }) => {
    const account = await newAccount();
    await openProfile(page, account);

    await test.step("Manage Token shows the three cautions", async () => {
      await expect(
        page.getByRole("heading", { name: "Manage Token" }),
      ).toBeVisible();
      await expect(
        page.getByText(`Manage service account token for ${account.username}`),
      ).toBeVisible();
      const cautions = page.getByRole("listitem").filter({ hasText: /token/i });
      await expect(
        cautions.filter({
          hasText:
            "Generating a new token will invalidate any previously generated token",
        }),
      ).toBeVisible();
      await expect(
        cautions.filter({
          hasText: "Store the token securely - it will only be shown once",
        }),
      ).toBeVisible();
      await expect(
        cautions.filter({
          hasText:
            "Anyone with this token can access the system as this service account",
        }),
      ).toBeVisible();
    });

    let firstToken = "";

    await test.step("Generate shows the token once, and it can be copied", async () => {
      firstToken = await generateToken(page);
      const dialog = page.getByRole("dialog", {
        name: "Token generated successfully",
      });
      await expect(dialog.getByText("Service Account Token")).toBeVisible();
      await expect(
        dialog.getByText(
          "This token will only be shown once. Make sure to copy and store it securely before closing this dialog.",
        ),
      ).toBeVisible();
      await expectAndDismissToast(page, "Token generated successfully");

      // The copy button has no accessible name; it is the only button next to the token.
      await dialog.locator("code").locator("..").getByRole("button").click();
      await expectToast(page, "Token copied to clipboard");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        firstToken,
      );
    });

    await test.step("The token authenticates as the service account", async () => {
      expect(await currentUserWithToken(request, firstToken)).toEqual({
        status: 200,
        username: account.username,
      });
    });

    await test.step("Closing the dialog removes the token from the page", async () => {
      await closeTokenDialog(page);
      await expect(page.getByText(firstToken)).toHaveCount(0);
    });

    await test.step("A new token cancels the old one", async () => {
      const secondToken = await generateToken(page);
      expect(secondToken).not.toBe(firstToken);
      await closeTokenDialog(page);
      expect(await currentUserWithToken(request, firstToken)).toEqual(
        INVALID_TOKEN,
      );
      expect(await currentUserWithToken(request, secondToken)).toEqual({
        status: 200,
        username: account.username,
      });
    });
  });

  test("shows an error toast and keeps the token visible when copying fails", async ({
    page,
  }) => {
    const account = await newAccount();
    await openProfile(page, account);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: () =>
            Promise.reject(
              new DOMException("Clipboard denied", "NotAllowedError"),
            ),
        },
      });
    });

    const token = await generateToken(page);
    await expectAndDismissToast(page, "Token generated successfully");

    const dialog = page.getByRole("dialog", {
      name: "Token generated successfully",
    });
    // The copy button has no accessible name; it is the only button next to the token.
    await dialog.locator("code").locator("..").getByRole("button").click();

    await expect(
      page
        .locator('li[data-sonner-toast][data-type="error"]')
        .filter({ hasText: "Couldn't copy the token" }),
    ).toHaveCount(1);
    await expect(
      page
        .locator("li[data-sonner-toast]")
        .filter({ hasText: "Token copied to clipboard" }),
    ).toHaveCount(0);
    await expect(
      page.locator('li[data-sonner-toast][data-type="success"]'),
    ).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("code")).toHaveText(token);
  });

  test("revoking a token cuts off API access at once", async ({
    page,
    request,
  }) => {
    const account = await newAccount();
    const token = await generateServiceAccountToken(account.username);
    expect((await currentUserWithToken(request, token)).status).toBe(200);
    await openProfile(page, account);

    await test.step("The dialog warns that revoking cannot be undone", async () => {
      await page.getByRole("button", { name: "Revoke Token" }).click();
      const confirm = page.getByRole("alertdialog", { name: "Revoke Token" });
      await expect(confirm).toContainText(
        `Are you sure you want to revoke the token for ${account.username}?`,
      );
      await expect(confirm).toContainText(
        "This action cannot be undone. Any applications using this token will lose access immediately.",
      );
      await confirm.getByRole("button", { name: "Revoke" }).click();
      await expectAndDismissToast(page, "Token revoked successfully");
      await expect(confirm).toBeHidden();
    });

    await test.step("The token stops working, and the account stays", async () => {
      expect(await currentUserWithToken(request, token)).toEqual(INVALID_TOKEN);
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Manage Token" }),
      ).toBeVisible();
      await expect(
        page.getByText("Service account", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Revoking with no token still succeeds", async () => {
      await page.getByRole("button", { name: "Revoke Token" }).click();
      await page
        .getByRole("alertdialog", { name: "Revoke Token" })
        .getByRole("button", { name: "Revoke" })
        .click();
      await expectToast(page, "Token revoked successfully");
    });
  });

  test.describe("as someone who did not create the service account", () => {
    test.use({ storageState: "tests/.auth/facilityAdmin.json" });

    test("only the creator sees Manage Token", async ({ page }) => {
      const account = await newAccount();
      await openProfile(page, account);
      await expect(
        page.getByRole("heading", { name: "Personal Information" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Manage Token" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Generate Token" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Revoke Token" }),
      ).toHaveCount(0);

      // Care also refuses the token to anyone but the creator (or a superuser).
      const session = await apiLogin({
        username: "care-fac-admin",
        password: "Ohcn@123",
      });
      const refused = await apiRequest(
        `/api/v1/users/${account.username}/generate_service_account_token/`,
        { method: "POST", headers: session.headers },
      ).catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(ApiError);
      expect((refused as ApiError).status).toBe(403);
    });
  });
});
