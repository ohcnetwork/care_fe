import { expect, test } from "@playwright/test";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";

// A disposable Staff user, so the setting never reaches a shared account.
test.describe("Save terms not in the list", () => {
  test("is off until the user turns it on in their preferences", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);
    const toggle = page.getByRole("switch", {
      name: "Save terms not in the list",
    });

    try {
      await test.step("Off by default", async () => {
        await page.goto(`/users/${user.username}/preferences`);
        await expect(toggle).not.toBeChecked();
      });

      await test.step("Turned on, it is saved to the account", async () => {
        const saved = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              "/api/v1/users/set_preferences/" &&
            response.request().postDataJSON()?.preference === "uncoded_entries",
        );
        await toggle.click();
        await expect(toggle).toBeChecked();
        expect((await saved).request().postDataJSON().value).toEqual({
          enabled: true,
        });
      });

      await test.step("Stays on after a reload", async () => {
        await page.reload();
        await expect(toggle).toBeChecked();
      });
    } finally {
      await context.close();
    }
  });
});
