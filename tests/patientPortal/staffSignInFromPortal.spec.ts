import { expect, test, type Page } from "@playwright/test";

import { homeGreeting, staffSignInCard } from "tests/helper/accountSecurity";
import {
  createPatientSession,
  createPublicPatient,
  getPatientArea,
  signedOut,
  usePatientToken,
} from "tests/helper/patientPortal";
import { createRoleUser } from "tests/helper/roleUser";
import { PATIENT_TEST_OTP } from "tests/helper/scheduling";

/**
 * A staff sign-in on a browser that is signed in to the patient portal, and
 * the staff Log Out ending both sessions.
 */

test.use({ storageState: signedOut });

const signInTab = (page: Page, name: "Staff sign-in" | "Patient sign-in") =>
  page.getByRole("tab", { name, exact: true });

test.describe("Staff sign-in over a patient portal session", () => {
  test("staff sign in from /login?mode=staff, and Log Out also ends the portal session", async ({
    page,
    request,
  }) => {
    const staff = await createRoleUser({ role: "Staff" });
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    const patient = await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await test.step("The patient portal is signed in", async () => {
      await page.goto("/patient/home");
      await expect(page).toHaveURL(/\/patient\/home$/);
      await expect(
        page.getByRole("heading", {
          name: new RegExp(`, ${patient.name.split(" ")[0]}$`),
        }),
      ).toBeVisible();
    });

    await test.step("Signing in as staff opens the staff home", async () => {
      await page.goto("/login?mode=staff");
      const card = staffSignInCard(page);
      await card
        .getByRole("textbox", { name: "Username", exact: true })
        .fill(staff.username);
      await card.getByLabel("Password", { exact: true }).fill(staff.password);
      await card.getByRole("button", { name: "Sign in", exact: true }).click();

      await expect(homeGreeting(page)).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/");
      await expect(
        page.getByRole("heading", { name: new RegExp(patient.name) }),
      ).toHaveCount(0);
    });

    await test.step("Log Out in the sidebar user menu opens the sign-in page", async () => {
      await page.goto(`/facility/${staff.facilityId}/overview`);
      await page
        .locator('[data-sidebar="sidebar"]')
        .getByRole("button", {
          name: `${staff.firstName} ${staff.lastName}`,
          exact: true,
        })
        .click();
      await page
        .getByRole("menuitem", { name: "Log Out", exact: true })
        .click();

      await expect(page).toHaveURL(/\/login$/);
      await expect(staffSignInCard(page)).toBeVisible();
      expect(
        await page.evaluate(() => [
          localStorage.getItem("care_access_token"),
          localStorage.getItem("care_patient_token"),
        ]),
      ).toEqual([null, null]);
    });

    await test.step("/patient/home asks for a patient sign-in again", async () => {
      await page.goto("/patient/home");

      // `/patient/home` is shared with the staff patient page, so the
      // sign-in page opens on its default tab.
      await expect(page).toHaveURL(/\/login\?/);
      const redirect = new URL(page.url()).searchParams.get("redirect");
      expect(new URL(redirect!).pathname).toBe("/patient/home");
      await signInTab(page, "Patient sign-in").click();
      await page
        .getByRole("textbox", { name: "Phone Number" })
        .fill(session.phoneNumber);
      await page
        .getByRole("button", { name: "Send code", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "5-digit code" })
        .fill(PATIENT_TEST_OTP);
      await page
        .getByRole("button", { name: "Verify & sign in", exact: true })
        .click();

      await expect(page).toHaveURL(/\/patient\/home$/);
      await expect(
        page.getByRole("heading", {
          name: new RegExp(`, ${patient.name.split(" ")[0]}$`),
        }),
      ).toBeVisible();
    });
  });
});
