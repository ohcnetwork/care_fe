import { expect, type Page } from "@playwright/test";
import { ApiError, apiRequest, type Credentials } from "tests/helper/roleUser";

/**
 * Helpers for responsibility (role organization) tests.
 *
 * Fixture facts (care/fixtures/scripts/default_fixtures.py, checked against
 * the fixture database in 2026-12):
 * - "Health Department" is a responsibility. care-role-admin holds Admin in
 *   it, care-role-manager holds Manager and care-role-member holds Member.
 * - "Health Department" manages the responsibilities Volunteer, Doctor,
 *   Staff, Nurse, Administrator and Facility Admin.
 * - Admin and Manager hold "Can Manage Connected Role Organizations" and
 *   "Can List Users in an Organizations". Only Admin holds "Can Manage Users
 *   in an Organization" and "Can create User in care". Member holds neither,
 *   and no designation holds "Can List Patients".
 */

/** The fixture users' password (also in CLAUDE.md). */
const FIXTURE_PASSWORD = "Ohcn@123";

export const HEALTH_DEPARTMENT = "Health Department";

/** Holds Admin in "Health Department". */
export const RESPONSIBILITY_ADMIN: Credentials = {
  username: "care-role-admin",
  password: FIXTURE_PASSWORD,
};

/** Holds Manager in "Health Department". */
export const RESPONSIBILITY_MANAGER: Credentials = {
  username: "care-role-manager",
  password: FIXTURE_PASSWORD,
};

/** Holds Member in "Health Department". */
export const RESPONSIBILITY_MEMBER: Credentials = {
  username: "care-role-member",
  password: FIXTURE_PASSWORD,
};

interface OrganizationSummary {
  id: string;
  name: string;
}

/** Returns the id of the responsibility with exactly this name. */
export async function responsibilityIdByName(name: string): Promise<string> {
  const { results } = await apiRequest<{ results: OrganizationSummary[] }>(
    `/api/v1/organization/?org_type=role&name=${encodeURIComponent(name)}&limit=100`,
  );
  const match = results.find((item) => item.name === name);
  if (!match) throw new Error(`Responsibility not found: ${name}`);
  return match.id;
}

/**
 * Adds (or removes) `managingId` as a responsibility that manages
 * `managedId`, as the admin.
 */
export async function setManagingResponsibility(
  managedId: string,
  managingId: string,
  action: "add" | "remove" = "add",
): Promise<void> {
  await apiRequest(`/api/v1/organization/${managedId}/managing_organization/`, {
    body: { organization: managingId, action },
  });
}

interface MembershipRead {
  id: string;
  user: { id: string; username: string };
  role: { id: string; name: string };
}

/**
 * Returns the user's membership of a government organization or a
 * responsibility, or `undefined` when the user does not belong to it.
 */
export async function findMembership(
  organizationId: string,
  username: string,
  { serviceAccount = false }: { serviceAccount?: boolean } = {},
): Promise<MembershipRead | undefined> {
  const { results } = await apiRequest<{ results: MembershipRead[] }>(
    `/api/v1/organization/${organizationId}/users/?username=${encodeURIComponent(username)}&is_service_account=${serviceAccount}&limit=100`,
  );
  return results.find((item) => item.user.username === username);
}

/**
 * Removes the user from the organization as the admin, if the user still
 * belongs to it. For `finally` blocks of tests that add people to fixture
 * responsibilities.
 */
export async function removeMembershipIfPresent(
  organizationId: string,
  username: string,
  options: { serviceAccount?: boolean } = {},
): Promise<void> {
  const membership = await findMembership(organizationId, username, options);
  if (!membership) return;
  try {
    await apiRequest(
      `/api/v1/organization/${organizationId}/users/${membership.id}/`,
      { method: "DELETE" },
    );
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
}

/**
 * Picks an option in an open role list (the `RoleSelect` popover). Each
 * option reads "<role> <description>", so match the start of its name.
 */
export async function pickRole(page: Page, role: string): Promise<void> {
  await page.getByRole("combobox", { name: "Search Roles" }).fill(role);
  await page.getByRole("option", { name: new RegExp(`^${role}\\b`) }).click();
  await expect(
    page.getByRole("combobox", { name: "Search Roles" }),
  ).toBeHidden();
}
