import { expect, test } from "@playwright/test";

import { FACILITY_TIME_ZONE } from "tests/helper/appointments";

/**
 * Finding a facility and a practitioner without signing in: the landing
 * page search, the public facility list and a facility page.
 * Docs: flows/scheduling/patient-portal/find-a-facility.mdx.
 *
 * Every test lists a facility of its own. The fixture facilities are in the
 * state (Kerala); the landing page offers districts, so the listed facility
 * is in the district Ernakulam.
 */

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: FACILITY_TIME_ZONE,
});

test.describe("Find a facility", () => {
  test.describe("signed in as staff", () => {
    test.use({ storageState: "tests/.auth/user.json" });

    test("the public facility list sends staff to their home", async ({
      page,
    }) => {
      await page.goto("/facilities");

      await expect(page).toHaveURL(/\/$/);
      await expect(
        page.getByRole("heading", {
          name: /^Good (Morning|Afternoon|Evening)/,
        }),
      ).toBeVisible();
    });
  });
});
