import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { guardRoute } from "tests/helper/route";

test.use({ storageState: "tests/.auth/user.json" });

const DASHBOARD_TABS = ["Facilities", "Responsibilities", "Governance"];

interface DashboardOrganization {
  id: string;
  name: string;
  org_type: string;
}

// Stop route handlers before the page closes. "wait" would hang on a route a
// handler leaves unanswered on purpose, so errors after the test are ignored.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.describe("Dashboard - Search shortcut", () => {
  test.beforeEach(async ({ page }) => {
    // The seed gives the admin a single governance organization, and a tab
    // shows its search box only with two or more items. Add one more in this
    // browser only; nothing is written to the backend.
    await page.route(
      "**/api/v1/users/getcurrentuser/",
      guardRoute(async (route) => {
        const response = await route.fetch();
        const user = await response.json();
        const organizations = user.organizations as DashboardOrganization[];
        const governance = organizations.find((org) => org.org_type === "govt");
        await route.fulfill({
          response,
          json: {
            ...user,
            organizations: [
              ...organizations,
              {
                ...governance,
                id: faker.string.uuid(),
                name: `${governance?.name} ${faker.string.alphanumeric(6)}`,
              },
            ],
          },
        });
      }),
    );
    await page.goto("/");
  });

  for (const tabName of DASHBOARD_TABS) {
    test(`pressing / focuses the ${tabName} search`, async ({ page }) => {
      const panel = page.getByRole("tabpanel");
      const searchInput = panel.getByRole("textbox", { name: "Search" });

      await test.step(`Open the ${tabName} tab`, async () => {
        await page.getByRole("tab", { name: tabName }).click();
        await expect(page.getByRole("tab", { name: tabName })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(searchInput).toBeVisible();
        await expect(searchInput).not.toBeFocused();
      });

      await test.step("Press / to focus the search", async () => {
        await page.keyboard.press("/");
        await expect(searchInput).toBeFocused();
        // The shortcut key itself is not typed into the search.
        await expect(searchInput).toHaveValue("");
      });

      await test.step("Type a search without clicking the box", async () => {
        await page.keyboard.type("zzz_nonexistent_xyz");
        await expect(searchInput).toHaveValue("zzz_nonexistent_xyz");
        await expect(panel.getByText(/no results found/i)).toBeVisible();
      });
    });
  }

  test("pressing / returns to a search that has text", async ({ page }) => {
    const panel = page.getByRole("tabpanel");
    const searchInput = panel.getByRole("textbox", { name: "Search" });

    await test.step("Search, then leave the box", async () => {
      await searchInput.fill("zzz_nonexistent_xyz");
      await expect(panel.getByText(/no results found/i)).toBeVisible();
      await searchInput.blur();
      await expect(searchInput).not.toBeFocused();
    });

    await test.step("Press / to return to the search", async () => {
      await page.keyboard.press("/");
      await expect(searchInput).toBeFocused();
      await expect(searchInput).toHaveValue("zzz_nonexistent_xyz");
    });
  });

  test("typing / in the search keeps it as text", async ({ page }) => {
    const searchInput = page
      .getByRole("tabpanel")
      .getByRole("textbox", { name: "Search" });

    await test.step("Focus the search with /", async () => {
      await expect(searchInput).toBeVisible();
      await page.keyboard.press("/");
      await expect(searchInput).toBeFocused();
    });

    await test.step("Type a value that contains /", async () => {
      await page.keyboard.type("a/b");
      await expect(searchInput).toHaveValue("a/b");
      await expect(searchInput).toBeFocused();
    });
  });

  test("the shortcuts dialog lists Search, and picking it focuses the search", async ({
    page,
  }) => {
    const searchInput = page
      .getByRole("tabpanel")
      .getByRole("textbox", { name: "Search" });
    const dialog = page.getByRole("dialog");
    const searchOption = dialog.getByRole("option", { name: /^Search/ });

    await test.step("Open the shortcuts dialog", async () => {
      await expect(searchInput).toBeVisible();
      await page.keyboard.press("Control+k");
      await expect(searchOption).toBeVisible();
      await expect(searchOption).toContainText("/");
    });

    await test.step("Pick Search", async () => {
      await searchOption.click();
      await expect(dialog).toBeHidden();
      await expect(searchInput).toBeFocused();
    });
  });
});
