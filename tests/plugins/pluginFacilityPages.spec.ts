import { expect, test, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/roleUser";
import { mockNavItemsPlugin } from "tests/helper/testPlugin";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A CARE app that adds facility pages, seen by the facility's Staff: its
 * sidebar and user-menu items open its pages, and the built-in item it hides
 * ("Resource") is gone from the sidebar while its page still opens by URL.
 * The app is the fake one of `tests/fixtures/plugin/navItemsRemoteEntry.js`.
 */

test.use({
  storageState: "tests/.auth/staff.json",
  viewport: { width: 1280, height: 900 },
});

const sidebar = (page: Page) => page.locator('[data-sidebar="sidebar"]');

test.describe("A CARE app's facility pages, as Staff", () => {
  test("the app's items open its pages without errors, and the hidden Resource item still opens by URL", async ({
    page,
    context,
    baseURL,
  }) => {
    const facilityId = getFacilityId();
    const staff = await apiRequest<{ first_name: string; last_name: string }>(
      "/api/v1/users/care-staff/",
    );
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await context.addCookies([
      { name: "sidebar:state", value: "true", url: baseURL! },
    ]);

    await test.step("Without the app, Staff have the Resource item", async () => {
      const plain = await context.newPage();
      await plain.goto(`/facility/${facilityId}/overview`);
      await expect(
        sidebar(plain).getByRole("link", { name: "Resource", exact: true }),
      ).toBeVisible();
      await plain.close();
    });

    await mockNavItemsPlugin(page);
    await page.goto(`/facility/${facilityId}/overview`);
    const navigation = sidebar(page);
    const appItem = navigation.getByRole("link", {
      name: "Test App Reports",
      exact: true,
    });

    await test.step("The sidebar shows the app's item and not Resource", async () => {
      await expect(appItem).toBeVisible();
      await expect(
        navigation.getByRole("link", { name: "Settings", exact: true }),
      ).toBeVisible();
      await expect(
        navigation.getByRole("link", { name: "Resource", exact: true }),
      ).toHaveCount(0);
    });

    await test.step("The app's item opens its page", async () => {
      await appItem.click();
      await expect(page).toHaveURL(`/facility/${facilityId}/test-app/reports`);
      await expect(
        page.getByRole("heading", {
          name: `Test app reports of ${facilityId}`,
        }),
      ).toBeVisible();
    });

    await test.step("The user menu's app item opens its page", async () => {
      await navigation
        .getByRole("button", {
          name: `${staff.first_name} ${staff.last_name}`,
          exact: true,
        })
        .click();
      await page
        .getByRole("menu")
        .getByRole("menuitem", { name: "Test App Preferences", exact: true })
        .click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/users/care-staff/test-app-preferences`,
      );
      await expect(
        page.getByRole("heading", {
          name: "Test app preferences of care-staff",
        }),
      ).toBeVisible();
    });

    await test.step("The hidden Resource page still opens by its URL", async () => {
      await page.goto(`/facility/${facilityId}/resource`);
      await expect(
        page.getByRole("heading", { name: "Resource", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: "Outgoing", exact: true }),
      ).toBeVisible();
      await expect(
        sidebar(page).getByRole("link", { name: "Resource", exact: true }),
      ).toHaveCount(0);
      await expect(
        sidebar(page).getByRole("link", {
          name: "Test App Reports",
          exact: true,
        }),
      ).toBeVisible();
    });

    expect(pageErrors).toEqual([]);
  });
});
