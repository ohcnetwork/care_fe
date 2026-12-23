import { expect, test, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";

import { queryParam, withSearch } from "tests/helper/searchParams";
import { testPluginRemoteEntryUrl } from "tests/helper/testPlugin";

test.use({ storageState: "tests/.auth/user.json" });

// The apps pages (`src/pages/Apps/`) read the App Store API
// (`REACT_APP_STORE_API_URL`) and the plug configs of CARE. Both are mocked
// here, so the tests never install anything on the shared backend.

interface MockPlugConfig {
  slug: string;
  meta: Record<string, unknown>;
}

interface MockRequest {
  method: string;
  slug?: string;
  body: unknown;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
};

const organisation = {
  name: "Test Health Foundation",
  description: "Builds apps for tests.",
  verified: true,
};

function storeApp(app: {
  id: string;
  name: string;
  description: string;
  categories: string[];
  frontend: Record<string, unknown>;
  [key: string]: unknown;
}) {
  return {
    publisher: "test",
    license: "MIT",
    tags: [],
    organisation,
    repository: `https://github.com/example/${app.id}`,
    branch: "care-3.1",
    care_version: "3.1",
    commit: "0123456789abcdef",
    approved_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...app,
  };
}

// Loads `tests/fixtures/plugin/registeredGroupRemoteEntry.js`, which
// registers the "Slot chart" question group.
const SLOT_CHART = storeApp({
  id: "care_test_plugin",
  name: "Slot Chart",
  description: "Chart findings by slot in a questionnaire.",
  categories: ["clinical", "questionnaire"],
  tags: [
    { slug: "clinical", name: "Clinical" },
    { slug: "featured", name: "Featured" },
  ],
  updated_at: "2026-12-01T00:00:00Z",
  frontend: {
    url: testPluginRemoteEntryUrl,
    name: "care_test_plugin",
    plug: "care_test_plugin",
  },
});

const SCRIBE = storeApp({
  id: "care_test_scribe",
  name: "Test Scribe",
  description: "Dictate notes straight into forms.",
  categories: ["ai", "productivity"],
  tags: [
    { slug: "ai", name: "AI" },
    { slug: "productivity", name: "Productivity" },
  ],
  // Approved two days ago, so the store shows it as new.
  approved_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
  organisation: { ...organisation, verified: false },
  frontend: {
    url: "http://localhost:4000/test-scribe/remoteEntry.js",
    name: "care_test_scribe",
    config: { SCRIBE_API_URL: "", ENABLE_MASCOT: "true" },
  },
  backend: { healthCheck: "/api/care_test_scribe/healthz" },
});

const WHITEBOARD = storeApp({
  id: "care_test_whiteboard",
  name: "Test Whiteboard",
  description: "Sketch diagrams with the care team.",
  categories: ["productivity"],
  tags: [{ slug: "productivity", name: "Productivity" }],
  frontend: {
    url: "http://localhost:4000/test-whiteboard/remoteEntry.js",
    name: "care_test_whiteboard",
    config: { THEME: "light", GRID: "true" },
  },
});

async function mockAppStore(
  page: Page,
  {
    apps,
    configs = [],
  }: { apps: ReturnType<typeof storeApp>[]; configs?: MockPlugConfig[] },
) {
  const state = {
    configs: [...configs],
    requests: [] as MockRequest[],
    /** The apps whose listing, with its README, was fetched. */
    readmeRequests: [] as string[],
    isServerHealthy: false,
  };

  await page.route(
    (url) => url.pathname.includes("/api/plugins/"),
    (route) => {
      const id = new URL(route.request().url()).pathname
        .split("/api/plugins/")[1]
        .replace(/\/$/, "");
      if (!id) {
        return route.fulfill({
          json: { count: apps.length, items: apps },
          headers: CORS,
        });
      }
      state.readmeRequests.push(id);
      const app = apps.find((entry) => entry.id === id);
      return app
        ? route.fulfill({
            json: { ...app, readme: `# ${app.name}\n\n${app.description}` },
            headers: CORS,
          })
        : route.fulfill({ status: 404, json: {}, headers: CORS });
    },
  );

  await page.route(
    (url) => url.pathname.startsWith("/api/v1/plug_config/"),
    (route) => {
      const request = route.request();
      const method = request.method();
      if (method === "OPTIONS") {
        return route.fulfill({
          status: 204,
          headers: {
            ...CORS,
            "access-control-allow-headers":
              request.headers()["access-control-request-headers"] ?? "*",
          },
        });
      }
      const slug = new URL(request.url()).pathname.split("/")[4] || undefined;
      if (method === "GET") {
        return route.fulfill({
          json: slug
            ? state.configs.find((config) => config.slug === slug)
            : { configs: state.configs },
          headers: CORS,
        });
      }
      const body = request.postDataJSON() as MockPlugConfig | null;
      state.requests.push({ method, slug, body });
      if (method === "POST" && body) {
        state.configs.push(body);
        return route.fulfill({ status: 201, json: body, headers: CORS });
      }
      if (method === "PATCH" && body) {
        state.configs = state.configs.map((config) =>
          config.slug === slug ? { ...config, ...body } : config,
        );
        return route.fulfill({ json: body, headers: CORS });
      }
      state.configs = state.configs.filter((config) => config.slug !== slug);
      return route.fulfill({ status: 204, headers: CORS });
    },
  );

  await page.route("**/api/care_test_scribe/healthz", (route) =>
    route.fulfill({
      status: state.isServerHealthy ? 200 : 503,
      json: {},
      headers: CORS,
    }),
  );

  // Only the slot chart app has a bundle; the others fail to load.
  await page.route("**/remoteEntry.js", (route) => route.abort());
  await page.route(testPluginRemoteEntryUrl, (route) =>
    route.fulfill({
      body: fs.readFileSync(
        path.resolve("tests/fixtures/plugin/registeredGroupRemoteEntry.js"),
        "utf-8",
      ),
      contentType: "application/javascript",
    }),
  );

  return state;
}

test.describe("App store", () => {
  test("searches and filters the store, and keeps both in the URL", async ({
    page,
  }) => {
    await mockAppStore(page, { apps: [SLOT_CHART, SCRIBE, WHITEBOARD] });
    await page.goto("/admin/apps");

    await test.step("Opens on the store, featured apps first, when nothing is installed", async () => {
      await expect(
        page.getByRole("group", { name: "Show" }).getByRole("button", {
          name: "Store",
        }),
      ).toHaveAttribute("aria-pressed", "true");
      const featured = page.getByRole("region", { name: "Featured" });
      await expect(featured.getByRole("article")).toHaveCount(1);
      await expect(
        featured.getByRole("link", { name: "Slot Chart" }),
      ).toBeVisible();
      const catalogue = page.getByRole("region", { name: "All apps" });
      await expect(catalogue.getByRole("article")).toHaveCount(3);
      // A card shows the store's tags, not the publisher's categories.
      const slotChart = catalogue
        .getByRole("article")
        .filter({ hasText: "Slot Chart" });
      await expect(
        slotChart.getByText("Clinical", { exact: true }),
      ).toBeVisible();
      // Apps the store approved in the last 30 days are marked new.
      await expect(
        catalogue
          .getByRole("article")
          .filter({ hasText: "Test Scribe" })
          .getByText("New", { exact: true }),
      ).toBeVisible();
      await expect(slotChart.getByText("New", { exact: true })).toHaveCount(0);
    });

    await test.step("Searches by description", async () => {
      await page
        .getByRole("textbox", {
          name: "Search apps, publishers and tags",
        })
        .fill("dictate");
      await expect(page).toHaveURL(queryParam("q", "dictate"));
      await expect(page.getByRole("heading", { name: "1 app" })).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Test Scribe" }),
      ).toBeVisible();
    });

    await test.step("Clears the search", async () => {
      await page.getByRole("button", { name: "Clear search" }).click();
      await expect(page).not.toHaveURL(/[?&]q=/);
      await expect(
        page.getByRole("heading", { name: "All apps" }),
      ).toBeVisible();
    });

    await test.step("Filters by tag", async () => {
      const tags = page.getByRole("group", { name: "Tags" });
      // Featured is a section of the store, not a tag to filter by.
      await expect(tags.getByRole("button", { name: /^Featured/ })).toHaveCount(
        0,
      );
      await tags.getByRole("button", { name: /^Productivity/ }).click();
      await expect(page).toHaveURL(queryParam("tag", "productivity"));
      await expect(page.getByRole("heading", { name: "2 apps" })).toBeVisible();
      await expect(page.getByRole("region", { name: "Featured" })).toHaveCount(
        0,
      );
    });

    await test.step("Shows one publisher's apps", async () => {
      await page.goto(withSearch("/admin/apps", { publisher: "test" }));
      const banner = page.getByRole("region", {
        name: "Test Health Foundation",
      });
      await expect(banner.getByText("Publisher · 3 apps")).toBeVisible();
      await banner
        .getByRole("button", { name: "Show apps from all publishers" })
        .click();
      await expect(page).not.toHaveURL(/[?&]publisher=/);
      await expect(
        page.getByRole("heading", { name: "All apps" }),
      ).toBeVisible();
    });

    await test.step("Opens a bookmarked search with no results", async () => {
      await page.goto(withSearch("/admin/apps", { q: "zzz" }));
      await expect(page.getByText('No apps match "zzz"')).toBeVisible();
      await page.getByRole("button", { name: "Clear filters" }).click();
      await expect(
        page.getByRole("heading", { name: "All apps" }),
      ).toBeVisible();
    });
  });

  test("focuses the search with /, also while it has text", async ({
    page,
  }) => {
    await mockAppStore(page, { apps: [SLOT_CHART, SCRIBE, WHITEBOARD] });
    await page.goto("/admin/apps");
    const searchInput = page.getByRole("textbox", {
      name: "Search apps, publishers and tags",
    });

    await test.step("Press / to focus the search", async () => {
      await expect(
        page.getByRole("region", { name: "All apps" }).getByRole("article"),
      ).toHaveCount(3);
      await expect(searchInput).not.toBeFocused();
      await page.keyboard.press("/");
      await expect(searchInput).toBeFocused();
      // The shortcut key itself is not typed into the search.
      await expect(searchInput).toHaveValue("");
    });

    await test.step("Type a search without clicking the box", async () => {
      await page.keyboard.type("dictate");
      await expect(page.getByRole("heading", { name: "1 app" })).toBeVisible();
      // Shortcuts ignore a second press within 300ms. The URL catches up
      // 300ms after the typing stops, so the next / counts.
      await expect(page).toHaveURL(queryParam("q", "dictate"));
    });

    await test.step("Press / again after leaving the box", async () => {
      await searchInput.blur();
      await expect(searchInput).not.toBeFocused();
      await page.keyboard.press("/");
      await expect(searchInput).toBeFocused();
      await expect(searchInput).toHaveValue("dictate");
    });
  });

  test("installs an app once its server plugin answers and its settings are filled", async ({
    page,
  }) => {
    const store = await mockAppStore(page, { apps: [SCRIBE] });
    await page.goto("/admin/apps");
    const dialog = page.getByRole("dialog");

    await test.step("Opens the install from the app's menu, on its page", async () => {
      await page
        .getByRole("button", { name: "More actions for Test Scribe" })
        .click();
      await page.getByRole("menuitem", { name: "Install" }).click();
      await expect(page).toHaveURL(/\/admin\/apps\/care_test_scribe\?/);
      await expect(
        dialog.getByRole("heading", { name: "Install Test Scribe" }),
      ).toBeVisible();
    });

    await test.step("Blocks the install until the server check passes", async () => {
      await expect(dialog.getByText("Unverified publisher")).toBeVisible();
      await expect(dialog.getByText("Server plugin not found")).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "Continue" }),
      ).toBeDisabled();

      store.isServerHealthy = true;
      await dialog.getByRole("button", { name: "Try Again" }).click();
      await expect(dialog.getByText("Server plugin is ready")).toBeVisible();
      await dialog.getByRole("button", { name: "Continue" }).click();
    });

    await test.step("Requires blank settings", async () => {
      await expect(
        dialog.getByRole("switch", { name: "Enable mascot" }),
      ).toBeChecked();
      await dialog
        .getByRole("button", { name: "Install", exact: true })
        .click();
      await expect(dialog.getByText("This setting is required.")).toBeVisible();
      await dialog
        .getByRole("textbox", { name: "Scribe API URL" })
        .fill("https://scribe.example.com/api");
      await dialog
        .getByRole("button", { name: "Install", exact: true })
        .click();
    });

    await test.step("Installs with the settings and reports the load", async () => {
      await expect(
        dialog.getByRole("heading", { name: "Test Scribe is installed" }),
      ).toBeVisible();
      // The test bundle URL is aborted, so the app can't start.
      await expect(
        dialog.getByText("It's installed, but CARE couldn't load it."),
      ).toBeVisible();
      expect(store.requests).toEqual([
        {
          method: "POST",
          slug: undefined,
          body: {
            slug: "care_test_scribe",
            meta: {
              url: "http://localhost:4000/test-scribe/remoteEntry.js",
              name: "care_test_scribe",
              config: {
                SCRIBE_API_URL: "https://scribe.example.com/api",
                ENABLE_MASCOT: "true",
              },
            },
          },
        },
      ]);
    });
  });

  test("shows what an installed app adds, and uninstalls it", async ({
    page,
  }) => {
    const store = await mockAppStore(page, {
      apps: [SLOT_CHART],
      configs: [
        {
          slug: "care_test_plugin",
          meta: {
            url: testPluginRemoteEntryUrl,
            name: "care_test_plugin",
            plug: "care_test_plugin",
            config: {},
          },
        },
        {
          slug: "care_test_custom",
          meta: {
            url: "http://localhost:4000/test-custom/remoteEntry.js",
            name: "care_test_custom",
          },
        },
      ],
    });
    await page.goto("/admin/apps");
    const show = page.getByRole("group", { name: "Show" });

    await test.step("Opens on the installed apps, custom ones included", async () => {
      await expect(
        show.getByRole("button", { name: /^Installed/ }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        page.getByRole("region", { name: "2 apps" }).getByRole("article"),
      ).toHaveCount(2);
    });

    const catalogue = page.getByRole("region", { name: "All apps" });

    await test.step("Lists only the store's apps under Store", async () => {
      await show.getByRole("button", { name: "Store" }).click();
      await expect(page).toHaveURL(queryParam("show", "store"));
      await expect(catalogue.getByRole("article")).toHaveCount(1);
    });

    const card = catalogue
      .getByRole("article")
      .filter({ hasText: "Slot Chart" });
    await expect(card.getByText("Installed", { exact: true })).toBeVisible();
    await card.getByRole("link", { name: "Slot Chart" }).click();

    await expect(
      page.getByRole("heading", { level: 1, name: "Slot Chart" }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Tags" }).getByRole("link"),
    ).toHaveText(["Clinical"]);
    const adds = page.getByRole("region", { name: "What it adds" });
    await expect(adds.getByText("Questionnaire groups")).toBeVisible();
    await expect(adds.getByText("Slot chart", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Manage" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Uninstall" })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Uninstall" })
      .click();

    await expect(
      page.getByRole("button", { name: "Install", exact: true }),
    ).toBeVisible();
    expect(store.requests).toEqual([
      { method: "DELETE", slug: "care_test_plugin", body: null },
    ]);
  });

  test("updates an app whose store listing moved to a new bundle", async ({
    page,
  }) => {
    const store = await mockAppStore(page, {
      apps: [WHITEBOARD],
      configs: [
        {
          slug: "care_test_whiteboard",
          meta: {
            url: "http://localhost:4000/old-whiteboard/remoteEntry.js",
            name: "care_test_whiteboard",
            config: { THEME: "dark" },
          },
        },
      ],
    });
    await page.goto("/admin/apps");

    const updates = page
      .getByRole("group", { name: "Show" })
      .getByRole("button", { name: /^Updates/ });
    await expect(updates).toHaveText("Updates1");
    const card = page
      .getByRole("region", { name: "1 app" })
      .getByRole("article")
      .filter({ hasText: "Test Whiteboard" });
    await expect(card.getByText("Update available")).toBeVisible();
    await card
      .getByRole("button", { name: "More actions for Test Whiteboard" })
      .click();
    await page.getByRole("menuitem", { name: "Update" }).click();

    await expect(updates).toHaveCount(0);
    await expect(card.getByText("Update available")).toHaveCount(0);
    expect(store.requests).toEqual([
      {
        method: "PATCH",
        slug: "care_test_whiteboard",
        body: {
          slug: "care_test_whiteboard",
          meta: {
            url: "http://localhost:4000/test-whiteboard/remoteEntry.js",
            name: "care_test_whiteboard",
            // The saved theme stays; the new setting gets its default.
            config: { THEME: "dark", GRID: "true" },
          },
        },
      },
    ]);
  });

  test("updates every app in the Updates view at once", async ({ page }) => {
    const store = await mockAppStore(page, {
      apps: [SCRIBE, WHITEBOARD],
      configs: [
        {
          slug: "care_test_scribe",
          meta: {
            url: "http://localhost:4000/old-scribe/remoteEntry.js",
            name: "care_test_scribe",
            config: {
              SCRIBE_API_URL: "https://scribe.example",
              ENABLE_MASCOT: "false",
            },
          },
        },
        {
          slug: "care_test_whiteboard",
          meta: {
            url: "http://localhost:4000/old-whiteboard/remoteEntry.js",
            name: "care_test_whiteboard",
            config: { THEME: "dark" },
          },
        },
      ],
    });
    await page.goto(withSearch("/admin/apps", { show: "updates" }));
    await expect(page.getByRole("heading", { name: "2 apps" })).toBeVisible();

    await page.getByRole("button", { name: "Update all", exact: true }).click();

    await expect(page.getByText("2 apps updated")).toBeVisible();
    await expect(page.getByText("All apps are up to date")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Update all", exact: true }),
    ).toHaveCount(0);
    // The saves run together, so their order varies.
    const saves = [...store.requests].sort((a, b) =>
      (a.slug ?? "").localeCompare(b.slug ?? ""),
    );
    expect(saves).toEqual([
      {
        method: "PATCH",
        slug: "care_test_scribe",
        body: {
          slug: "care_test_scribe",
          meta: {
            url: "http://localhost:4000/test-scribe/remoteEntry.js",
            name: "care_test_scribe",
            config: {
              SCRIBE_API_URL: "https://scribe.example",
              ENABLE_MASCOT: "false",
            },
          },
        },
      },
      {
        method: "PATCH",
        slug: "care_test_whiteboard",
        body: {
          slug: "care_test_whiteboard",
          meta: {
            url: "http://localhost:4000/test-whiteboard/remoteEntry.js",
            name: "care_test_whiteboard",
            config: { THEME: "dark", GRID: "true" },
          },
        },
      },
    ]);
  });

  test("adds a custom app that isn't in the store", async ({ page }) => {
    const store = await mockAppStore(page, { apps: [] });
    await page.goto("/admin/apps");
    await expect(page.getByText("No apps installed yet")).toBeVisible();

    await page.getByRole("button", { name: "Add custom app" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a custom app" });
    await dialog.getByRole("button", { name: "Add app" }).click();
    await expect(dialog.getByText("Enter an app ID.")).toBeVisible();

    await dialog
      .getByRole("textbox", { name: "App ID" })
      .fill("care_test_plugin");
    await dialog.getByRole("textbox", { name: "Configuration (JSON)" }).fill(
      JSON.stringify({
        url: testPluginRemoteEntryUrl,
        name: "care_test_plugin",
      }),
    );
    await dialog.getByRole("button", { name: "Add app" }).click();

    const card = page.getByRole("article").filter({ hasText: "Custom" });
    await expect(card.getByText("Installed", { exact: true })).toBeVisible();
    expect(store.requests).toEqual([
      {
        method: "POST",
        slug: undefined,
        body: {
          slug: "care_test_plugin",
          meta: { url: testPluginRemoteEntryUrl, name: "care_test_plugin" },
        },
      },
    ]);
  });

  test("says when an app is neither in the store nor installed", async ({
    page,
  }) => {
    await mockAppStore(page, { apps: [] });
    await page.goto("/admin/apps/care_missing_app");
    await expect(page.getByText("App not found")).toBeVisible();
    await page.getByRole("link", { name: "Browse apps" }).click();
    await expect(page).toHaveURL(queryParam("show", "store"));
  });

  test("fetches an app's README only once its card scrolls into view", async ({
    page,
  }) => {
    const apps = Array.from({ length: 12 }, (_, index) =>
      storeApp({
        id: `care_test_app_${index}`,
        name: `Test App ${String(index).padStart(2, "0")}`,
        description: "An app that fills the store.",
        categories: [],
        frontend: {
          url: `http://localhost:4000/test-app-${index}/remoteEntry.js`,
          name: `care_test_app_${index}`,
        },
      }),
    );
    const store = await mockAppStore(page, { apps });
    await page.goto("/admin/apps");
    const cards = page
      .getByRole("region", { name: "All apps" })
      .getByRole("article");
    await expect(cards).toHaveCount(12);

    await expect.poll(() => store.readmeRequests.length).toBeGreaterThan(0);
    expect(store.readmeRequests).not.toContain("care_test_app_11");

    await cards.last().scrollIntoViewIfNeeded();
    await expect.poll(() => store.readmeRequests).toContain("care_test_app_11");
  });
});
