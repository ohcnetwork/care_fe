import { type Page, type Route, expect, test } from "tests/test";

/**
 * A token refresh that the backend accepted, but whose response arrives
 * after sign-out, must not write the tokens back to localStorage. If it did,
 * the next person at a shared workstation would reload into the signed-out
 * user's session (see the refresh query in `AuthUserProvider.tsx`).
 *
 * Each test signs in on its own, so signing out does not end the session
 * that the stored `tests/.auth/*.json` states hold for other specs.
 */

// src/common/constants.tsx LocalStorageKeys: tests cannot import "@/*".
const ACCESS_TOKEN_KEY = "care_access_token";
const REFRESH_TOKEN_KEY = "care_refresh_token";
const TOKEN_REFRESH_PATH = "/api/v1/auth/token/refresh/";
const LOGOUT_PATH = "/api/v1/auth/logout/";

function isTokenRefresh(url: string): boolean {
  return new URL(url).pathname === TOKEN_REFRESH_PATH;
}

function readTokens(page: Page) {
  return page.evaluate(
    ({ accessKey, refreshKey }) => ({
      access: localStorage.getItem(accessKey),
      refresh: localStorage.getItem(refreshKey),
    }),
    { accessKey: ACCESS_TOKEN_KEY, refreshKey: REFRESH_TOKEN_KEY },
  );
}

/**
 * Lets the first token refresh of `page` reach the backend (which rotates
 * the tokens), and holds its response until `release()` is called. Calling
 * `release()` resolves once the page has received the response, or once the
 * page has aborted the request.
 */
async function holdFirstTokenRefresh(page: Page) {
  let markHeld: () => void;
  let failHeld: (error: Error) => void;
  const held = new Promise<void>((resolve, reject) => {
    markHeld = resolve;
    failHeld = reject;
  });
  let releaseGate: () => void;
  const gate = new Promise<void>((resolve) => (releaseGate = resolve));
  let delivered: Promise<void> | undefined;

  await page.route(
    (url) => isTokenRefresh(url.href),
    async (route: Route) => {
      if (delivered) {
        await route.continue();
        return;
      }
      const request = route.request();
      // Settles when the page has the response, or has aborted the request
      // (sign-out cancels the refresh query).
      delivered = Promise.race([
        page.waitForEvent("requestfinished", (r) => r === request),
        page.waitForEvent("requestfailed", (r) => r === request),
      ]).then(() => undefined);
      const response = await route.fetch();
      if (!response.ok()) {
        // Fail the waiting test instead of letting it time out.
        failHeld(new Error(`Token refresh failed: ${response.status()}`));
        await route.fulfill({ response });
        return;
      }
      markHeld();
      await gate;
      // Throws if the page has aborted the request in the meantime.
      await route.fulfill({ response }).catch(() => undefined);
    },
  );

  return {
    held,
    release: async () => {
      releaseGate();
      await delivered;
      // Give the app a couple of frames to handle the response: render the
      // query result and run its effects.
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => setTimeout(resolve)),
            ),
          ),
      );
    },
  };
}

function greeting(page: Page) {
  return page.getByRole("heading", {
    name: /^Good (Morning|Afternoon|Evening), .+/,
  });
}

async function signIn(page: Page, username: string, password: string) {
  // The dashboard shows a "Sign out" button on narrow screens.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByRole("textbox", { name: /username/i }).fill(username);
  await page.getByLabel(/^password$/i).fill(password);
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(greeting(page)).toBeVisible();
}

async function signInAsAdmin(page: Page) {
  await signIn(page, "admin", "admin");
}

/** Runs `openApp`, then waits until the refresh it starts has saved its tokens. */
async function waitForSavedRefresh(
  page: Page,
  openApp: () => Promise<unknown>,
) {
  const refreshed = page.waitForResponse(
    (res) => isTokenRefresh(res.url()) && res.ok(),
  );
  await openApp();
  const { access } = (await (await refreshed).json()) as { access: string };
  await expect.poll(async () => (await readTokens(page)).access).toBe(access);
}

/**
 * Holds the `storage` events of `page`, as a busy or suspended tab does,
 * until `deliver()` is called.
 */
async function holdStorageEvents(page: Page) {
  await page.addInitScript(() => {
    const held: StorageEvent[] = [];
    let holding = true;
    window.addEventListener("storage", (event) => {
      if (!holding) return;
      event.stopImmediatePropagation();
      held.push(event);
    });
    window.addEventListener("deliver-storage-events", () => {
      holding = false;
      for (const { key, newValue, storageArea } of held) {
        window.dispatchEvent(
          new StorageEvent("storage", { key, newValue, storageArea }),
        );
      }
    });
  });

  return {
    deliver: () =>
      page.evaluate(() => {
        window.dispatchEvent(new Event("deliver-storage-events"));
      }),
  };
}

async function expectSignedOut(page: Page) {
  expect(await readTokens(page)).toEqual({ access: null, refresh: null });
  // The guard sends a signed-in user from /login to /, so the login form
  // showing here proves the session is gone.
  await page.goto("/login");
  await expect(page.getByRole("textbox", { name: /username/i })).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  expect(await readTokens(page)).toEqual({ access: null, refresh: null });
}

test.describe("Token refresh after sign-out", () => {
  test("a late refresh response in the tab that signs out does not restore the session", async ({
    page,
  }) => {
    // The provider refreshes the tokens as soon as the user loads.
    const refresh = await holdFirstTokenRefresh(page);
    await signInAsAdmin(page);
    await refresh.held;

    await page.getByRole("button", { name: /^sign out$/i }).click();
    await expect(
      page.getByRole("textbox", { name: /username/i }),
    ).toBeVisible();
    expect(await readTokens(page)).toEqual({ access: null, refresh: null });

    await refresh.release();

    await expectSignedOut(page);
  });

  test("a late refresh response in another tab does not restore the session", async ({
    context,
    page,
  }) => {
    // The second tab starts from the tokens that this refresh stored.
    await waitForSavedRefresh(page, () => signInAsAdmin(page));

    const otherTab = await context.newPage();
    const refresh = await holdFirstTokenRefresh(otherTab);
    await otherTab.goto("/");
    await refresh.held;

    await page.getByRole("button", { name: /^sign out$/i }).click();
    await expect(
      page.getByRole("textbox", { name: /username/i }),
    ).toBeVisible();
    // The other tab ends its session when it sees the tokens removed.
    await expect(
      otherTab.getByRole("textbox", { name: /username/i }),
    ).toBeVisible();

    await refresh.release();

    expect(await readTokens(page)).toEqual({ access: null, refresh: null });
    await expectSignedOut(otherTab);
  });

  test("a refresh response is not saved once its tokens are gone, even when nothing cancels it", async ({
    page,
  }) => {
    // Removing the tokens in the same tab fires no storage event, so the
    // refresh is not cancelled and its response reaches the app. Only the
    // check that the stored refresh token is still the one it sent keeps
    // the response out of localStorage.
    const refresh = await holdFirstTokenRefresh(page);
    const refreshFinished = page.waitForEvent("requestfinished", (r) =>
      isTokenRefresh(r.url()),
    );
    await signInAsAdmin(page);
    await refresh.held;

    await page.evaluate(
      ({ accessKey, refreshKey }) => {
        localStorage.removeItem(accessKey);
        localStorage.removeItem(refreshKey);
      },
      { accessKey: ACCESS_TOKEN_KEY, refreshKey: REFRESH_TOKEN_KEY },
    );

    await refresh.release();
    // The page received the response rather than aborting the request.
    await refreshFinished;

    await expectSignedOut(page);
  });

  test("reloading during a token refresh keeps the session", async ({
    page,
  }) => {
    const refresh = await holdFirstTokenRefresh(page);
    await signInAsAdmin(page);
    await refresh.held;

    await page.reload();

    await expect(greeting(page)).toBeVisible();
    expect((await readTokens(page)).refresh).not.toBeNull();
  });

  test("a rejected token refresh removes the tokens", async ({ page }) => {
    await page.route(
      (url) => isTokenRefresh(url.href),
      (route) => route.fulfill({ status: 403, json: { detail: "Rejected" } }),
    );
    await signInAsAdmin(page);

    await expect
      .poll(() => readTokens(page))
      .toEqual({ access: null, refresh: null });
  });
});

test.describe("Late storage events in another tab", () => {
  const endings = [
    {
      name: "sign-out",
      endSession: async (page: Page) => {
        await page.getByRole("button", { name: /^sign out$/i }).click();
        await expect(
          page.getByRole("textbox", { name: /username/i }),
        ).toBeVisible();
      },
    },
    {
      name: "cleared storage",
      endSession: (page: Page) => page.evaluate(() => localStorage.clear()),
    },
  ];

  for (const { name, endSession } of endings) {
    test(`a late ${name} event does not end the session started after it`, async ({
      context,
      page,
    }) => {
      await waitForSavedRefresh(page, () => signInAsAdmin(page));
      const oldTab = await context.newPage();
      const storageEvents = await holdStorageEvents(oldTab);
      await waitForSavedRefresh(oldTab, () => oldTab.goto("/"));
      await expect(greeting(oldTab)).toBeVisible();

      await endSession(page);
      await signIn(page, "care-nurse", "Ohcn@123");
      const nurseGreeting = await greeting(page).innerText();
      await expect(greeting(oldTab)).not.toHaveText(nurseGreeting);

      const logoutRequests: string[] = [];
      context.on("request", (request) => {
        if (new URL(request.url()).pathname === LOGOUT_PATH) {
          logoutRequests.push(request.url());
        }
      });
      await storageEvents.deliver();

      // The old tab moves to the new session instead of ending it.
      await expect(greeting(oldTab)).toHaveText(nurseGreeting);
      expect(logoutRequests).toEqual([]);
      expect((await readTokens(page)).refresh).not.toBeNull();
      await page.reload();
      await expect(greeting(page)).toHaveText(nurseGreeting);
    });
  }

  test("a refresh saved just after sign-out is not kept", async ({
    context,
    page,
  }) => {
    await waitForSavedRefresh(page, () => signInAsAdmin(page));
    const oldTab = await context.newPage();
    const storageEvents = await holdStorageEvents(oldTab);
    await waitForSavedRefresh(oldTab, () => oldTab.goto("/"));
    // The stored tokens now come from a tab other than the old one.
    await waitForSavedRefresh(page, () => page.reload());

    // Put the tokens back after the clear, as if a refresh was saved between
    // the clear and the event.
    await page.evaluate(
      ({ accessKey, refreshKey }) => {
        const access = localStorage.getItem(accessKey)!;
        const refresh = localStorage.getItem(refreshKey)!;
        localStorage.clear();
        localStorage.setItem(accessKey, access);
        localStorage.setItem(refreshKey, refresh);
      },
      { accessKey: ACCESS_TOKEN_KEY, refreshKey: REFRESH_TOKEN_KEY },
    );
    await storageEvents.deliver();

    await expect(
      oldTab.getByRole("textbox", { name: /username/i }),
    ).toBeVisible();
    await expectSignedOut(oldTab);
  });
});
