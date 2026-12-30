import { nameInput } from "tests/helper/patientForm";
import {
  mockSlotsPlugin,
  mockTestPlugin,
  testPluginRemoteEntryUrl,
} from "tests/helper/testPlugin";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test } from "tests/test";

// care_fe owns the plugin slots; the apps that fill them (ABDM, AI Vision,
// Filly) live in their own repositories. A fake app
// (`tests/fixtures/plugin/slotsRemoteEntry.js`) fills the slots here.
test.use({ storageState: "tests/.auth/user.json" });

test.describe("Plugin slots", () => {
  test("plugin content renders in the registration form, the facility Configurations menu and the user profile", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    await mockSlotsPlugin(page);

    await test.step("The registration form hosts the plugin, which can fill its fields", async () => {
      await page.goto(`/facility/${facilityId}/patient/create`);
      await expect(
        page.getByRole("heading", { name: "Register New Patient" }),
      ).toBeVisible();
      const slot = page.getByRole("region", {
        name: "Test plugin registration",
        exact: true,
      });
      await expect(slot).toHaveText(
        new RegExp(`Test plugin registration for facility ${facilityId}`),
      );
      await expect(nameInput(page)).toHaveValue("");
      await slot
        .getByRole("button", { name: "Fill name from test plugin" })
        .click();
      await expect(nameInput(page)).toHaveValue("Plugin Filled Name");
    });

    await test.step("The facility Configurations menu lists the plugin action", async () => {
      await page.goto(`/facility/${facilityId}/settings/general`);
      await page
        .getByRole("button", { name: "Configurations", exact: true })
        .click();
      const menu = page.getByRole("menu");
      await expect(
        menu.getByRole("menuitem", { name: "Edit Facility Details" }),
      ).toBeVisible();
      await expect(
        menu.getByRole("note").filter({ hasText: /^Test plugin action for / }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("A user profile hosts the plugin section with the viewed user", async () => {
      await page.goto("/users/admin");
      await expect(
        page.getByRole("region", {
          name: "Test plugin profile section",
          exact: true,
        }),
      ).toHaveText("Test plugin profile of admin (own profile)");
      await page.goto("/users/care-nurse");
      await expect(
        page.getByRole("region", {
          name: "Test plugin profile section",
          exact: true,
        }),
      ).toHaveText("Test plugin profile of care-nurse (another user)");
    });
  });

  test("a plugin link in the facility Settings menu opens the plugin page", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    await mockTestPlugin(page);

    await page.goto(`/facility/${facilityId}/settings/general`);
    const link = page
      .locator('[data-sidebar="sidebar"]')
      .getByRole("link", { name: "Test plugin settings", exact: true });
    await link.click();

    await expect(
      page.locator('[data-cy="test-plugin-settings-page"]'),
    ).toHaveText(`Test plugin settings ${facilityId}`);
    await expect(link).toHaveAttribute("aria-current", "page");
  });

  test("a failing plugin leaves the page working", async ({ page }) => {
    const facilityId = getFacilityId();
    const brokenRemoteUrl =
      "http://localhost:4000/broken-plugin/remoteEntry.js";
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    await mockSlotsPlugin(page);
    // A second app whose bundle cannot be loaded. Registered last, so this
    // plug config list answers first.
    await page.route("**/api/v1/plug_config/", (route) =>
      route.fulfill({
        json: {
          configs: [
            {
              slug: "care_test_plugin",
              meta: { url: testPluginRemoteEntryUrl },
            },
            { slug: "care_broken_plugin", meta: { url: brokenRemoteUrl } },
          ],
        },
      }),
    );
    await page.route(brokenRemoteUrl, (route) =>
      route.fulfill({ status: 500, body: "Internal Server Error" }),
    );

    await test.step("A plugin component that throws does not break patient search", async () => {
      await page.goto(`/facility/${facilityId}/patients`);
      const search = page.getByRole("combobox", {
        name: "Search patients",
        exact: true,
      });
      await expect(search).toBeVisible();
      // The plugin has loaded and failed before the page is left
      await expect
        .poll(() =>
          consoleErrors.some((text) =>
            text.includes(
              '[Plugin Error] Plugin "care_test_plugin" encountered an error',
            ),
          ),
        )
        .toBe(true);
      await search.press("Shift+Enter");
      await expect(
        page.getByRole("heading", { name: "Register New Patient" }),
      ).toBeVisible();
    });

    await test.step("The other slots of the plugin still work beside the broken app", async () => {
      const slot = page.getByRole("region", {
        name: "Test plugin registration",
        exact: true,
      });
      await slot
        .getByRole("button", { name: "Fill name from test plugin" })
        .click();
      await expect(nameInput(page)).toHaveValue("Plugin Filled Name");
      await expect
        .poll(() =>
          consoleErrors.some((text) =>
            text.includes(
              "There was an error enabling the app care_broken_plugin",
            ),
          ),
        )
        .toBe(true);
    });
  });
});
