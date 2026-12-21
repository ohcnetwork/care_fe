import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  newStrongPassword,
  staffSignInCard,
} from "tests/helper/accountSecurity";
import { createUserViaApi } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

// Signed-out pages: the reset flow starts from the sign-in page.
test.use({ storageState: { cookies: [], origins: [] } });

const RESET_EMAIL_SENT = "Password Reset Email Sent";

function forgotPasswordCard(page: Page) {
  return page.getByRole("region", { name: "Forgot password?", exact: true });
}

function resetPasswordCard(page: Page) {
  return page.getByRole("region", { name: "Reset Password", exact: true });
}

/** The error under a field of the reset forms (linked by aria-describedby). */
function fieldError(field: Locator) {
  return field
    .locator("xpath=ancestor::*[@data-slot='field'][1]")
    .locator('[data-slot="field-error"]');
}

async function requestResetLink(page: Page, username: string) {
  const card = forgotPasswordCard(page);
  await card
    .getByRole("textbox", { name: "Username", exact: true })
    .fill(username);
  const request = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/password_reset/" &&
      response.request().method() === "POST",
  );
  await card
    .getByRole("button", { name: "Send Reset Link", exact: true })
    .click();
  const response = await request;
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON()).toEqual({ username });
}

test.describe("Reset a forgotten password by email", () => {
  test("requests a reset link and shows the same message for an unknown username", async ({
    page,
  }) => {
    const user = await createUserViaApi({ usernamePrefix: "e2e-reset" });
    const unknownUsername = `e2e-nobody-${faker.string.alphanumeric(8).toLowerCase()}`;

    await test.step("The username typed on the sign-in form is carried over", async () => {
      await page.goto("/login");
      const signIn = staffSignInCard(page);
      await signIn
        .getByRole("textbox", { name: "Username", exact: true })
        .fill(user.username);
      await signIn
        .getByRole("button", { name: "Forgot password?", exact: true })
        .click();
      const card = forgotPasswordCard(page);
      await expect(
        card.getByText(
          "Enter your username, and if it exists, we will send you a link to reset your password.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        card.getByRole("textbox", { name: "Username", exact: true }),
      ).toHaveValue(user.username);
    });

    await test.step("An empty username is required", async () => {
      const card = forgotPasswordCard(page);
      const username = card.getByRole("textbox", {
        name: "Username",
        exact: true,
      });
      await username.fill("");
      await card
        .getByRole("button", { name: "Send Reset Link", exact: true })
        .click();
      await expect(fieldError(username)).toHaveText("This field is required");
      await expect(username).toHaveAttribute("aria-invalid", "true");
    });

    await test.step("A known username gets the reset email message", async () => {
      await requestResetLink(page, user.username);
      await expectAndDismissToast(page, RESET_EMAIL_SENT);
    });

    await test.step("An unknown username gets the same message", async () => {
      await requestResetLink(page, unknownUsername);
      await expectToast(page, RESET_EMAIL_SENT);
    });

    await test.step("Back to sign-in returns to the staff sign-in form", async () => {
      await forgotPasswordCard(page)
        .getByRole("button", { name: "Back to sign-in", exact: true })
        .click();
      await expect(
        staffSignInCard(page).getByRole("button", {
          name: "Sign in",
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test("an invalid reset link opens the invalid-link page", async ({
    page,
  }) => {
    const renderLoopErrors: string[] = [];
    page.on("pageerror", (error) => renderLoopErrors.push(error.message));
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        // Development and minified production texts (#301 and #185).
        /Too many re-renders|Maximum update depth|Cannot update a component|Minified React error #(301|185)/.test(
          message.text(),
        )
      ) {
        renderLoopErrors.push(message.text());
      }
    });
    const token = faker.string.alphanumeric(32);

    await test.step("Care checks the token and shows the invalid-link page", async () => {
      const check = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/password_reset/check/",
      );
      await page.goto(`/password_reset/${token}`);
      const response = await check;
      expect(response.status()).toBe(400);
      expect(response.request().postDataJSON()).toEqual({ token });
      await expect(page).toHaveURL(/\/invalid-reset$/);
      await expect(
        page.getByRole("heading", {
          name: "Invalid password reset link",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "It appears that the password reset link you have used is either invalid or expired. Please request a new password reset link.",
        ),
      ).toBeVisible();
    });

    await test.step("Return to Password Reset opens the forgot-password form", async () => {
      await page
        .getByRole("link", { name: "Return to Password Reset", exact: true })
        .click();
      await expect(page).toHaveURL(/\/forgot-password$/);
      await expect(
        forgotPasswordCard(page).getByRole("button", {
          name: "Send Reset Link",
          exact: true,
        }),
      ).toBeVisible();
    });

    expect(renderLoopErrors).toEqual([]);
  });

  test("a valid reset link checks the new password and returns to sign-in", async ({
    page,
  }) => {
    // The reset email cannot be read here, so the token check and the
    // confirmation are answered by the test. The real endpoints are covered
    // by the invalid-link test above (check) and the backend's own tests.
    const token = faker.string.alphanumeric(32);
    const newPassword = newStrongPassword();
    const confirmBodies: unknown[] = [];
    await page.route("**/api/v1/password_reset/check/", (route) =>
      route.fulfill({ status: 200, json: { status: "OK" } }),
    );
    await page.route("**/api/v1/password_reset/confirm/", (route) => {
      confirmBodies.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, json: { status: "OK" } });
    });

    await page.goto(`/password_reset/${token}`);
    const card = resetPasswordCard(page);
    const password = card.getByLabel("New Password", { exact: true });
    const confirm = card.getByLabel("Confirm Password", { exact: true });
    const submit = card.getByRole("button", {
      name: "Reset Password",
      exact: true,
    });

    await test.step("Both fields are required", async () => {
      await expect(password).toBeVisible();
      await submit.click();
      await expect(fieldError(password)).toHaveText("This field is required");
      await expect(fieldError(confirm)).toHaveText("This field is required");
    });

    await test.step("A weak password does not meet the requirements", async () => {
      await password.fill("weakpass");
      await confirm.fill("weakpass");
      await submit.click();
      await expect(fieldError(password)).toHaveText(
        "Password doesn't meet the requirements",
      );
      await expect(fieldError(confirm)).toHaveCount(0);
    });

    await test.step("The two passwords must match", async () => {
      await password.fill(newPassword);
      await expect(
        card.getByText("All set! Your password is strong", { exact: true }),
      ).toBeVisible();
      await confirm.fill(`${newPassword}x`);
      await submit.click();
      await expect(fieldError(confirm)).toHaveText("Passwords do not match");
      expect(confirmBodies).toEqual([]);
    });

    await test.step("A valid password is saved and Care opens the sign-in page", async () => {
      await confirm.fill(newPassword);
      await submit.click();
      await expectToast(page, "Password Reset successfully");
      expect(confirmBodies).toEqual([{ token, password: newPassword }]);
      await expect(page).toHaveURL(/\/login/);
      await expect(
        staffSignInCard(page).getByRole("button", {
          name: "Sign in",
          exact: true,
        }),
      ).toBeVisible();
    });
  });
});
