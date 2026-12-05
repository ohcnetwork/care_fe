import { faker } from "@faker-js/faker";
import { type APIRequestContext, type Locator, expect } from "@playwright/test";
import { apiBaseUrl } from "tests/helper/questionnaireV2";

/**
 * Helpers for service account tests. Accounts made through the API come
 * from `createServiceAccount` in `tests/helper/governanceApi.ts`.
 */

export interface ServiceAccountDetails {
  firstName: string;
  lastName: string;
  /** 4–16 characters, as the form allows. */
  username: string;
  email: string;
  /** A 10-digit Indian mobile number, as typed in the form. */
  phoneNumber: string;
}

export function newServiceAccountDetails(): ServiceAccountDetails {
  const username = `sa-${faker.string.alphanumeric({ length: 10, casing: "lower" })}`;
  return {
    firstName: "Integration",
    lastName: faker.string.alpha({ length: 8, casing: "lower" }),
    username,
    email: `${username}@example.test`,
    phoneNumber: faker.helpers.fromRegExp(/[6-9][0-9]{9}/),
  };
}

/**
 * Fills the "Add New Service Account" form, checking that Care reports the
 * username as available.
 */
export async function fillServiceAccountForm(
  sheet: Locator,
  details: ServiceAccountDetails,
): Promise<void> {
  await sheet
    .getByRole("textbox", { name: "First Name" })
    .fill(details.firstName);
  await sheet
    .getByRole("textbox", { name: "Last Name" })
    .fill(details.lastName);
  await sheet.getByRole("radio", { name: "Non Binary", exact: true }).check();
  await sheet.getByRole("textbox", { name: "Username" }).fill(details.username);
  await expect(sheet.getByText("Username is available")).toBeVisible();
  await sheet.getByRole("textbox", { name: "Email" }).fill(details.email);
  await sheet
    .getByRole("textbox", { name: "Phone Number" })
    .fill(details.phoneNumber);
}

/**
 * Calls `GET /api/v1/users/getcurrentuser/` with a service account token,
 * as an application would (`Authorization: Token <token>`). Returns the
 * status and the username, or the error detail (Care answers an unknown
 * token with 403 "Invalid token.").
 */
export async function currentUserWithToken(
  request: APIRequestContext,
  token: string,
): Promise<{ status: number; username?: string; detail?: string }> {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/users/getcurrentuser/`,
    { headers: { Authorization: `Token ${token}` } },
  );
  const status = response.status();
  const body = (await response.json()) as {
    username?: string;
    detail?: string;
  };
  return status === 200
    ? { status, username: body.username }
    : { status, detail: body.detail };
}
