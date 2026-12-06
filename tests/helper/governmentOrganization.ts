import { expect, type Locator, type Page } from "@playwright/test";
import {
  createOrganization,
  type OrganizationRead,
} from "tests/helper/governanceApi";
import { pickRole } from "tests/helper/responsibility";
import { ApiError, apiRequest } from "tests/helper/roleUser";

/**
 * Helpers for government organization tests (the admin Governance page and
 * the organization workspace).
 *
 * Fixture facts (fixture database, 2026-12): the government organizations
 * are "Kerala" (top level, level 0) and its district "Ernakulam" (level 1,
 * no children). No fixture user belongs to either.
 *
 * Create test organizations below the district, not at the top level: a
 * superuser's dashboard Governance tab lists every top-level organization,
 * and other specs open its cards by position.
 */

/** The fixture district that test organizations are created under. */
export const FIXTURE_DISTRICT = "Ernakulam";

/** The fixture state, parent of {@link FIXTURE_DISTRICT}. */
export const FIXTURE_STATE = "Kerala";

/** Returns the id of the government organization with exactly this name. */
export async function governmentOrganizationIdByName(
  name: string,
): Promise<string> {
  const { results } = await apiRequest<{ results: OrganizationRead[] }>(
    `/api/v1/organization/?org_type=govt&name=${encodeURIComponent(name)}&limit=100`,
  );
  const match = results.find((item) => item.name === name);
  if (!match) throw new Error(`Government organization not found: ${name}`);
  return match.id;
}

/**
 * Creates a government organization below the fixture district, or below
 * `parent` when given. The name defaults to a unique one.
 */
export async function createArea(
  options: { parent?: string; name?: string; description?: string } = {},
): Promise<OrganizationRead> {
  const parent =
    options.parent ?? (await governmentOrganizationIdByName(FIXTURE_DISTRICT));
  return createOrganization({ ...options, parent });
}

/** Deletes an organization as the admin. Ignores one that is already gone. */
export async function deleteOrganizationIfPresent(id: string): Promise<void> {
  try {
    await apiRequest(`/api/v1/organization/${id}/`, { method: "DELETE" });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
}

/** The row of a user in an organization's Users table ("@username" line). */
export function userRow(page: Page, username: string): Locator {
  return page.getByRole("row").filter({ hasText: `@${username}` });
}

/** The rows of a table body (the header row has no cells). */
export function bodyRows(page: Page): Locator {
  return page.getByRole("row").filter({ has: page.getByRole("cell") });
}

/**
 * Opens Link User on an organization's Users page. Returns the sheet and its
 * Link to Organization button.
 */
export async function openLinkUser(page: Page) {
  await page.getByRole("button", { name: "Link User" }).click();
  const sheet = page.getByRole("dialog", { name: "Link User to Organization" });
  await expect(sheet).toBeVisible();
  const submit = sheet.getByRole("button", { name: "Link to Organization" });
  return { sheet, submit };
}

/** Picks a person in the user picker of an open Link User sheet. */
export async function pickLinkUser(
  page: Page,
  sheet: Locator,
  username: string,
) {
  await sheet
    .getByRole("combobox")
    .filter({ hasText: "Search for a user" })
    .click();
  await page
    .getByRole("combobox", { name: "Search", exact: true })
    .fill(username);
  await page.getByRole("option", { name: new RegExp(`${username}$`) }).click();
  await expect(sheet.getByText(username, { exact: true })).toBeVisible();
}

/** {@link openLinkUser}, then picks the person. */
export async function startLinkUser(page: Page, username: string) {
  const { sheet, submit } = await openLinkUser(page);
  await pickLinkUser(page, sheet, username);
  return { sheet, submit };
}

/** {@link startLinkUser}, then picks the role and selects Link to Organization. */
export async function submitLinkUser(
  page: Page,
  username: string,
  role: string,
) {
  const { sheet, submit } = await startLinkUser(page, username);
  await sheet.getByRole("combobox").filter({ hasText: "Select Role" }).click();
  await pickRole(page, role);
  await submit.click();
  return { sheet, submit };
}
