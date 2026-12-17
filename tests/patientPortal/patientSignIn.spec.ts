import { expect, test, type Page } from "@playwright/test";

import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import {
  failOtpAttempts,
  otpField,
  phoneField,
  wrongOtp,
} from "tests/helper/patientPortal";
import { apiBaseUrl } from "tests/helper/questionnaireV2";
import { PATIENT_TEST_OTP, randomPatientPhone } from "tests/helper/scheduling";

/**
 * Patient sign-in with a phone number and a one-time code, its refusals and
 * lock, sign-out, and the 14-minute window of the public pages.
 * Docs: flows/scheduling/patient-portal/sign-in-to-the-patient-portal.mdx.
 *
 * Non-production backends send no SMS and accept the code 45612 for every
 * number (`send_otp` in care/emr/api/otp_viewsets/login.py). Each test uses
 * a new phone number: wrong codes count against the number for 60 minutes.
 */

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: FACILITY_TIME_ZONE,
});

const sendCode = (page: Page) =>
  page.getByRole("button", { name: "Send code", exact: true });
const verify = (page: Page) =>
  page.getByRole("button", { name: "Verify & sign in", exact: true });
/** The messages under the code and the phone number fields. */
const otpError = (page: Page) => page.locator("#patient-otp-error");
const phoneError = (page: Page) => page.locator("#patient-phone-error");

test.describe("Patient sign-in", () => {
  test("rejects an invalid number and wrong codes", async ({ page }) => {
    await page.goto("/login?mode=patient");

    await test.step("A number that is too short is not sent", async () => {
      await phoneField(page).fill("+91 98765");
      await sendCode(page).click();
      await expect(phoneError(page)).toHaveText(
        "Entered phone number is not valid",
      );
      await expect(otpField(page)).toBeHidden();
    });

    await test.step("A landline number is refused by Care", async () => {
      await phoneField(page).fill("+914842345678");
      await sendCode(page).click();
      await expect(phoneError(page)).toHaveText(
        "Value error, Invalid phone number",
      );
      await expect(otpField(page)).toBeHidden();
    });

    await test.step("A short code is not checked", async () => {
      await phoneField(page).fill(randomPatientPhone());
      await sendCode(page).click();
      await otpField(page).fill("1234");
      await verify(page).click();
      await expect(otpError(page)).toHaveText(
        "Invalid OTP, Please check the OTP and try again",
      );
    });

    await test.step("Wrong codes are refused, and the third ends the code", async () => {
      for (const message of [
        "Invalid OTP",
        "Invalid OTP",
        "Too many wrong attempts. Please request a new OTP.",
      ]) {
        await otpField(page).fill(wrongOtp());
        await verify(page).click();
        await expect(otpError(page)).toHaveText(message);
      }
    });

    await test.step("The right code no longer works without a new one", async () => {
      await otpField(page).fill(PATIENT_TEST_OTP);
      await verify(page).click();
      await expect(otpError(page)).toHaveText("Invalid OTP");
      await expect(page).toHaveURL(/\/login\?mode=patient$/);
      expect(
        await page.evaluate(() => localStorage.getItem("care_patient_token")),
      ).toBeNull();
    });
  });

  test("sends at most ten codes to a number in an hour", async ({
    page,
    request,
  }) => {
    const phoneNumber = randomPatientPhone();
    for (let sent = 0; sent < 10; sent++) {
      const response = await request.post(`${apiBaseUrl()}/api/v1/otp/send/`, {
        data: { phone_number: phoneNumber },
      });
      expect(response.ok(), await response.text()).toBe(true);
    }

    await page.goto("/login?mode=patient");
    await phoneField(page).fill(phoneNumber);
    await sendCode(page).click();
    await expect(phoneError(page)).toHaveText("Max Retries has exceeded");
    await expect(otpField(page)).toBeHidden();
  });

  test("locks the number after five wrong codes", async ({ page, request }) => {
    const phoneNumber = randomPatientPhone();
    // Four wrong codes in the hour before (two codes sent).
    await failOtpAttempts(request, phoneNumber, 4);

    await page.goto("/login?mode=patient");
    await phoneField(page).fill(phoneNumber);
    await sendCode(page).click();
    await expect(otpField(page)).toBeVisible();

    await test.step("The fifth wrong code is refused", async () => {
      await otpField(page).fill(wrongOtp());
      await verify(page).click();
      await expect(otpError(page)).toHaveText("Invalid OTP");
    });

    await test.step("The right code no longer signs in", async () => {
      await otpField(page).fill(PATIENT_TEST_OTP);
      await verify(page).click();
      await expect(otpError(page)).toHaveText(
        "Too many failed login attempts. Try again later.",
      );
      await expect(page).toHaveURL(/\/login\?mode=patient$/);
    });

    await test.step("Send code is refused too", async () => {
      await page.getByRole("button", { name: "Edit phone number" }).click();
      await sendCode(page).click();
      await expect(phoneError(page)).toHaveText(
        "Too many failed login attempts. Try again later.",
      );
      await expect(otpField(page)).toBeHidden();
    });
  });
});
