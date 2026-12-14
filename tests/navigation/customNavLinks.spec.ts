import { type Page, expect, test } from "@playwright/test";
import { getFacilityId } from "tests/support/facilityId";

test.use({
  storageState: "tests/.auth/user.json",
  // page.route() can't intercept requests a service worker answers.
  serviceWorkers: "block",
});

const EXTERNAL = { name: "Care Docs", url: "https://docs.care.example.org/" };
const INTERNAL = { name: "App Store", url: "/admin/apps" };
const ADMIN_ONLY = {
  name: "Admin Handbook",
  url: "/admin/workspaces",
  placement: ["admin"],
};

async function serveCustomNavLinks(page: Page, links: object[]) {
  const env = { REACT_CUSTOM_NAV_LINKS: JSON.stringify(links) };
  await page.route("**/runtime-env.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.__CARE_RUNTIME_ENV__ = ${JSON.stringify(env)};`,
    }),
  );
}

function footerLink(page: Page, name: string) {
  return page
    .locator('[data-sidebar="footer"]')
    .getByRole("link", { name: new RegExp(`^${name}`) });
}

test.describe("Custom sidebar links", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([
      { name: "sidebar:state", value: "true", url: baseURL! },
    ]);
  });

  test("an external link opens in a new tab", async ({ page, context }) => {
    await serveCustomNavLinks(page, [EXTERNAL, INTERNAL, ADMIN_ONLY]);
    await context.route(`${EXTERNAL.url}**`, (route) =>
      route.fulfill({ contentType: "text/html", body: "<h1>Care Docs</h1>" }),
    );
    await page.goto(`/facility/${getFacilityId()}/overview`);

    const link = footerLink(page, EXTERNAL.name);
    await expect(link).toHaveAccessibleName(
      `${EXTERNAL.name} (Opens in new tab)`,
    );
    await expect(link).toHaveAttribute("href", EXTERNAL.url);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");

    const [newTab] = await Promise.all([
      context.waitForEvent("page"),
      link.click(),
    ]);
    await expect(newTab).toHaveURL(EXTERNAL.url);
    await expect(page).toHaveURL(/\/facility\/.+\/overview/);
  });

  test("an app path opens in the same tab, and placement limits a link to its sidebars", async ({
    page,
    context,
  }) => {
    await serveCustomNavLinks(page, [EXTERNAL, INTERNAL, ADMIN_ONLY]);
    await page.goto(`/facility/${getFacilityId()}/overview`);

    const link = footerLink(page, INTERNAL.name);
    await expect(link).toHaveAccessibleName(INTERNAL.name);
    await expect(link).not.toHaveAttribute("target");
    await expect(link).not.toHaveAttribute("aria-current");
    await expect(footerLink(page, ADMIN_ONLY.name)).toHaveCount(0);

    await link.click();

    await expect(footerLink(page, ADMIN_ONLY.name)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/apps$/);
    await expect(link).toHaveAttribute("aria-current", "page");
    expect(context.pages()).toHaveLength(1);
  });

  test("openInNewTab overrides the default for a URL", async ({ page }) => {
    await serveCustomNavLinks(page, [
      { ...EXTERNAL, openInNewTab: false },
      { ...INTERNAL, openInNewTab: true },
    ]);
    await page.goto(`/facility/${getFacilityId()}/overview`);

    await expect(footerLink(page, EXTERNAL.name)).not.toHaveAttribute("target");
    await expect(footerLink(page, INTERNAL.name)).toHaveAttribute(
      "target",
      "_blank",
    );
  });

  test("a link with an unsafe URL stops the app at startup", async ({
    page,
  }) => {
    await serveCustomNavLinks(page, [
      { name: "Unsafe", url: "javascript:alert(1)" },
    ]);
    const stopped = page.waitForEvent("pageerror", (error) =>
      error.message.includes("Invalid settings"),
    );

    await page.goto("/");

    await stopped;
    await expect(page.getByRole("alert")).toContainText(
      "REACT_CUSTOM_NAV_LINKS",
    );
  });
});
