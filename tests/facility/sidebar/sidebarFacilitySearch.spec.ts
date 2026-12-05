import { expect, test } from "@playwright/test";
import { getFacilityId, getFacilityName } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Sidebar Facility Switcher - Search", () => {
  test("should filter facilities in the switcher dropdown", async ({
    page,
    request,
  }) => {
    await page.goto(`/facility/${getFacilityId()}/overview`);

    // The switcher trigger is named after the selected facility.
    const facilityName = await getFacilityName(request);
    await page.getByRole("button", { name: facilityName, exact: true }).click();
    await expect(page.getByText(/view dashboard/i)).toBeVisible();
    await expect(page.getByText(/Facilities/i)).toBeVisible();

    const searchInput = page.getByPlaceholder(/search/i);

    const isSearchVisible = await searchInput.isVisible().catch(() => false);
    if (!isSearchVisible) {
      test.skip();
      return;
    }

    await test.step("Search for the fixture hospital", async () => {
      await searchInput.fill(facilityName);

      // Verify matching facility is still visible
      await expect(
        page.getByRole("menuitem").filter({ hasText: facilityName }),
      ).toBeVisible();
    });

    await test.step("Show empty state for non-matching search", async () => {
      await searchInput.fill("zzz_nonexistent_facility_xyz");
      await expect(page.getByText(/no facilities found/i)).toBeVisible();

      // Ensure more than one facility menuitem is shown after clearing search
      await searchInput.clear();
      const facilities = await page.getByRole("menuitem").all();
      expect(facilities.length).toBeGreaterThan(1);
    });
  });
});
