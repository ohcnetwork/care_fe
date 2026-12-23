import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  expectSignInRefused,
  expectSignInSucceeds,
  newStrongPassword,
  staffSignInCard,
} from "tests/helper/accountSecurity";
import {
  apiLogin,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

// Each test changes the password of its own disposable Staff user only.

/** The validation message under a field of the password form. */
function fieldMessage(field: Locator) {
  return field
    .locator("xpath=ancestor::*[@data-slot='form-item'][1]")
    .locator('[data-slot="form-message"]');
}

function passwordForm(page: Page) {
  const security = page.getByRole("region", {
    name: "Update Password",
    exact: true,
  });
  return {
    security,
    current: security.getByLabel("Current Password", { exact: true }),
    next: security.getByLabel("New Password", { exact: true }),
    confirm: security.getByLabel("Confirm New Password", { exact: true }),
    submit: security.getByRole("button", {
      name: "Update Password",
      exact: true,
    }),
  };
}

async function openPasswordForm(page: Page, username: string) {
  await page.goto(`/users/${username}/security`);
  await expect(
    page.getByText("Manage your password and protect access to your account.", {
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Update Password", exact: true })
    .click();
  const form = passwordForm(page);
  await expect(form.current).toBeVisible();
  return form;
}

test.describe("Change your own password on the Security tab", () => {
  test("refuses invalid passwords and keeps the password when the current one is wrong", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);
    const strong = newStrongPassword();

    try {
      const form = await openPasswordForm(page, user.username);

      await test.step("Update Password is disabled until every field is valid", async () => {
        await expect(form.submit).toBeDisabled();
        await form.current.fill(user.password);
        await expect(form.submit).toBeDisabled();
      });

      await test.step("The checklist lists each rule while New Password has focus", async () => {
        await form.next.fill("short");
        const checklist = form.security.getByRole("list");
        await expect(checklist).toContainText("Use at least 8 characters");
        await expect(checklist).toContainText(
          "Include at least one uppercase letter (A-Z).",
        );
        await expect(checklist).toContainText(
          "Include at least one number (0-9)",
        );
        await expect(
          checklist.getByRole("listitem").filter({
            hasText: "Include at least one lowercase letter (a-z)",
          }),
        ).toContainText("Completed:");
        await expect(
          checklist
            .getByRole("listitem")
            .filter({ hasText: "Use at least 8 characters" }),
        ).toContainText("Incomplete:");
        await form.next.fill(strong);
        await expect(
          form.security.getByText("All set! Your password is strong", {
            exact: true,
          }),
        ).toBeVisible();
      });

      await test.step("A weak password shows the requirements error", async () => {
        await form.next.fill("weakpass");
        await form.confirm.fill("weakpass");
        await expect(fieldMessage(form.next)).toHaveText(
          "Password doesn't meet the requirements",
        );
        await expect(form.submit).toBeDisabled();
      });

      await test.step("The current password cannot be reused", async () => {
        await form.next.fill(user.password);
        await form.confirm.fill(user.password);
        await expect(fieldMessage(form.next)).toHaveText(
          "Your new password must not match the old password",
        );
        await expect(form.submit).toBeDisabled();
      });

      await test.step("The confirmation must match", async () => {
        await form.next.fill(strong);
        await form.confirm.fill(`${strong}x`);
        await expect(fieldMessage(form.confirm)).toHaveText(
          "Passwords do not match",
        );
        await expect(form.submit).toBeDisabled();
        await form.confirm.fill(strong);
        await expect(fieldMessage(form.confirm)).toHaveCount(0);
        await expect(form.submit).toBeEnabled();
      });

      await test.step("A wrong current password is refused", async () => {
        await form.current.fill(`${user.password}-wrong`);
        await expect(form.submit).toBeEnabled();
        await form.submit.click();
        await expectToast(
          page,
          "Value error, Wrong password entered. Please check your password.",
        );
        // The form stays open with what was typed.
        await expect(form.next).toHaveValue(strong);
      });

      await test.step("The password did not change", async () => {
        await expect(
          apiLogin({ username: user.username, password: strong }),
        ).rejects.toThrow(/401/);
        await apiLogin(user);
      });
    } finally {
      await context.close();
    }
  });

  test("saves a new password; the new one signs in and the old one does not", async ({
    browser,
  }) => {
    const user = await createRoleUser({ role: "Staff" });
    const { context, page } = await newSignedInPage(browser, user);
    const newPassword = newStrongPassword();

    try {
      const form = await openPasswordForm(page, user.username);

      await test.step("Save the new password", async () => {
        await form.current.fill(user.password);
        await form.next.fill(newPassword);
        await form.confirm.fill(newPassword);
        const saved = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/v1/password_change/" &&
            response.request().method() === "PUT",
        );
        await form.submit.click();
        expect((await saved).status()).toBe(200);
        await expectToast(page, "Password updated successfully");
      });

      await test.step("Care clears the form", async () => {
        await expect(form.current).toHaveValue("");
        await expect(form.next).toHaveValue("");
        await expect(form.confirm).toHaveValue("");
        await expect(form.submit).toBeDisabled();
      });

      await test.step("The change ends the session: a reload opens the sign-in page", async () => {
        await page.reload();
        await expect(page).toHaveURL(/\/login/);
        await expect(staffSignInCard(page)).toBeVisible();
      });

      await test.step("The old password is refused", async () => {
        await expectSignInRefused(browser, user);
      });

      await test.step("The new password signs in", async () => {
        await expectSignInSucceeds(browser, {
          username: user.username,
          password: newPassword,
        });
      });
    } finally {
      await context.close();
    }
  });
});
