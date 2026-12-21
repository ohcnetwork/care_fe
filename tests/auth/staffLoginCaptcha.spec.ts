import { expect, test, type Page } from "@playwright/test";

import {
  SIGN_IN_REFUSED,
  homeGreeting,
  staffSignInCard,
} from "tests/helper/accountSecurity";
import { signedOut } from "tests/helper/patientPortal";
import { createRoleUser, type Credentials } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

/**
 * The reCAPTCHA of the staff sign-in after too many wrong passwords.
 *
 * Local and CI backends turn the sign-in limit off (`DISABLE_RATELIMIT`), so
 * the login API here answers like a backend with the limit on (5 tries, then
 * 429 "Too Many Requests Provide Captcha" until a captcha comes with the
 * sign-in), and Google's script is replaced by a box that returns a test
 * token. Every other sign-in goes to the real backend.
 */

test.use({ storageState: signedOut });

const SIGN_IN_LIMIT = 5;
const CAPTCHA_TOKEN = "e2e-captcha-token";

/** A stand-in for Google's reCAPTCHA script (explicit render). */
const RECAPTCHA_STUB = `
window.grecaptcha = {
  render(container, options) {
    const label = document.createElement("label");
    label.dataset.sitekey = options.sitekey;
    const box = document.createElement("input");
    box.type = "checkbox";
    box.addEventListener("change", () => options.callback(${JSON.stringify(CAPTCHA_TOKEN)}));
    label.append(box, "I'm not a robot");
    container.appendChild(label);
    return 0;
  },
  getResponse: () => "",
  reset() {},
  execute() {},
};
// Google calls the onload callback after its own script has loaded.
(function ready() {
  try {
    window.onloadcallback?.();
  } catch {
    setTimeout(ready, 20);
  }
})();
`;

async function captchaEnforcingBackend(page: Page, username: string) {
  const signIns: Record<string, unknown>[] = [];
  let failures = 0;
  await page.route("**/api/v1/auth/login/", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    signIns.push(body);
    if (
      body.username === username &&
      failures >= SIGN_IN_LIMIT &&
      body["g-recaptcha-response"] !== CAPTCHA_TOKEN
    ) {
      await route.fulfill({
        status: 429,
        json: { status: "429", detail: "Too Many Requests Provide Captcha" },
      });
      return;
    }
    const response = await route.fetch();
    if (body.username === username && response.status() === 401) failures++;
    await route.fulfill({ response });
  });
  await page.route("https://www.google.com/recaptcha/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: RECAPTCHA_STUB }),
  );
  return signIns;
}

async function submit(page: Page, { username, password }: Credentials) {
  const card = staffSignInCard(page);
  await card
    .getByRole("textbox", { name: "Username", exact: true })
    .fill(username);
  await card.getByLabel("Password", { exact: true }).fill(password);
  const response = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/v1/auth/login/",
  );
  await card.getByRole("button", { name: "Sign in", exact: true }).click();
  return (await response).status();
}

test.describe("Staff sign-in reCAPTCHA", () => {
  test("too many wrong passwords ask for the captcha, and a ticked captcha with the right password signs in", async ({
    page,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const signIns = await captchaEnforcingBackend(page, user.username);
    await page.goto("/login");
    const card = staffSignInCard(page);
    const captcha = card.getByRole("checkbox", { name: "I'm not a robot" });
    const wrong = { username: user.username, password: `${user.password}-x` };

    await test.step(`${SIGN_IN_LIMIT} wrong passwords are refused without a captcha`, async () => {
      for (let attempt = 0; attempt < SIGN_IN_LIMIT; attempt++) {
        expect(await submit(page, wrong)).toBe(401);
        if (attempt === 0) await expectToast(page, SIGN_IN_REFUSED);
      }
      await expect(captcha).toHaveCount(0);
    });

    await test.step("The next wrong password asks for the captcha under Password", async () => {
      expect(await submit(page, wrong)).toBe(429);
      await expectToast(page, "Too Many Requests Provide Captcha");
      await expect(captcha).toBeVisible();
      await expect(captcha.locator("xpath=..")).toHaveAttribute(
        "data-sitekey",
        /.+/,
      );
      const password = await card
        .getByLabel("Password", { exact: true })
        .boundingBox();
      const box = await captcha.boundingBox();
      expect(box!.y).toBeGreaterThan(password!.y + password!.height);
    });

    await test.step("Without ticking it, the right password is still refused", async () => {
      expect(await submit(page, user)).toBe(429);
      await expect(homeGreeting(page)).toHaveCount(0);
    });

    await test.step("Tick it, enter the right password and sign in", async () => {
      await expect(captcha).toBeVisible();
      await captcha.check();
      expect(await submit(page, user)).toBe(200);
      expect(signIns.at(-1)).toMatchObject({
        username: user.username,
        "g-recaptcha-response": CAPTCHA_TOKEN,
      });
      await expect(homeGreeting(page)).toBeVisible();
    });
  });
});
