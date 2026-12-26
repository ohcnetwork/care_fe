import { expect, test, type Locator, type Page } from "tests/test";

import {
  expectSignInSucceeds,
  newStrongPassword,
} from "tests/helper/accountSecurity";
import { signedOut } from "tests/helper/patientPortal";
import { createUserViaApi } from "tests/helper/roleUser";
import { PATIENT_TEST_OTP } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

/**
 * The phone number step and the code step of the password reset: the resend
 * countdown, a resent code, Change Phone Number and Back to email reset.
 * Development backends accept the same code (45612) for every phone number.
 */

test.use({ storageState: signedOut });

const OTP_SENT = "If this phone number is registered, you will receive an OTP.";

// The clock is fake, so earlier toasts stay up until it runs on.
const otpSentToasts = (page: Page) =>
  page.locator(".toaster.group").getByText(OTP_SENT, { exact: true });

/**
 * Waits for `locator` to show. While the clock is paused, each check moves it
 * on 1 ms, so the page can finish work it runs on timers (TanStack Query
 * passes results on with setTimeout) while the countdown stays put.
 */
async function expectShown(page: Page, locator: Locator) {
  await expect
    .poll(async () => {
      await page.clock.runFor(1);
      return locator.isVisible();
    })
    .toBe(true);
}

/**
 * Runs the paused clock on by `seconds`, one second at a time, waiting each
 * time for the countdown on `button` to change. The countdown restarts its
 * timer each time it shows a new second, so a longer jump loses a tick.
 */
async function passSeconds(page: Page, button: Locator, seconds: number) {
  for (let second = 0; second < seconds; second += 1) {
    const before = (await button.textContent()) ?? "";
    await page.clock.runFor(1_000);
    await expect(button).not.toHaveText(before);
  }
}

const card = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });

async function openPhoneReset(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await card(page, "Forgot password?")
    .getByRole("button", { name: "Reset using phone number" })
    .click();
  await expect(card(page, "Reset using phone number")).toBeVisible();
}

/** Sends a code to the number on the phone step and waits for the code step. */
async function sendOtp(page: Page, phoneNumber: string) {
  const phoneStep = card(page, "Reset using phone number");
  const phone = phoneStep.getByPlaceholder("Enter phone number");
  await phone.fill(phoneNumber);
  const sent = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/otp/password_reset/send/") &&
      response.ok(),
  );
  await phoneStep.getByRole("button", { name: "Send OTP" }).click();
  await sent;
  await expectShown(page, otpSentToasts(page).last());
  return card(page, "Reset Password");
}

const otpInput = (page: Page) => page.locator("#reset_otp");
const newPassword = (page: Page) => page.getByPlaceholder("New Password");
const confirmPassword = (page: Page) =>
  page.getByPlaceholder("Confirm Password");

test.describe("Password reset with a phone number", () => {
  test("the resend countdown, a resent code, and Change Phone Number clearing the code step", async ({
    page,
    browser,
  }) => {
    const user = await createUserViaApi();
    const password = newStrongPassword();
    await page.clock.install();
    await openPhoneReset(page);
    // Pause the clock before the countdown starts, so it reads 30 however
    // long the page takes to show it; the checks below move it on.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
    const codeStep = await sendOtp(page, user.phoneNumber);

    const resend = (seconds?: number) =>
      codeStep.getByRole("button", {
        name:
          seconds === undefined
            ? "Resend OTP"
            : `Resend OTP in ${seconds} seconds`,
        exact: true,
      });

    await test.step("Resend OTP counts down from 30 seconds", async () => {
      const countdown = codeStep.getByRole("button", { name: /^Resend OTP/ });
      await expectShown(page, resend(30));
      await expect(resend(30)).toBeDisabled();
      await passSeconds(page, countdown, 1);
      await expect(resend(29)).toBeDisabled();
      await passSeconds(page, countdown, 10);
      await expect(resend(19)).toBeDisabled();
      await passSeconds(page, countdown, 19);
      await expect(resend()).toBeEnabled();
    });

    await test.step("Resend OTP sends a new code and starts the countdown again", async () => {
      const sent = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().includes("/otp/password_reset/send/") &&
          response.ok(),
      );
      await resend().click();
      await sent;
      await expectShown(page, otpSentToasts(page).last());
      await expectShown(page, resend(30));
      await expect(resend(30)).toBeDisabled();
      // The countdown is checked; let the clock run again for the rest.
      await page.clock.resume();
    });

    await test.step("Change Phone Number opens the phone step and clears the code step", async () => {
      await otpInput(page).click();
      await otpInput(page).pressSequentially(PATIENT_TEST_OTP);
      await newPassword(page).fill(password);
      await confirmPassword(page).fill(password);
      await expect(
        codeStep.getByRole("button", { name: "Reset Password", exact: true }),
      ).toBeEnabled();

      await codeStep
        .getByRole("button", { name: "Change Phone Number", exact: true })
        .click();
      await expect(card(page, "Reset using phone number")).toBeVisible();
      await expect(codeStep).toBeHidden();

      const again = await sendOtp(page, user.phoneNumber);
      await expect(otpInput(page)).toHaveValue("");
      await expect(newPassword(page)).toHaveValue("");
      await expect(confirmPassword(page)).toHaveValue("");
      await expect(
        again.getByRole("button", { name: "Reset Password", exact: true }),
      ).toBeDisabled();
    });

    await test.step("The resent code resets the password", async () => {
      await otpInput(page).click();
      await otpInput(page).pressSequentially(PATIENT_TEST_OTP);
      await newPassword(page).fill(password);
      await confirmPassword(page).fill(password);
      await card(page, "Reset Password")
        .getByRole("button", { name: "Reset Password", exact: true })
        .click();
      await expectToast(page, "Password Reset successfully");
      await expect(card(page, "Staff sign-in")).toBeVisible();
    });

    await expectSignInSucceeds(browser, { username: user.username, password });
  });

  test("Back to email reset opens the username form", async ({ page }) => {
    await test.step("From the phone reset, click Back to email reset", async () => {
      await openPhoneReset(page);
      await card(page, "Reset using phone number")
        .getByRole("button", { name: "Back to email reset", exact: true })
        .click();
    });

    await test.step("The username form replaces the phone reset", async () => {
      const usernameForm = card(page, "Forgot password?");
      await expect(usernameForm).toBeVisible();
      await expect(
        usernameForm.getByRole("textbox", { name: "Username", exact: true }),
      ).toBeVisible();
      await expect(
        usernameForm.getByRole("button", { name: "Send Reset Link" }),
      ).toBeVisible();
      await expect(card(page, "Reset using phone number")).toBeHidden();
    });
  });
});
