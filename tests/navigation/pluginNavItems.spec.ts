import { expect, test, type Locator, type Page } from "@playwright/test";

import { adminDisplayName } from "tests/helper/appointments";
import { mockNavItemsPlugin } from "tests/helper/testPlugin";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A CARE app that adds facility pages: its sidebar items, its Billing item,
 * its item in the sidebar user menu, and a built-in item it hides. The app
 * is a fake one (`tests/fixtures/plugin/navItemsRemoteEntry.js`), served in
 * place of the instance's app list.
 */

test.use({ storageState: "tests/.auth/user.json" });

const sidebar = (page: Page) => page.locator('[data-sidebar="sidebar"]');

/** The names of the visible links of a sidebar part, top to bottom. */
function linkNames(scope: Locator) {
  return scope
    .locator("a[aria-label]:visible")
    .evaluateAll((links) =>
      links.map((link) => link.getAttribute("aria-label")),
    );
}

test.describe("Sidebar items of a CARE app", () => {
  test("the app's items show after Settings, under Billing and under Profile, open its pages, and the item it hides is gone", async ({
    page,
    context,
    baseURL,
    request,
  }) => {
    const facilityId = getFacilityId();
    const adminName = await adminDisplayName(request);
    await context.addCookies([
      { name: "sidebar:state", value: "true", url: baseURL! },
    ]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await mockNavItemsPlugin(page);
    await page.goto(`/facility/${facilityId}/overview`);
    const navigation = sidebar(page);
    const appItem = navigation.getByRole("link", {
      name: "Test App Reports",
      exact: true,
    });

    await test.step("The app's item follows Settings, and Resource is gone", async () => {
      await expect(appItem).toBeVisible();
      const names = await linkNames(navigation);
      expect(names.indexOf("Test App Reports")).toBeGreaterThan(
        names.indexOf("Settings"),
      );
      expect(names.indexOf("Settings")).toBeGreaterThan(-1);
      await expect(
        navigation.getByRole("link", { name: "Resource", exact: true }),
      ).toHaveCount(0);
      await expect(
        navigation.getByRole("link", { name: "Users", exact: true }),
      ).toBeVisible();
    });

    await test.step("The app's item opens its page", async () => {
      await appItem.click();
      await expect(page).toHaveURL(
        new RegExp(`/facility/${facilityId}/test-app/reports$`),
      );
      await expect(
        page.getByRole("heading", {
          name: `Test app reports of ${facilityId}`,
        }),
      ).toBeVisible();
      await expect(appItem).toHaveAttribute("aria-current", "page");
    });

    await test.step("Billing lists the app's item after its own", async () => {
      await navigation
        .getByRole("button", { name: "Billing", exact: true })
        .click();
      const claims = navigation.getByRole("link", {
        name: "Test App Claims",
        exact: true,
      });
      await expect(claims).toBeVisible();
      const names = await linkNames(navigation);
      for (const builtIn of ["Accounts", "Invoices", "Payments"]) {
        expect(names.indexOf(builtIn)).toBeGreaterThan(-1);
        expect(names.indexOf("Test App Claims")).toBeGreaterThan(
          names.indexOf(builtIn),
        );
      }
      await claims.click();
      await expect(page).toHaveURL(
        new RegExp(`/facility/${facilityId}/billing/test-app-claims$`),
      );
      await expect(
        page.getByRole("heading", { name: `Test app claims of ${facilityId}` }),
      ).toBeVisible();
    });

    await test.step("The user menu lists the app's item under Profile", async () => {
      await navigation
        .getByRole("button", { name: adminName, exact: true })
        .click();
      const menu = page.getByRole("menu");
      await expect(
        menu.getByRole("menuitem", { name: "Test App Preferences" }),
      ).toBeVisible();
      const items = await menu.getByRole("menuitem").allInnerTexts();
      const profile = items.findIndex((item) => item.trim() === "Profile");
      expect(profile).toBeGreaterThan(-1);
      expect(items[profile + 1]?.trim()).toBe("Test App Preferences");
      await menu
        .getByRole("menuitem", { name: "Test App Preferences", exact: true })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/facility/${facilityId}/users/admin/test-app-preferences$`),
      );
      await expect(
        page.getByRole("heading", { name: "Test app preferences of admin" }),
      ).toBeVisible();
    });
  });
});
