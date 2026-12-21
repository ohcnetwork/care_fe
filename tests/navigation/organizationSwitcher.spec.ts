import { expect, test, type Page } from "@playwright/test";

import {
  createArea,
  deleteOrganizationIfPresent,
} from "tests/helper/governmentOrganization";
import {
  createRoleUser,
  newSignedInPage,
  setOrganizationRole,
} from "tests/helper/roleUser";

/**
 * The organization sidebar and the "My Organizations" switcher for a member
 * of two government organizations. The organizations are new areas below
 * this worker's test district.
 */

const sidebar = (page: Page) => page.locator('[data-sidebar="sidebar"]');

const orgHeading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 1 });

test.describe("Organization sidebar and switcher", () => {
  test("a member of two government organizations sees both, the current one marked, and switches to the other", async ({
    browser,
    baseURL,
  }) => {
    const first = await createArea();
    const second = await createArea();
    try {
      const member = await createRoleUser({
        role: "Staff",
        governmentOrganizationId: first.id,
      });
      await setOrganizationRole({
        userId: member.id,
        role: "Staff",
        organizationId: second.id,
      });
      const { context, page } = await newSignedInPage(browser, member, {
        viewport: { width: 1280, height: 900 },
      });
      await context.addCookies([
        { name: "sidebar:state", value: "true", url: baseURL! },
      ]);
      try {
        await test.step("Open the first organization from the Governance tab", async () => {
          await page.goto("/");
          await page.getByRole("tab", { name: "Governance" }).click();
          const cards = page.getByRole("tabpanel").getByRole("link");
          await expect(cards).toHaveCount(2);
          await cards.filter({ hasText: first.name }).click();
          await expect(page).toHaveURL(
            new RegExp(`/organization/${first.id}$`),
          );
          await expect(orgHeading(page, first.name)).toBeVisible();
        });

        await test.step("The sidebar lists both under Organizations, the current one highlighted", async () => {
          const navigation = sidebar(page);
          await expect(
            navigation
              .locator('[data-sidebar="group-label"]')
              .filter({ hasText: /^Organizations$/ }),
          ).toBeVisible();
          const firstLink = navigation.getByRole("link", {
            name: first.name,
            exact: true,
          });
          const secondLink = navigation.getByRole("link", {
            name: second.name,
            exact: true,
          });
          await expect(firstLink).toHaveAttribute("aria-current", "page");
          await expect(secondLink).toBeVisible();
          await expect(secondLink).not.toHaveAttribute("aria-current");
        });

        await test.step("My Organizations lists View Dashboard and both, with a tick on the current one", async () => {
          await page.getByRole("button", { name: "My Organizations" }).click();
          const menu = page.getByRole("menu");
          await expect(
            menu.getByRole("menuitem", { name: "View Dashboard" }),
          ).toBeVisible();
          const current = menu.getByRole("menuitem", {
            name: first.name,
            exact: true,
          });
          const other = menu.getByRole("menuitem", {
            name: second.name,
            exact: true,
          });
          await expect(current).toHaveAttribute("aria-current", /.+/);
          await expect(current.locator("svg")).toBeVisible();
          await expect(other).toBeVisible();
          await expect(other).not.toHaveAttribute("aria-current");
          await expect(other.locator("svg")).toHaveCount(0);

          await other.click();
        });

        await test.step("The other organization opens", async () => {
          await expect(page).toHaveURL(
            new RegExp(`/organization/${second.id}$`),
          );
          await expect(orgHeading(page, second.name)).toBeVisible();
          await expect(
            sidebar(page).getByRole("link", { name: second.name, exact: true }),
          ).toHaveAttribute("aria-current", "page");
        });
      } finally {
        await context.close();
      }
    } finally {
      await deleteOrganizationIfPresent(first.id);
      await deleteOrganizationIfPresent(second.id);
    }
  });
});
