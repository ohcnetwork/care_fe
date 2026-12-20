import { expect, test } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import {
  createRoleUser,
  newSignedInPage,
  setFacilityOrganizationRole,
} from "tests/helper/roleUser";

// Flow: "View a facility" (flows/facility/facility/view-facility.mdx), step
// 1: the dashboard's Facilities tab lists the facilities where you belong to
// a department, and "View facility details" opens the facility's Overview.
// The user is created for the test and belongs to two new facilities only.

test.describe("Dashboard facility cards", () => {
  test("lists your facilities and opens a facility's overview", async ({
    browser,
    request,
  }) => {
    const first = await createFacility(request);
    const second = await createFacility(request);
    const user = await createRoleUser({ role: "Staff", facilityId: first.id });
    await setFacilityOrganizationRole({
      userId: user.id,
      role: "Doctor",
      facilityId: second.id,
    });

    const { context, page } = await newSignedInPage(browser, user);
    const panel = page.getByRole("tabpanel", { name: "Facilities" });
    try {
      await test.step("The Facilities tab lists both facilities", async () => {
        await page.goto("/");
        await expect(panel).toContainText(
          "These are the clinics, hospitals, or health centers you manage or belong to.",
        );
        const cards = panel.getByRole("link");
        await expect(cards).toHaveCount(2);
        for (const facility of [first, second]) {
          await expect(
            panel.getByRole("link", {
              name: `${facility.name} View facility details`,
            }),
          ).toBeVisible();
        }
      });

      await test.step("View facility details opens the facility's overview", async () => {
        await panel
          .getByRole("link", { name: `${second.name} View facility details` })
          .click();
        await expect(page).toHaveURL(
          new RegExp(`/facility/${second.id}/overview$`),
        );
        await expect(
          page.getByRole("heading", { name: "Quick links" }),
        ).toBeVisible();
        // The facility switcher at the top of the Overview names the facility.
        await expect(
          page.getByRole("main").getByRole("button", { name: second.name }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });
});
