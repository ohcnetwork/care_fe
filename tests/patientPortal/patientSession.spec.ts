import { expect, test, type Page } from "@playwright/test";

import {
  createPatientSession,
  createPublicPatient,
  expiredPatientToken,
  getPatientArea,
  getStaffId,
  randomPhoneNumber,
  signInAsPatient,
  signedOut,
  usePatientToken,
} from "tests/helper/patientPortal";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: signedOut });

// A number with nobody on it goes to the selection page, not home.
async function signInWithPatient(
  page: Page,
  request: Parameters<typeof signInAsPatient>[1],
) {
  const session = await createPatientSession(request);
  const area = await getPatientArea(request);
  await createPublicPatient(request, session, area.leaf.id);
  await usePatientToken(page, session);
}

const signInTab = (page: Page, name: "Staff sign-in" | "Patient sign-in") =>
  page.getByRole("tab", { name, exact: true });

const redirectOf = (page: Page) =>
  new URL(new URL(page.url()).searchParams.get("redirect")!).pathname;

test.describe("Expired patient session", () => {
  test.beforeEach(async ({ page }) => {
    await usePatientToken(page, {
      phoneNumber: randomPhoneNumber(),
      token: expiredPatientToken(),
    });
  });

  for (const path of ["/patient/visits", "/patient/home"]) {
    test(`${path} shows the session expired page`, async ({ page }) => {
      await page.goto(path);

      await expect(page).toHaveURL(/\/session-expired\?redirect=/);
      expect(redirectOf(page)).toBe(path);
      await expect(
        page.getByRole("heading", { name: "Welcome back!" }),
      ).toBeVisible();
    });
  }

  test("log in again opens the patient sign-in and keeps the page", async ({
    page,
  }) => {
    await page.goto("/patient/visits");
    await page.getByRole("button", { name: "Log in again" }).click();

    await expect(page).toHaveURL(/\/login\?/);
    expect(new URL(page.url()).searchParams.get("mode")).toBe("patient");
    expect(redirectOf(page)).toBe("/patient/visits");
    await expect(signInTab(page, "Patient sign-in")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      await page.evaluate(() => localStorage.getItem("care_patient_token")),
    ).toBeNull();
  });

  test("the sign-in page stays open", async ({ page }) => {
    await page.goto("/login?mode=patient");

    await expect(page).toHaveURL(/\/login\?mode=patient$/);
    await expect(signInTab(page, "Patient sign-in")).toBeVisible();
  });

  test("the public pages show Sign in", async ({ page }) => {
    await page.goto("/facilities");

    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Account" })).toHaveCount(0);
  });

  test("a doctor's booking link shows the patient sign-in card", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const staffId = await getStaffId(request);
    const otp = `/facility/${facilityId}/appointments/${staffId}/otp/send`;

    await page.goto(otp);

    await expect(page).toHaveURL(new RegExp(`${otp}$`));
    await expect(
      page.getByRole("heading", { name: "Patient sign-in" }),
    ).toBeVisible();
  });
});

test.describe("Signed-out patient pages", () => {
  test("a patient-only page opens the patient sign-in", async ({ page }) => {
    await page.goto("/patient/visits");

    await expect(page).toHaveURL(/\/login\?/);
    expect(new URL(page.url()).searchParams.get("mode")).toBe("patient");
    expect(redirectOf(page)).toBe("/patient/visits");
    await expect(signInTab(page, "Patient sign-in")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("signing in from a booking link goes on to the booking", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const staffId = await getStaffId(request);
    const booking = `/facility/${facilityId}/appointments/${staffId}`;

    await page.goto(`${booking}/otp/send`);
    await page
      .getByRole("textbox", { name: /phone number/i })
      .fill(randomPhoneNumber().slice(3));
    await page.getByRole("button", { name: "Send code" }).click();
    await page.getByRole("textbox", { name: "5-digit code" }).fill("45612");
    await page.getByRole("button", { name: "Verify & sign in" }).click();

    await expect(page).toHaveURL(new RegExp(`${booking}/book-appointment`));
    await expect(
      page.getByRole("heading", { name: "Choose a date and time" }),
    ).toBeVisible();
  });
});

test.describe("Signed-in patient", () => {
  test("/ goes to the patient home", async ({ page, request }) => {
    await signInWithPatient(page, request);

    await page.goto("/");

    await expect(page).toHaveURL(/\/patient\/home$/);
  });

  test("/login goes to the patient home", async ({ page, request }) => {
    await signInWithPatient(page, request);

    await page.goto("/login");

    await expect(page).toHaveURL(/\/patient\/home$/);
  });

  test("/login with a redirect goes to that page", async ({
    page,
    request,
  }) => {
    await signInAsPatient(page, request);
    const target = new URL("/patient/visits", "http://localhost:4000");

    await page.goto(`/login?${new URLSearchParams({ redirect: target.href })}`);

    await expect(page).toHaveURL(/\/patient\/visits$/);
  });

  test("/login ignores a redirect to another site", async ({
    page,
    request,
  }) => {
    await signInWithPatient(page, request);

    await page.goto(
      `/login?${new URLSearchParams({ redirect: "https://example.com/x" })}`,
    );

    await expect(page).toHaveURL(/\/patient\/home$/);
  });

  test("/login ignores a redirect whose path leaves the site", async ({
    page,
    request,
    baseURL,
  }) => {
    await signInWithPatient(page, request);
    const target = `${new URL(baseURL ?? "").origin}//example.com/x`;

    await page.goto(`/login?${new URLSearchParams({ redirect: target })}`);

    await expect(page).toHaveURL(/\/patient\/home$/);
  });

  test("/login?mode=staff opens the staff sign-in", async ({
    page,
    request,
  }) => {
    await signInAsPatient(page, request);

    await page.goto("/login?mode=staff");

    await expect(page).toHaveURL(/\/login\?mode=staff$/);
    await expect(
      page.getByRole("textbox", { name: /username/i }),
    ).toBeVisible();
  });

  test("a staff page or an unknown URL shows not found", async ({
    page,
    request,
  }) => {
    await signInAsPatient(page, request);
    const facilityId = getFacilityId();

    for (const path of [`/facility/${facilityId}/settings/devices`, "/x-y-z"]) {
      await page.goto(path);

      await expect(
        page.getByRole("heading", { name: "Page Not Found" }),
      ).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
    }
  });

  test("a doctor's booking link skips the sign-in", async ({
    page,
    request,
  }) => {
    await signInAsPatient(page, request);
    const facilityId = getFacilityId();
    const staffId = await getStaffId(request);
    const booking = `/facility/${facilityId}/appointments/${staffId}`;

    await page.goto(`${booking}/otp/send`);

    await expect(page).toHaveURL(new RegExp(`${booking}/book-appointment`));
  });

  test("sign out ends the session and opens the patient sign-in", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    const patient = await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/patient/home");
    await page.getByRole("button", { name: patient.name }).first().click();
    await page.getByRole("menuitem", { name: "Log Out" }).click();

    await expect(page).toHaveURL(/\/login\?mode=patient/);
    expect(
      await page.evaluate(() => [
        localStorage.getItem("care_patient_token"),
        localStorage.getItem("care_selected_patient"),
      ]),
    ).toEqual([null, null]);

    await page.goBack();
    await expect(page).not.toHaveURL(/\/patient\/home$/);
  });
});
