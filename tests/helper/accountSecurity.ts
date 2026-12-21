import { faker } from "@faker-js/faker";
import { type Browser, expect, type Page } from "@playwright/test";
import {
  apiRequest,
  type ApiSession,
  type Credentials,
} from "tests/helper/roleUser";
import { freshTotp, totp } from "tests/helper/totp";
import { expectToast } from "tests/helper/ui";

/**
 * Sign-in, password and two-factor helpers for specs that act on their own
 * disposable users (see `tests/helper/roleUser.ts`). Never use them on the
 * fixture users or the shared storage states.
 */

/** The toast Care shows for a wrong username or password, or an archived user. */
export const SIGN_IN_REFUSED =
  "No active account found with the given credentials";

/** The greeting heading of the home page, shown once a sign-in completes. */
export function homeGreeting(page: Page) {
  return page.getByRole("heading", {
    name: /^Good (Morning|Afternoon|Evening), .+/,
  });
}

/** The staff sign-in card (a region named by its heading). */
export function staffSignInCard(page: Page) {
  return page.getByRole("region", { name: "Staff sign-in", exact: true });
}

/** Opens the sign-in page and submits the staff form with these credentials. */
export async function submitSignIn(
  page: Page,
  { username, password }: Credentials,
) {
  await page.goto("/login");
  const card = staffSignInCard(page);
  await card
    .getByRole("textbox", { name: "Username", exact: true })
    .fill(username);
  await card.getByLabel("Password", { exact: true }).fill(password);
  await card.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Runs `check` on a page of a new, signed-out browser context. */
export async function withSignedOutPage<T>(
  browser: Browser,
  check: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  try {
    return await check(await context.newPage());
  } finally {
    await context.close();
  }
}

/** In a new signed-out browser, the credentials open the home page. */
export async function expectSignInSucceeds(
  browser: Browser,
  user: Credentials,
) {
  await withSignedOutPage(browser, async (page) => {
    await submitSignIn(page, user);
    await expect(homeGreeting(page)).toBeVisible();
  });
}

/** In a new signed-out browser, Care refuses the credentials. */
export async function expectSignInRefused(browser: Browser, user: Credentials) {
  await withSignedOutPage(browser, async (page) => {
    await submitSignIn(page, user);
    await expectToast(page, SIGN_IN_REFUSED);
    await expect(page).toHaveURL(/\/login/);
    await expect(homeGreeting(page)).toHaveCount(0);
  });
}

/** A strong password that Care's validators accept and nobody else uses. */
export function newStrongPassword(): string {
  return `Pw-${faker.string.alphanumeric(8)}7Kq`;
}

/** A user's TOTP secret and the backup codes Care gave when 2FA was turned on. */
export interface TotpEnrollment {
  secret: string;
  backupCodes: string[];
}

/**
 * Turns on TOTP two-factor authentication for the session's user through the
 * API, as the Security tab does. Sign the user in (API or browser) first: once
 * 2FA is on, the login API asks for a code.
 */
export async function enableTotpViaApi(
  session: ApiSession,
  password: string,
): Promise<TotpEnrollment> {
  const { secret_key } = await apiRequest<{ secret_key: string }>(
    "/api/v1/mfa/totp/setup/",
    { body: { password }, headers: session.headers },
  );
  const { backup_codes } = await apiRequest<{ backup_codes: string[] }>(
    "/api/v1/mfa/totp/verify/",
    { body: { code: await freshTotp(secret_key) }, headers: session.headers },
  );
  return { secret: secret_key, backupCodes: backup_codes };
}

/**
 * A 6-digit code that the backend refuses for this secret now: it differs
 * from the codes of the previous, current and next two 30-second steps.
 */
export function wrongTotp(secret: string): string {
  const now = Date.now();
  const valid = [-1, 0, 1, 2].map((step) =>
    totp(secret, { time: now + step * 30_000 }),
  );
  let code = "000000";
  while (valid.includes(code)) {
    code = faker.string.numeric(6);
  }
  return code;
}
