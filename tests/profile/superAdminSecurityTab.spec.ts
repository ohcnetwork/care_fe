import { expect, test } from "@playwright/test";

import { apiRequest } from "tests/helper/roleUser";

/**
 * A super admin's own Security tab: every section shows, and the Delete
 * Account confirmation stays locked until its phrase is typed. The account
 * is never deleted.
 */

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Super admin's own Security tab", () => {
  test("shows Update Password, Two Factor Authentication and Delete Account, and Delete My Account unlocks only with the phrase", async ({
    page,
  }) => {
    const me = await apiRequest<{ username: string; is_superuser: boolean }>(
      "/api/v1/users/getcurrentuser/",
    );
    expect(me.is_superuser).toBe(true);
    const section = (name: string) =>
      page.getByRole("region", { name, exact: true });

    await page.goto(`/users/${me.username}/security`);

    await test.step("All three sections show", async () => {
      await expect(section("Update Password")).toBeVisible();
      await expect(
        section("Update Password").getByRole("button", {
          name: "Update Password",
        }),
      ).toBeVisible();
      await expect(section("Two Factor Authentication")).toBeVisible();
      await expect(section("Delete Account")).toBeVisible();
    });

    const dialog = page.getByRole("alertdialog", {
      name: "Verify Account Deletion request",
      exact: true,
    });
    const confirm = dialog.getByRole("button", {
      name: "Delete My Account",
      exact: true,
    });
    const phrase = dialog.getByPlaceholder("Delete Account", { exact: true });

    await test.step("Delete Account asks to type the phrase first", async () => {
      await section("Delete Account")
        .getByRole("button", { name: "Delete Account", exact: true })
        .click();
      await expect(dialog).toBeVisible();
      await expect(confirm).toBeDisabled();

      await phrase.fill("Delete Accoun");
      await expect(confirm).toBeDisabled();
      await phrase.fill("delete account");
      await expect(confirm).toBeDisabled();
      await phrase.fill("Delete Account");
      await expect(confirm).toBeEnabled();
    });

    await test.step("Cancel closes it and nothing is deleted", async () => {
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(
        new RegExp(`/users/${me.username}/security$`),
      );
      await page.reload();
      await expect(section("Delete Account")).toBeVisible();
      const still = await apiRequest<{ username: string; is_active: boolean }>(
        `/api/v1/users/${me.username}/`,
      );
      expect(still.username).toBe(me.username);
    });
  });
});
