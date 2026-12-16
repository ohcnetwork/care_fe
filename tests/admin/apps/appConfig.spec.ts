import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { expectAndDismissToast } from "tests/helper/ui";

import type { AppStorePlugin } from "../../../src/types/appStore/appStore";
import type { PlugConfig } from "../../../src/types/plugConfig";

// Admin > Apps installs app (plug) configurations from the app store. Both
// the app store and the plug config API are answered here: a real plug
// config would make every page of every parallel spec load the app.
test.use({ storageState: "tests/.auth/user.json" });

interface PlugConfigWrite {
  method: string;
  slug?: string;
  body: unknown;
}

async function mockAppsApis(page: Page, app: AppStorePlugin) {
  const configs: PlugConfig[] = [];
  const writes: PlugConfigWrite[] = [];
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/plug_config/"),
    async (route) => {
      const request = route.request();
      const method = request.method();
      const slug = new URL(request.url()).pathname
        .replace("/api/v1/plug_config/", "")
        .replace(/\/$/, "");
      const index = configs.findIndex((config) => config.slug === slug);
      if (method !== "GET") {
        writes.push({
          method,
          slug: slug || undefined,
          body: request.postData() ? request.postDataJSON() : null,
        });
      }
      if (!slug && method === "GET") {
        return route.fulfill({ json: { configs } });
      }
      if (!slug && method === "POST") {
        const created = request.postDataJSON() as PlugConfig;
        configs.push(created);
        return route.fulfill({ status: 201, json: created });
      }
      if (index === -1) {
        return route.fulfill({ status: 404, json: { detail: "Not found." } });
      }
      if (method === "GET") return route.fulfill({ json: configs[index] });
      if (method === "PATCH") {
        configs[index] = {
          ...configs[index],
          ...(request.postDataJSON() as PlugConfig),
        };
        return route.fulfill({ json: configs[index] });
      }
      if (method === "DELETE") {
        configs.splice(index, 1);
        return route.fulfill({ status: 204 });
      }
      return route.abort();
    },
  );
  // The app store (REACT_APP_STORE_API_URL) lists apps and serves each one.
  await page.route(
    (url) => url.pathname.startsWith("/api/plugins/"),
    (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/plugins/") {
        return route.fulfill({ json: { count: 1, items: [app] } });
      }
      if (pathname === `/api/plugins/${app.id}/`) {
        return route.fulfill({
          json: { ...app, readme: "## Setup\n\nAsk for an API key." },
        });
      }
      return route.fulfill({ status: 404, json: {} });
    },
  );
  // The installed app's bundle: unavailable, so the app loads nothing.
  await page.route(app.frontend.url, (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  return { configs, writes };
}

test.describe("Admin apps", () => {
  test("a superuser installs an app from the store, edits its configuration and removes it", async ({
    page,
  }) => {
    test.fixme(
      true,
      "Written for the App Store before its redesign (#17589): rework for the new pages",
    );
    const suffix = faker.string.alphanumeric(6).toLowerCase();
    const app: AppStorePlugin = {
      id: `care_e2e_${suffix}`,
      name: `E2E Vitals Board ${suffix}`,
      description: "Shows ward vitals on a board.",
      publisher: "e2e-publisher",
      license: "MIT",
      categories: ["clinical"],
      frontend: {
        url: `http://localhost:4000/e2e-apps/${suffix}/remoteEntry.js`,
        name: `care_e2e_${suffix}`,
        plug: `care_e2e_${suffix}`,
        config: { API_KEY: "" },
      },
      organisation: { name: "E2E Health Org" },
      tags: [{ slug: "clinical", name: "Clinical" }],
      repository: "https://example.test/care-e2e-vitals",
    };
    const api = await mockAppsApis(page, app);
    const installedTab = page.getByRole("tab", { name: "Installed apps" });
    const availableTab = page.getByRole("tab", { name: "Available apps" });
    const appCard = (tab: "Installed apps" | "Available apps") =>
      page
        .getByRole("tabpanel", { name: tab, exact: true })
        .locator('[data-slot="card"]')
        .filter({ hasText: app.name });
    const apiKey = page.getByRole("textbox", { name: "API_KEY", exact: true });

    await test.step("No app is installed yet; the store lists the app", async () => {
      await page.goto("/admin/apps");
      await expect(
        page.getByRole("heading", { name: "CARE App Store" }),
      ).toBeVisible();
      await expect(installedTab).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText("No apps are installed yet.")).toBeVisible();
      await availableTab.click();
      await expect(appCard("Available apps")).toContainText(app.description);
      await expect(appCard("Available apps")).toContainText("E2E Health Org");
      await expect(appCard("Available apps")).toContainText("clinical");
      await expect(
        appCard("Available apps").getByRole("link", {
          name: "Configure",
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Install asks for the missing configuration first", async () => {
      await appCard("Available apps")
        .getByRole("button", { name: "Install", exact: true })
        .click();
      await expectAndDismissToast(
        page,
        "This app needs a few details before it can be installed. Redirecting to setup.",
      );
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === "/admin/apps/new" &&
          url.searchParams.get("appId") === app.id,
      );
      await expect(
        page.getByRole("heading", { name: "Create New Config" }),
      ).toBeVisible();
      await expect(page.getByText(app.name, { exact: true })).toBeVisible();
      await expect(page.getByText("Publisher: E2E Health Org")).toBeVisible();
      await expect(page.getByText("License: MIT")).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Setup", exact: true }),
      ).toBeVisible();
      const slug = page.getByRole("textbox", { name: "Slug", exact: true });
      await expect(slug).toHaveValue(app.id);
      await expect(slug).toBeDisabled();
      await expect(apiKey).toHaveValue("");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expectAndDismissToast(
        page,
        "This app needs a few details before it can be installed. Redirecting to setup.",
      );
      expect(api.writes).toHaveLength(0);
    });

    await test.step("With its configuration filled in, the app installs", async () => {
      await apiKey.fill("key-one");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expectAndDismissToast(page, "App installed successfully");
      await expect(page).toHaveURL((url) => url.pathname === "/admin/apps");
      expect(api.writes).toEqual([
        {
          method: "POST",
          body: {
            slug: app.id,
            meta: {
              url: app.frontend.url,
              name: app.frontend.name,
              plug: app.frontend.plug,
              config: { API_KEY: "key-one" },
            },
          },
        },
      ]);
      await expect(installedTab).toHaveAttribute("aria-selected", "true");
      await expect(appCard("Installed apps")).toContainText("Installed");
      await expect(
        appCard("Installed apps").getByRole("link", {
          name: "Edit Config",
          exact: true,
        }),
      ).toBeVisible();
      await availableTab.click();
      await expect(appCard("Available apps")).toContainText("Installed");
      await expect(
        appCard("Available apps").getByRole("button", {
          name: "Install",
          exact: true,
        }),
      ).toHaveCount(0);
    });

    await test.step("Edit Config shows the saved configuration and updates it", async () => {
      await appCard("Available apps")
        .getByRole("link", { name: "Edit Config", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "Edit Config" }),
      ).toBeVisible();
      await expect(apiKey).toHaveValue("key-one");
      await apiKey.fill("key-two");
      await page.getByRole("button", { name: "Update", exact: true }).click();
      await expectAndDismissToast(page, "Configuration updated successfully");
      await expect(page).toHaveURL((url) => url.pathname === "/admin/apps");
      expect(api.writes.at(-1)).toMatchObject({
        method: "PATCH",
        slug: app.id,
        body: { slug: app.id, meta: { config: { API_KEY: "key-two" } } },
      });
      expect(api.configs[0].meta.config).toEqual({ API_KEY: "key-two" });
    });

    await test.step("Delete Config asks first, then removes the app", async () => {
      await appCard("Installed apps")
        .getByRole("link", { name: "Edit Config", exact: true })
        .click();
      await expect(apiKey).toHaveValue("key-two");
      await page.getByRole("button", { name: "Delete Config" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText("Are you sure?");
      await expect(dialog).toContainText(
        `This will permanently delete the config ${app.id}. This action cannot be undone.`,
      );
      await dialog.getByRole("button", { name: /^Delete\b/ }).click();
      await expectAndDismissToast(page, "Configuration deleted successfully");
      await expect(page).toHaveURL((url) => url.pathname === "/admin/apps");
      expect(api.writes.at(-1)).toMatchObject({
        method: "DELETE",
        slug: app.id,
      });
      await expect(page.getByText("No apps are installed yet.")).toBeVisible();
      await availableTab.click();
      await expect(
        appCard("Available apps").getByRole("button", {
          name: "Install",
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Manual setup refuses invalid meta JSON", async () => {
      await page.getByRole("link", { name: "Manual setup" }).click();
      await expect(
        page.getByRole("heading", { name: "Create New Config" }),
      ).toBeVisible();
      await page
        .getByRole("textbox", { name: "Slug", exact: true })
        .fill(`care_manual_${suffix}`);
      await page
        .getByRole("textbox", { name: "Meta (JSON)", exact: true })
        .fill("{ not json");
      const writesBefore = api.writes.length;
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expectAndDismissToast(page, "Invalid meta JSON");
      expect(api.writes).toHaveLength(writesBefore);
    });
  });
});
