import { expect, test, type Page, type Response } from "@playwright/test";
import {
  createRoleUser,
  newSignedInPage,
  type RoleUser,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

// Each test uses its own disposable Staff user, so the language, Developer
// Mode and appearance it sets never reach a shared account or browser state.

const PRODUCTION_WARNING =
  "WARNING: You are on PRODUCTION! Be careful with write operations.";

function productionWarning(page: Page) {
  return page.getByText(PRODUCTION_WARNING, { exact: true });
}

async function openPreferences(page: Page, user: RoleUser) {
  await page.goto(`/users/${user.username}/preferences`);
  await expect(
    page.getByText("Customize your language and manage application settings.", {
      exact: true,
    }),
  ).toBeVisible();
}

function isAppearanceSave(response: Response) {
  return (
    new URL(response.url()).pathname === "/api/v1/users/set_preferences/" &&
    response.request().method() === "POST" &&
    response.request().postDataJSON()?.preference === "appearance"
  );
}

test.describe("Your language, Developer Mode and appearance", () => {
  test("switches the interface language for this browser only", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);

    try {
      await test.step("Choose Malayalam in Language Selection", async () => {
        await openPreferences(page, user);
        const language = page.getByRole("region", {
          name: "Language Selection",
          exact: true,
        });
        const picker = language.getByRole("combobox");
        await expect(picker).toHaveText("English");
        await picker.click();
        for (const option of [
          "English",
          "தமிழ்",
          "മലയാളം",
          "मराठी",
          "ಕನ್ನಡ",
          "हिन्दी",
        ]) {
          await expect(
            page.getByRole("option", { name: option, exact: true }),
          ).toBeVisible();
        }
        await page.getByRole("option", { name: "മലയാളം", exact: true }).click();
      });

      await test.step("The screen text changes at once", async () => {
        await expect(page.locator("html")).toHaveAttribute("lang", "ml");
        await expect(
          page.getByRole("heading", { name: "ഭാഷ തിരഞ്ഞെടുക്കൽ", exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("tab", { name: "ഉപയോക്തൃ വിവരങ്ങൾ", exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("heading", {
            name: "Language Selection",
            exact: true,
          }),
        ).toHaveCount(0);
      });

      await test.step("The language stays after a reload", async () => {
        await page.reload();
        await expect(
          page.getByRole("region", { name: "ഭാഷ തിരഞ്ഞെടുക്കൽ", exact: true }),
        ).toContainText("മലയാളം");
        await expect(page.locator("html")).toHaveAttribute("lang", "ml");
      });
    } finally {
      await context.close();
    }

    await test.step("Another browser of the same user is still in English", async () => {
      const other = await newSignedInPage(browser, user);
      try {
        await openPreferences(other.page, user);
        await expect(
          other.page
            .getByRole("region", { name: "Language Selection", exact: true })
            .getByRole("combobox"),
        ).toHaveText("English");
      } finally {
        await other.context.close();
      }
    });
  });

  test("Developer Mode shows the production warning on every page until it is turned off", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);
    const developerMode = page.getByRole("switch", {
      name: "Developer Mode",
      exact: true,
    });

    try {
      await test.step("The switch is off by default and no banner shows", async () => {
        await openPreferences(page, user);
        await expect(
          page.getByText(
            "Show a warning banner when working on production to remind you to be careful with write operations.",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(developerMode).not.toBeChecked();
        await expect(productionWarning(page)).toHaveCount(0);
      });

      await test.step("Turning it on shows the banner on every page", async () => {
        await developerMode.click();
        await expect(developerMode).toBeChecked();
        await expect(productionWarning(page)).toBeVisible();

        await page.goto("/");
        await expect(
          page.getByRole("heading", {
            name: /^Good (Morning|Afternoon|Evening), .+/,
          }),
        ).toBeVisible();
        await expect(productionWarning(page)).toBeVisible();

        await page.goto(`/facility/${getFacilityId()}/overview`);
        await expect(productionWarning(page)).toBeVisible();
        await page.reload();
        await expect(productionWarning(page)).toBeVisible();
      });

      await test.step("Turning it off removes the banner", async () => {
        await openPreferences(page, user);
        await expect(developerMode).toBeChecked();
        await developerMode.click();
        await expect(developerMode).not.toBeChecked();
        await expect(productionWarning(page)).toHaveCount(0);
        await page.goto("/");
        await expect(
          page.getByRole("heading", {
            name: /^Good (Morning|Afternoon|Evening), .+/,
          }),
        ).toBeVisible();
        await expect(productionWarning(page)).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });

  test("appearance changes are saved to the account and follow the user to another browser", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);

    try {
      await page.goto(`/users/${user.username}/theme`);
      await expect(
        page.getByText(
          "Changes apply immediately and are saved to your account.",
          { exact: true },
        ),
      ).toBeVisible();

      await test.step("Increase contrast and choose a larger font", async () => {
        const saved = page.waitForResponse(
          (response) =>
            isAppearanceSave(response) &&
            response.request().postDataJSON().value.high_contrast === true &&
            response.request().postDataJSON().value.font_size === "large",
        );
        await page.getByRole("switch", { name: "Increase contrast" }).check();
        const fonts = page.getByRole("radiogroup", { name: "Font Size" });
        await fonts.getByRole("radio", { name: "Default 16px" }).focus();
        await page.keyboard.press("ArrowRight");
        await expect(
          fonts.getByRole("radio", { name: "Large 18px" }),
        ).toBeChecked();
        await expect(page.locator("html")).toHaveCSS("font-size", "18px");
        expect((await saved).status()).toBe(201);
      });
    } finally {
      await context.close();
    }

    await test.step("A new browser of the same user shows the same appearance", async () => {
      const other = await newSignedInPage(browser, user);
      try {
        await other.page.goto(`/users/${user.username}/theme`);
        await expect(
          other.page.getByRole("switch", { name: "Increase contrast" }),
        ).toBeChecked();
        await expect(
          other.page.getByRole("radio", { name: "Large 18px" }),
        ).toBeChecked();
        await expect(other.page.locator("html")).toHaveCSS("font-size", "18px");
      } finally {
        await other.context.close();
      }
    });
  });
});
