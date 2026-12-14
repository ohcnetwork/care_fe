import { expect, test } from "@playwright/test";

test.describe("Public facility directory when signed in", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("a signed-in user is sent home", async ({ page }) => {
    await page.goto("/facilities");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("tab", { name: "Facilities" })).toBeVisible();
    await expect(page.getByText("Select Location First")).toHaveCount(0);
  });
});
