import { expect, test, type Page } from "@playwright/test";

import {
  homeGreeting,
  staffSignInCard,
  withSignedOutPage,
} from "tests/helper/accountSecurity";
import {
  createPortalFacility,
  getStaffId,
  signedOut,
} from "tests/helper/patientPortal";
import {
  apiRequest,
  createRoleUser,
  type ApiError,
  type Credentials,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

/**
 * Staff sessions: where a sign-in lands, staff opening public links, and a
 * session left open longer than the access token lives.
 */

/** Fills the staff sign-in form on the open sign-in page and submits it. */
async function signInOnOpenPage(page: Page, user: Credentials) {
  const card = staffSignInCard(page);
  await card
    .getByRole("textbox", { name: "Username", exact: true })
    .fill(user.username);
  await card.getByLabel("Password", { exact: true }).fill(user.password);
  await card.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Signs out from the home page's menu. */
async function signOutFromHome(page: Page) {
  await page
    .locator('[data-cy="dashboard-greeting"]')
    .getByRole("button")
    .click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(staffSignInCard(page)).toBeVisible();
}

test.describe("Sign-in redirect to another site", () => {
  test.use({ storageState: signedOut });

  test("a redirect to another site opens the staff home and stays in CARE", async ({
    page,
    baseURL,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const offSite: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).hostname === "example.com") {
        offSite.push(request.url());
      }
    });

    for (const redirect of ["https://example.com/x", "//example.com/x"]) {
      await test.step(`redirect=${redirect}`, async () => {
        await page.goto(`/login?redirect=${redirect}`);
        await signInOnOpenPage(page, user);

        await expect(homeGreeting(page)).toBeVisible();
        expect(new URL(page.url()).origin).toBe(new URL(baseURL!).origin);
        expect(new URL(page.url()).pathname).toBe("/");
        expect(offSite).toEqual([]);

        await signOutFromHome(page);
      });
    }
  });
});

test.describe("Public links for a signed-in staff user", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  test("a public facility page and a doctor's booking link open the staff home, and the public pages when signed out", async ({
    page,
    browser,
    request,
  }) => {
    const facility = await createPortalFacility(request);
    const doctorId = await getStaffId(request);
    const facilityPage = `/facility/${facility.id}`;
    const bookingLink = `${facilityPage}/appointments/${doctorId}/otp/send`;

    await test.step("Signed in as staff, both links open the staff home", async () => {
      for (const link of [facilityPage, bookingLink]) {
        await page.goto(link);
        await expect(page).toHaveURL(/\/$/);
        await expect(homeGreeting(page)).toBeVisible();
      }
    });

    await test.step("In a private window, the public pages open", async () => {
      await withSignedOutPage(browser, async (privatePage) => {
        await privatePage.goto(facilityPage);
        await expect(privatePage).toHaveURL(new RegExp(`${facilityPage}$`));
        await expect(
          privatePage.getByRole("heading", { level: 1, name: facility.name }),
        ).toBeVisible();

        await privatePage.goto(bookingLink);
        await expect(privatePage).toHaveURL(new RegExp(`${bookingLink}$`));
        await expect(
          privatePage.getByRole("heading", { name: "Patient sign-in" }),
        ).toBeVisible();
        await expect(homeGreeting(privatePage)).toHaveCount(0);
      });
    });
  });
});

test.describe("A staff session left open", () => {
  test.use({ storageState: signedOut });

  test("after 31 idle minutes a patient still opens without signing in again", async ({
    page,
  }) => {
    const user = await createRoleUser({ role: "Doctor" });
    const facilityId = getFacilityId();
    const patientId = getPatientId();
    const patient = await apiRequest<{ name: string }>(
      `/api/v1/patient/${patientId}/`,
    );
    const refreshes: number[] = [];
    page.on("response", (response) => {
      if (new URL(response.url()).pathname === "/api/v1/auth/token/refresh/") {
        refreshes.push(response.status());
      }
    });
    const leftPages: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame()) return;
      const { pathname } = new URL(frame.url());
      if (pathname === "/login" || pathname === "/session-expired") {
        leftPages.push(frame.url());
      }
    });

    await page.clock.install();
    await page.goto("/login");
    await signInOnOpenPage(page, user);
    await expect(homeGreeting(page)).toBeVisible();
    leftPages.length = 0;
    const signedInTokens = await page.evaluate(() => ({
      access: localStorage.getItem("care_access_token")!,
      refresh: localStorage.getItem("care_refresh_token")!,
    }));

    await test.step("The tab stays in the background for 31 minutes", async () => {
      const other = await page.context().newPage();
      await other.bringToFront();
      // Run the timers of 31 minutes, a minute at a time, so each token
      // refresh reaches the backend before the next one is due.
      for (let minute = 0; minute < 31; minute++) {
        await page.clock.runFor(60_000);
        if (minute % 5 === 4) {
          await expect
            .poll(() => refreshes.length)
            .toBeGreaterThanOrEqual(Math.floor((minute + 1) / 5));
        }
      }
      await other.close();
      await page.bringToFront();
      expect(refreshes.length).toBeGreaterThanOrEqual(6);
      expect(refreshes.every((status) => status === 200)).toBe(true);
    });

    await test.step("The tokens of the sign-in no longer work", async () => {
      // As if they had expired: the backend refuses them from now on.
      await apiRequest("/api/v1/auth/logout/", {
        body: signedInTokens,
        headers: {
          Authorization: `Bearer ${signedInTokens.access}`,
          "Content-Type": "application/json",
        },
      });
      const refused = await apiRequest("/api/v1/users/getcurrentuser/", {
        headers: { Authorization: `Bearer ${signedInTokens.access}` },
      }).then(
        () => 200,
        (error: ApiError) => error.status,
      );
      expect([401, 403]).toContain(refused);
      const current = await page.evaluate(() =>
        localStorage.getItem("care_access_token"),
      );
      expect(current).toBeTruthy();
      expect(current).not.toBe(signedInTokens.access);
    });

    await test.step("Open a patient: the data loads", async () => {
      await page.goto(`/facility/${facilityId}/patient/${patientId}`);
      const generalInfo = page.locator("#general-info");
      await expect(
        generalInfo
          .getByText("Full Name", { exact: true })
          .locator("xpath=following-sibling::*[1]"),
      ).toHaveText(patient.name);
      await expect(
        page.getByRole("heading", { name: "Welcome back!" }),
      ).toHaveCount(0);
      expect(leftPages).toEqual([]);
    });
  });
});
