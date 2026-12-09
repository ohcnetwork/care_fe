import { expect, test } from "@playwright/test";
import { getFacilityId, getFacilityName } from "tests/support/facilityId";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

test.describe("Authenticated User Flow", () => {
  test("should access dashboard when logged in", async ({ page }) => {
    // Navigate to a protected page
    await page.goto("/");

    // Verify user is logged in
    // Adjust these selectors based on your actual application
    await expect(
      page.getByRole("heading", {
        name: /^Good (Morning|Afternoon|Evening), .+/,
      }),
    ).toBeVisible();
  });

  test("should be able to navigate to facilities", async ({
    page,
    request,
  }) => {
    const facilityPath = `/facility/${getFacilityId()}/overview`;
    const facilityName = await getFacilityName(request);
    await page.goto("/");
    await page
      .getByRole("tabpanel")
      .getByRole("link")
      .filter({
        has: page.getByRole("heading", { name: facilityName, exact: true }),
      })
      .click();
    await expect(page).toHaveURL(facilityPath);
    await expect(
      page.getByRole("link", { name: "Overview", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });
});
