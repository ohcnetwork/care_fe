import {
  homeGreeting,
  staffSignInCard,
  submitSignIn,
  withSignedOutPage,
} from "tests/helper/accountSecurity";
import {
  backendHasPasskeys,
  goOffline,
  holdPasskeyPrompt,
  VirtualAuthenticator,
} from "tests/helper/passkey";
import {
  createRoleUser,
  newSignedInPage,
  type Credentials,
} from "tests/helper/roleUser";
import { freshTotp } from "tests/helper/totp";
import { dismissToasts, expectToast } from "tests/helper/ui";
import { expect, test, type Locator, type Page } from "tests/test";

const STATUS_URL = "**/api/v1/auth/passkey/status/";

const PASSKEY_SIGN_IN = "Sign in with a passkey";

function passkeySection(page: Page) {
  return page.getByRole("region", { name: "Passkeys", exact: true });
}

/** Opens the dialog from the empty state, or from the section's header. */
async function openAddPasskeyDialog(page: Page) {
  await page.getByRole("button", { name: "Add passkey", exact: true }).click();
  return page.getByRole("dialog", { name: "Add passkey", exact: true });
}

async function openSecurityTab(page: Page, { username }: Credentials) {
  await page.goto(`/users/${username}/security`);
  await expect(passkeySection(page)).toBeVisible();
}

/** Adds the user's first passkey, confirmed with their password. */
async function addFirstPasskey(
  page: Page,
  user: Credentials,
  { name, passwordless }: { name: string; passwordless: boolean },
) {
  await openSecurityTab(page, user);
  const dialog = await openAddPasskeyDialog(page);
  await dialog.getByLabel("Password", { exact: true }).fill(user.password);
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog
    .getByRole("switch", { name: "Sign in without a password" })
    .setChecked(passwordless);
  await dialog
    .getByRole("button", { name: "Create passkey", exact: true })
    .click();
  await expectToast(page, "Passkey added");
  await expect(dialog).toBeHidden();
  await expect(passkeySection(page).getByRole("listitem")).toContainText(name);
}

async function chooseRowAction(page: Page, passkey: string, action: string) {
  await passkeySection(page)
    .getByRole("button", { name: `More actions for ${passkey}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

/** Signs out by dropping the session; the page keeps its authenticator. */
async function signOut(page: Page) {
  await page.evaluate(() => localStorage.clear());
  await page.goto("/login");
  await expect(staffSignInCard(page)).toBeVisible();
}

function twoFactorCard(page: Page) {
  return page.getByRole("region", {
    name: "Authenticate Your Account",
    exact: true,
  });
}

/** The password box of a two-factor dialog, whose label isn't linked to it. */
function dialogPassword(dialog: Locator) {
  return dialog.locator('input[type="password"]');
}

test.describe("Passkeys", () => {
  test.beforeEach(async () => {
    test.skip(
      !(await backendHasPasskeys()),
      "This backend has no passkeys, or WEBAUTHN_ENABLED is off",
    );
  });

  test("adds a passkey and signs in with it instead of a password", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);
    const authenticator = await VirtualAuthenticator.attach(page);

    try {
      await test.step("Care asks for the right password first", async () => {
        await openSecurityTab(page, user);
        await expect(passkeySection(page)).toContainText("No passkeys yet");
        const dialog = await openAddPasskeyDialog(page);
        const proceed = dialog.getByRole("button", {
          name: "Continue",
          exact: true,
        });
        await proceed.click();
        await expect(dialog.getByRole("alert")).toHaveText(
          "This field is required",
        );
        await dialog.getByLabel("Password", { exact: true }).fill("wrong");
        await proceed.click();
        await expect(dialog.getByRole("alert")).toHaveText(
          "Incorrect password",
        );
        await dialog
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
      });

      await test.step("Add the first passkey", async () => {
        await addFirstPasskey(page, user, {
          name: "Ward laptop",
          passwordless: true,
        });
        // Losing the only passkey would lock the user out.
        await expect(passkeySection(page).getByRole("note")).toContainText(
          "This is your only passkey",
        );
      });

      await test.step("The same device can't be added twice", async () => {
        const dialog = await openAddPasskeyDialog(page);
        await dialog
          .getByRole("button", { name: "Continue", exact: true })
          .click();
        await expect(dialog.getByRole("switch")).toHaveCount(0);
        await dialog
          .getByRole("button", { name: "Create passkey", exact: true })
          .click();
        await expect(dialog.getByRole("alert")).toHaveText(
          "This device already has a passkey for your account.",
        );
        await dialog
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
      });

      await test.step("Sign in with the passkey, back to the page that was asked for", async () => {
        await signOut(page);
        const redirect = new URL(`/users/${user.username}/security`, page.url())
          .href;
        await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`);
        const card = staffSignInCard(page);
        await authenticator.setUserVerified(false);
        await card.getByRole("button", { name: PASSKEY_SIGN_IN }).click();
        await expect(card.getByRole("alert")).toHaveText(
          "The passkey prompt was closed or timed out. Try again when you're ready.",
        );

        await authenticator.setUserVerified(true);
        await card.getByRole("button", { name: PASSKEY_SIGN_IN }).click();
        await expect(passkeySection(page).getByRole("listitem")).toContainText(
          "Used for this sign-in",
        );
      });

      await test.step("Rename the passkey", async () => {
        await chooseRowAction(page, "Ward laptop", "Rename");
        const dialog = page.getByRole("dialog", {
          name: "Rename passkey",
          exact: true,
        });
        await dialog.getByLabel("Name", { exact: true }).fill("Clinic laptop");
        await dialog
          .getByRole("button", { name: "Rename passkey", exact: true })
          .click();
        await expectToast(page, "Passkey renamed");
        await expect(passkeySection(page).getByRole("listitem")).toContainText(
          "Clinic laptop",
        );
      });

      await test.step("Revoking the passkey of this session signs out", async () => {
        await chooseRowAction(page, "Clinic laptop", "Revoke");
        const dialog = page.getByRole("dialog", {
          name: 'Revoke "Clinic laptop"?',
          exact: true,
        });
        await expect(dialog).toContainText("also signs you out here");
        await dialog
          .getByRole("button", { name: "Revoke passkey", exact: true })
          .click();
        await expect(staffSignInCard(page)).toBeVisible();

        await submitSignIn(page, user);
        await expect(homeGreeting(page)).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });

  test("asks for the passkey after the password when passwordless sign-in is off", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);
    await VirtualAuthenticator.attach(page);

    try {
      await addFirstPasskey(page, user, {
        name: "Ward laptop",
        passwordless: false,
      });

      await test.step("The passkey alone is refused", async () => {
        await signOut(page);
        const card = staffSignInCard(page);
        await card.getByRole("button", { name: PASSKEY_SIGN_IN }).click();
        await expect(card.getByRole("alert")).toContainText(
          "You can't sign in with this passkey alone.",
        );
      });

      await test.step("The password and then the passkey sign in", async () => {
        await submitSignIn(page, user);
        const card = twoFactorCard(page);
        // The user has no authenticator app, so there is no other method.
        await expect(card.getByRole("button")).toHaveCount(1);
        const continueButton = card.getByRole("button", {
          name: "Continue with a passkey",
          exact: true,
        });

        // A refused passkey is explained once, in the card.
        const error = "Invalid or expired passkey response";
        await page.route(
          "**/api/v1/mfa/login/",
          (route) =>
            route.fulfill({
              status: 400,
              json: { errors: [{ type: "validation_error", msg: error }] },
            }),
          { times: 1 },
        );
        await continueButton.click();
        await expect(card.getByRole("alert")).toHaveText(error);
        // Fails at once if a toast shows the error too.
        await expect(page.getByText(error)).toBeVisible();

        await continueButton.click();
        await expect(homeGreeting(page)).toBeVisible();
      });

      await test.step("Turn on passwordless sign-in and use it", async () => {
        await openSecurityTab(page, user);
        const toggle = passkeySection(page).getByRole("switch", {
          name: "Sign in without a password",
        });
        await expect(toggle).not.toBeChecked();
        await toggle.click();
        await page
          .getByRole("dialog", { name: "Turn on passwordless sign-in?" })
          .getByRole("button", { name: "Turn on", exact: true })
          .click();
        await expect(toggle).toBeChecked();

        await signOut(page);
        await staffSignInCard(page)
          .getByRole("button", { name: PASSKEY_SIGN_IN })
          .click();
        await expect(homeGreeting(page)).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });

  test("Cancel stops a change whose passkey answer comes too late", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);
    await VirtualAuthenticator.attach(page);

    /** Answers the prompt behind `confirm` only after Cancel was clicked. */
    async function cancelBeforeAnswer(
      method: "create" | "get",
      confirm: string,
    ) {
      // Keep the cancelled dialog on the page: it is still animating out when
      // the answer comes.
      await page.addStyleTag({
        content: "[data-closed] { animation-duration: 60s !important; }",
      });
      const prompt = await holdPasskeyPrompt(page, method);
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: confirm, exact: true }).click();
      await prompt.answered();
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      const requests = await prompt.release();
      await expect(page.locator("[data-slot=dialog-content]")).toBeAttached();
      expect(requests).toEqual([]);
    }

    try {
      await test.step("Add a passkey", async () => {
        await openSecurityTab(page, user);
        const dialog = await openAddPasskeyDialog(page);
        await dialog
          .getByLabel("Password", { exact: true })
          .fill(user.password);
        await dialog
          .getByRole("button", { name: "Continue", exact: true })
          .click();
        await expect(dialog.getByLabel("Name", { exact: true })).toBeVisible();
        await cancelBeforeAnswer("create", "Create passkey");
        await openSecurityTab(page, user);
        await expect(passkeySection(page)).toContainText("No passkeys yet");
      });

      await addFirstPasskey(page, user, {
        name: "Ward laptop",
        passwordless: true,
      });

      await test.step("Turn off passwordless sign-in", async () => {
        const toggle = passkeySection(page).getByRole("switch", {
          name: "Sign in without a password",
        });
        await toggle.click();
        await cancelBeforeAnswer("get", "Turn off");
        await openSecurityTab(page, user);
        await expect(toggle).toBeChecked();
      });

      await test.step("Revoke the passkey", async () => {
        await chooseRowAction(page, "Ward laptop", "Revoke");
        await cancelBeforeAnswer("get", "Revoke passkey");
        await openSecurityTab(page, user);
        await expect(passkeySection(page).getByRole("listitem")).toContainText(
          "Ward laptop",
        );
      });
    } finally {
      await context.close();
    }
  });

  test("works together with an authenticator app", async ({ browser }) => {
    test.slow(); // Waits for fresh authenticator app codes.
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);
    await VirtualAuthenticator.attach(page);
    const twoFactor = page.getByRole("region", {
      name: "Two Factor Authentication",
      exact: true,
    });
    let secret = "";

    /** Opens the setup and fills in a valid code. */
    async function openTotpSetup() {
      await twoFactor
        .getByRole("button", { name: "Enable two-factor authentication" })
        .click();
      const confirm = page.getByRole("dialog", { name: "Confirm Password" });
      await dialogPassword(confirm).fill(user.password);
      await confirm.getByRole("button", { name: "Continue" }).click();
      const setup = page.getByRole("dialog", {
        name: "Two Factor Authentication",
        exact: true,
      });
      await setup.getByText("Copy setup key", { exact: true }).click();
      secret = (await setup.locator("code").textContent()) ?? "";
      await setup.getByRole("textbox").fill(await freshTotp(secret));
      return setup;
    }

    /** Closes `dialog` before the passkey answers. Returns what is sent then. */
    async function closeBeforeAnswer(dialog: Locator, submit: string) {
      const prompt = await holdPasskeyPrompt(page, "get");
      await dialog.getByRole("button", { name: submit }).click();
      await prompt.answered();
      await dialog.getByRole("button", { name: "Close" }).click();
      return prompt.release();
    }

    try {
      await addFirstPasskey(page, user, {
        name: "Ward laptop",
        passwordless: true,
      });

      await test.step("Closing the setup stops it, even if the passkey answers late", async () => {
        const setup = await openTotpSetup();
        expect(await closeBeforeAnswer(setup, "Verify Code")).toEqual([]);
        await expect(setup).toBeHidden();
      });

      await test.step("Turn on the authenticator app, confirmed with the passkey", async () => {
        const setup = await openTotpSetup();
        await setup.getByRole("button", { name: "Verify Code" }).click();
        await page
          .getByRole("dialog", {
            name: "Two factor authentication is now enabled for your account",
          })
          .getByRole("button", { name: "Done", exact: true })
          .click();
        await expect(passkeySection(page).getByRole("note")).toHaveCount(0);
      });

      await test.step("Closing the dialog keeps the authenticator app on", async () => {
        const turnOff = page.getByRole("dialog", {
          name: "Disable two-factor authentication",
        });
        const openTurnOff = async () => {
          await twoFactor
            .getByRole("button", { name: "Disable 2FA", exact: true })
            .click();
          await dialogPassword(turnOff).fill(user.password);
        };

        await openTurnOff();
        expect(await closeBeforeAnswer(turnOff, "Confirm")).toEqual([]);

        // The dropped answer left no error behind.
        await openTurnOff();
        await expect(turnOff.getByText("The passkey prompt")).toHaveCount(0);

        const goOnline = await goOffline(page);
        await turnOff.getByRole("button", { name: "Confirm" }).click();
        await turnOff.getByRole("button", { name: "Close" }).click();
        expect(await goOnline()).toEqual([]);
      });

      await test.step("Another device signs in with an app code and revokes the lost passkey", async () => {
        await withSignedOutPage(browser, async (otherPage) => {
          await submitSignIn(otherPage, user);
          const card = twoFactorCard(otherPage);
          await expect(
            card.getByRole("button", { name: "Continue with a passkey" }),
          ).toBeVisible();
          await card
            .getByRole("button", { name: "Use authenticator app", exact: true })
            .click();
          await card
            .getByRole("textbox", { name: "Code", exact: true })
            .fill(await freshTotp(secret));
          await card.getByRole("button", { name: "Verify" }).click();
          await expect(homeGreeting(otherPage)).toBeVisible();

          // The passkey is lost, so confirm with the password and an app code.
          await openSecurityTab(otherPage, user);
          await chooseRowAction(otherPage, "Ward laptop", "Revoke");
          const dialog = otherPage.getByRole("dialog");
          await dialog
            .getByRole("button", {
              name: "Use your password and authenticator app instead",
            })
            .click();
          await dialog
            .getByLabel("Password", { exact: true })
            .fill(user.password);
          await dialog
            .getByLabel("Authenticator app code")
            .fill(await freshTotp(secret));
          await dialog
            .getByRole("button", { name: "Revoke passkey", exact: true })
            .click();
          await expectToast(otherPage, "Passkey revoked");
          await expect(passkeySection(otherPage)).toContainText(
            "No passkeys yet",
          );
        });
      });
    } finally {
      await context.close();
    }
  });
});

// The passkey API is mocked, so these also run without a passkey backend. The
// user has no passkey there and confirms each change with the password.
test.describe("Cancelled passkey changes", () => {
  const PASSKEY_URL = "**/api/v1/auth/passkey";
  const CREATION_OPTIONS = {
    challenge_id: "challenge",
    options: {
      rp: { id: "localhost", name: "Care" },
      user: { id: "dXNlcg", name: "user", displayName: "User" },
      challenge: "Y2hhbGxlbmdl",
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    },
  };

  async function openMockedSecurityTab(page: Page, user: Credentials) {
    await VirtualAuthenticator.attach(page);
    await page.route(STATUS_URL, (route) =>
      route.fulfill({ json: { enabled: true } }),
    );
    await page.route(`${PASSKEY_URL}/?*`, (route) =>
      route.fulfill({
        json: {
          count: 2,
          results: [
            { id: "laptop", name: "Ward laptop" },
            { id: "phone", name: "Ward phone" },
          ],
        },
      }),
    );
    await page.route(`${PASSKEY_URL}/register/options/`, (route) =>
      route.fulfill({ json: CREATION_OPTIONS }),
    );
    await openSecurityTab(page, user);
  }

  async function openCreateStep(page: Page, user: Credentials) {
    const dialog = await openAddPasskeyDialog(page);
    await dialog.getByLabel("Password", { exact: true }).fill(user.password);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(dialog.getByLabel("Name", { exact: true })).toBeVisible();
  }

  function dialogButton(page: Page, name: string) {
    return page.getByRole("dialog").getByRole("button", { name, exact: true });
  }

  /** Submits a change while offline, then cancels it. */
  async function cancelOffline(page: Page, submit: string) {
    const goOnline = await goOffline(page);
    await dialogButton(page, submit).click();
    await dialogButton(page, "Cancel").click();
    return goOnline;
  }

  test("a change cancelled while offline is not made later", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);

    try {
      await openMockedSecurityTab(page, user);

      await test.step("Rename a passkey", async () => {
        await chooseRowAction(page, "Ward laptop", "Rename");
        const goOnline = await cancelOffline(page, "Rename passkey");
        expect(await goOnline()).toEqual([]);
        await expect(page.getByRole("dialog")).toBeHidden();
      });

      await test.step("Revoke a passkey", async () => {
        await chooseRowAction(page, "Ward laptop", "Revoke");
        await page
          .getByRole("dialog")
          .getByLabel("Password", { exact: true })
          .fill(user.password);
        const goOnline = await cancelOffline(page, "Revoke passkey");
        expect(await goOnline()).toEqual([]);
        await expect(page.getByRole("dialog")).toBeHidden();
      });

      await test.step("Create a passkey, with the dialog open again", async () => {
        await openCreateStep(page, user);
        const goOnline = await cancelOffline(page, "Create passkey");
        const dialog = await openAddPasskeyDialog(page);
        await expect(
          dialog.getByLabel("Password", { exact: true }),
        ).toBeVisible();
        expect(await goOnline()).toEqual([]);
      });
    } finally {
      await context.close();
    }
  });

  test("a change that finishes after Cancel keeps the next dialog, unless its passkey is gone", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);

    /** Cancels a sent change, and lets it finish once `openNext` has run. */
    async function finishLate({
      path,
      submit,
      openNext,
      toast,
      nextStaysOpen = true,
    }: {
      path: string;
      submit: string;
      openNext: () => Promise<unknown>;
      toast: string;
      nextStaysOpen?: boolean;
    }) {
      let finish = () => {};
      const finished = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const url = `${PASSKEY_URL}${path}`;
      await page.route(url, async (route) => {
        await finished;
        await route.fulfill({ json: {} });
      });
      const sent = page.waitForRequest(url);
      await dialogButton(page, submit).click();
      await sent;
      await dialogButton(page, "Cancel").click();
      await expect(page.getByRole("dialog")).toBeHidden();

      await openNext();
      await expect(page.getByRole("dialog")).toBeVisible();
      finish();
      await expectToast(page, toast);
      if (nextStaysOpen) {
        // Not `toBeVisible`: a dialog is still visible while it animates out.
        await expect(page.getByRole("dialog")).toHaveAttribute("data-open");
        await dialogButton(page, "Cancel").click();
      }
      await expect(page.getByRole("dialog")).toBeHidden();
      // The next step can wait for a toast with the same text.
      await dismissToasts(page);
    }

    try {
      await openMockedSecurityTab(page, user);

      await test.step("Rename a passkey", async () => {
        await chooseRowAction(page, "Ward laptop", "Rename");
        await finishLate({
          path: "/laptop/",
          submit: "Rename passkey",
          openNext: () => chooseRowAction(page, "Ward laptop", "Rename"),
          toast: "Passkey renamed",
        });
      });

      for (const next of ["Ward phone", "Ward laptop"]) {
        await test.step(`Revoke Ward laptop, then open ${next}`, async () => {
          await chooseRowAction(page, "Ward laptop", "Revoke");
          await page
            .getByRole("dialog")
            .getByLabel("Password", { exact: true })
            .fill(user.password);
          await finishLate({
            path: "/laptop/revoke/",
            submit: "Revoke passkey",
            openNext: () => chooseRowAction(page, next, "Revoke"),
            toast: "Passkey revoked",
            nextStaysOpen: next !== "Ward laptop",
          });
        });
      }

      await test.step("Add a passkey", async () => {
        await openCreateStep(page, user);
        await finishLate({
          path: "/register/verify/",
          submit: "Create passkey",
          openNext: () => openAddPasskeyDialog(page),
          toast: "Passkey added",
        });
      });
    } finally {
      await context.close();
    }
  });
});

test.describe("Without passkeys", () => {
  for (const [name, response] of [
    ["a backend that doesn't know passkeys", { status: 404, json: {} }],
    ["passkeys turned off", { json: { enabled: false } }],
  ] as const) {
    test(`hides passkey sign-in with ${name}`, async ({ page }) => {
      const card = staffSignInCard(page);
      const passkeyButton = card.getByRole("button", { name: PASSKEY_SIGN_IN });

      // The browser remembers a "yes" from an earlier visit.
      await page.route(STATUS_URL, (route) =>
        route.fulfill({ json: { enabled: true } }),
      );
      await page.goto("/login");
      await expect(passkeyButton).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(() =>
            localStorage.getItem("REACT_QUERY_OFFLINE_CACHE"),
          ),
        )
        .toContain("passkey-status");

      await page.route(STATUS_URL, (route) => route.fulfill(response));
      await page.reload();
      await expect(
        card.getByRole("button", { name: "Sign in", exact: true }),
      ).toBeVisible();
      await expect(passkeyButton).toHaveCount(0);
    });
  }

  test("explains on the second step that this browser can't use passkeys", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "PublicKeyCredential", {
        value: undefined,
      });
    });
    await page.route("**/api/v1/auth/login/", (route) =>
      route.fulfill({ json: { temp_token: "token", methods: ["passkey"] } }),
    );
    await page.route("**/api/v1/mfa/passkey/options/", (route) =>
      route.fulfill({ json: { challenge_id: "challenge", options: {} } }),
    );
    await submitSignIn(page, { username: "staff", password: "password" });
    const card = twoFactorCard(page);
    await card
      .getByRole("button", { name: "Continue with a passkey", exact: true })
      .click();
    await expect(card.getByRole("alert")).toHaveText(
      "This device or browser can't use passkeys. Set up a screen lock, or try another device or browser.",
    );
  });

  test("opens the session expired page when the password step has expired", async ({
    page,
  }) => {
    await page.route("**/api/v1/auth/login/", (route) =>
      route.fulfill({ json: { temp_token: "token", methods: ["passkey"] } }),
    );
    await page.route("**/api/v1/mfa/passkey/options/", (route) =>
      route.fulfill({
        status: 403,
        json: {
          detail: "Temp token is invalid or expired",
          code: "token_not_valid",
        },
      }),
    );
    await submitSignIn(page, { username: "staff", password: "password" });
    await twoFactorCard(page)
      .getByRole("button", { name: "Continue with a passkey", exact: true })
      .click();
    await expect(page).toHaveURL(/\/session-expired\?redirect=/);
  });

  test("explains a refused passkey sign-in next to the button", async ({
    page,
  }) => {
    await page.route(STATUS_URL, (route) =>
      route.fulfill({ json: { enabled: true } }),
    );
    await page.route("**/api/v1/auth/passkey/login/options/", (route) =>
      route.fulfill({
        status: 429,
        json: { detail: "Request was throttled." },
      }),
    );
    await page.goto("/login");
    const card = staffSignInCard(page);
    await card.getByRole("button", { name: PASSKEY_SIGN_IN }).click();
    await expect(card.getByRole("alert")).toHaveText(
      "Too many passkey attempts. Wait a few minutes and try again.",
    );
    // The password form still works.
    await expect(
      card.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeEnabled();
  });
});
