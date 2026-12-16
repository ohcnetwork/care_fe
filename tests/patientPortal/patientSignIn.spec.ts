import { expect, test, type Page } from "@playwright/test";
import { parsePhoneNumberWithError } from "libphonenumber-js";

import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import {
  PORTAL_PRACTITIONER,
  createPortalFacility,
  createPortalPatient,
  failOtpAttempts,
  otpField,
  phoneField,
  practitionerCard,
  signInAsPortalPatient,
  wrongOtp,
} from "tests/helper/patientPortal";
import { apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  PATIENT_TEST_OTP,
  createSchedule,
  randomPatientPhone,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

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
  test("signs in with the code from the SMS and logs out", async ({ page }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    const shownNumber =
      parsePhoneNumberWithError(phoneNumber).formatInternational();

    await test.step("Open Patient sign-in from the landing page", async () => {
      await page.clock.install();
      await page.goto("/");
      await expect(
        page.getByText("Already registered? Log in to your account."),
      ).toBeVisible();
      await page.getByRole("link", { name: "Patient sign-in" }).click();
      await expect(page).toHaveURL(/\/login\?mode=patient$/);
      await expect(
        page.getByText("Sign in with your mobile number."),
      ).toBeVisible();
    });

    await test.step("Send a code to the phone number", async () => {
      await phoneField(page).fill(phoneNumber);
      await sendCode(page).click();
      await expectToast(
        page,
        "OTP has been sent to the respective mobile number",
      );
      await expect(
        page.getByText("Enter the code", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("We sent a 5-digit code by SMS.", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText(shownNumber, { exact: true })).toBeVisible();
      const resend = page.getByRole("button", {
        name: /^Resend OTP in \d+ seconds$/,
      });
      await expect(resend).toBeDisabled();
    });

    await test.step("Edit keeps the phone number", async () => {
      await page.getByRole("button", { name: "Edit phone number" }).click();
      await expect(phoneField(page)).toHaveValue(shownNumber);
      await sendCode(page).click();
      await expect(otpField(page)).toBeVisible();
    });

    await test.step("Resend OTP is offered after the countdown", async () => {
      await page.clock.runFor(30_000);
      const resend = page.getByRole("button", {
        name: "Resend OTP",
        exact: true,
      });
      await expect(resend).toBeEnabled();
    });

    await test.step("Verify the code and open the Appointments page", async () => {
      await otpField(page).fill(PATIENT_TEST_OTP);
      await verify(page).click();
      await expect(page).toHaveURL(/\/patient\/home$/);
      await expect(page.getByText("No appointments found")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Appointments", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Nearby Facilities", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: patient.name, exact: true }),
      ).toBeVisible();
    });

    await test.step("Log Out from the user menu", async () => {
      await page
        .getByRole("button", { name: patient.name, exact: true })
        .click();
      const menu = page.getByRole("menu");
      await expect(menu).toContainText(patient.name);
      await expect(menu).toContainText(phoneNumber);
      await menu.getByRole("menuitem", { name: "Log Out" }).click();
      await expect(page).toHaveURL(/\/login$/);
      await expect(
        page.getByRole("tab", { name: "Staff sign-in" }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => localStorage.getItem("care_patient_token")),
      ).toBeNull();
    });

    await test.step("The portal asks for a sign-in again", async () => {
      await page.goto("/patient/home");
      await expect(page).toHaveURL(/\/login\?redirect=/);
      await expect(
        page.getByRole("tab", { name: "Staff sign-in", selected: true }),
      ).toBeVisible();
    });
  });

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

  test.describe("the public pages forget a sign-in after 14 minutes", () => {
    let facilityId: string;

    test.beforeEach(async ({ request }) => {
      const facility = await createPortalFacility(request);
      facilityId = facility.id;
      await createSchedule(request, { facilityId, isPublic: true });
    });

    test("a sign-in of 15 minutes ago asks for a code to book", async ({
      page,
      request,
    }) => {
      test.fixme(
        true,
        "Written for the patient portal before its redesign (#17587): rework for the new pages",
      );
      await signInAsPortalPatient(page, request, randomPatientPhone(), {
        minutesAgo: 15,
      });

      await page.goto(`/facility/${facilityId}`);
      await expect(practitionerCard(page)).toBeVisible();
      await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Home" })).toBeHidden();

      await practitionerCard(page)
        .getByRole("button", { name: "Book Appointment" })
        .click();
      await expect(page).toHaveURL(/\/otp\/send$/);
      await expect(
        page.getByText("Enter phone number to login/register"),
      ).toBeVisible();

      await page.goto("/");
      await expect(
        page.getByRole("link", { name: "Patient sign-in" }),
      ).toBeVisible();

      // The portal itself still accepts the sign-in.
      await page.goto("/patient/home");
      await expect(
        page.getByRole("link", { name: "Book Appointment" }),
      ).toBeVisible();
    });

    test("a sign-in of 5 minutes ago books without a code", async ({
      page,
      request,
    }) => {
      test.fixme(
        true,
        "Written for the patient portal before its redesign (#17587): rework for the new pages",
      );
      await signInAsPortalPatient(page, request, randomPatientPhone(), {
        minutesAgo: 5,
      });

      await page.goto(`/facility/${facilityId}`);
      await expect(practitionerCard(page)).toBeVisible();
      await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Sign in" })).toBeHidden();

      await practitionerCard(page)
        .getByRole("button", { name: "Book Appointment" })
        .click();
      await expect(page).toHaveURL(/\/book-appointment$/);
      await expect(
        page.getByText(`Book an appointment with ${PORTAL_PRACTITIONER}`),
      ).toBeVisible();

      await page.goto("/");
      await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Patient sign-in" }),
      ).toBeHidden();
    });
  });
});
