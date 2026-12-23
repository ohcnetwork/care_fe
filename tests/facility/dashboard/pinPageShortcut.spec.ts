import { faker } from "@faker-js/faker";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

async function unpinCurrentPage(page: Page) {
  await expect(
    page.getByRole("button", { name: "Unpin page", exact: true }),
  ).toBeAttached();
  await page.keyboard.press("Shift+B");

  const dialog = page.getByRole("dialog", {
    name: "Unpin/Remove from Overview",
  });
  await expect(dialog).toBeVisible();

  await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes("/api/v1/users/set_preferences/") && res.ok(),
    ),
    dialog.getByRole("button", { name: "Unbookmark Page" }).click(),
  ]);
  await expect(dialog).toBeHidden();
}

test.describe("Pin Page Shortcut (Shift+B)", () => {
  let facilityId: string;
  let pageUrl: string;
  let context: BrowserContext | undefined;
  let page: Page;

  // Pinned links are a user's own: pin as a new user, as another copy of
  // this test (or any other admin page) would otherwise share the admin's
  // links and the page's Pin/Unpin state.
  test.beforeEach(async ({ browser }) => {
    facilityId = getFacilityId();
    pageUrl = `/facility/${facilityId}/users`;
    const user = await createRoleUser({ role: "Facility Admin" });
    ({ context, page } = await newSignedInPage(browser, user));
    await page.goto(pageUrl);
    await expect(
      page.getByRole("button", { name: "Pin page", exact: true }),
    ).toBeAttached();
  });

  test.afterEach(async () => {
    await context?.close();
    context = undefined;
  });

  test("should pin and unpin a page to the facility overview", async () => {
    const title = `Pinned ${faker.string.alphanumeric(8)}`;

    await test.step("Pin the current page using Shift+B", async () => {
      await page.keyboard.press("Shift+B");

      const dialog = page.getByRole("dialog", { name: "Pin/Add to Overview" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("textbox", { name: "URL" })).toHaveValue(
        pageUrl,
      );

      await dialog.getByRole("textbox", { name: "Title" }).fill(title);

      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes("/api/v1/users/set_preferences/") && res.ok(),
        ),
        dialog.getByRole("button", { name: "Bookmark Page" }).click(),
      ]);
      await expect(dialog).toBeHidden();
    });

    await test.step("Verify pinned link appears on overview", async () => {
      await page.goto(`/facility/${facilityId}/overview`);

      await expect(
        page.getByRole("heading", { name: "Pinned Links" }),
      ).toBeVisible();
      const pinnedLink = page.getByRole("link", { name: title });
      await expect(pinnedLink).toBeVisible();
      await expect(pinnedLink).toHaveAttribute("href", pageUrl);

      await pinnedLink.click();
      await expect(page).toHaveURL(pageUrl);
    });

    await test.step("Unpin the page using Shift+B", async () => {
      await unpinCurrentPage(page);
    });

    await test.step("Verify pinned link is removed from overview", async () => {
      await page.goto(`/facility/${facilityId}/overview`);

      await expect(
        page.getByRole("heading", { name: "Quick links", exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: title })).toHaveCount(0);
    });
  });
});
