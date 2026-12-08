import { faker } from "@faker-js/faker";
import {
  type ApiUser,
  type CreateUserOptions,
  type RoleRef,
  apiRequest,
  createUserViaApi,
  setOrganizationRole,
} from "tests/helper/roleUser";

/**
 * API helpers for governance tests: users, government and role
 * organizations, memberships and service accounts. All calls act as the
 * admin. Users with a role in a facility come from `createRoleUser` in
 * `tests/helper/roleUser.ts`.
 */

export {
  createUserViaApi,
  roleIdByName,
  type ApiUser,
  type CreateUserOptions,
} from "tests/helper/roleUser";

/**
 * Gives the user the role (exact name, e.g. "Nurse", "Admin") in a
 * government or role organization. If the user already belongs to it, its
 * role is changed instead.
 */
export async function linkUserToOrganization(
  organizationId: string,
  userId: string,
  roleName: string,
): Promise<RoleRef> {
  return setOrganizationRole({ userId, role: roleName, organizationId });
}

/** An organization, as the organization API returns it. */
export interface OrganizationRead {
  id: string;
  name: string;
  org_type: "govt" | "role" | "team" | "product_supplier";
  description: string;
  level_cache: number;
  parent: { id?: string; name?: string } | Record<string, never>;
}

/**
 * Creates an organization. `org_type` "govt" (default) is a government
 * area; "role" is a responsibility. Pass `parent` to nest it (a government
 * organization under another). The name defaults to a unique one.
 */
export async function createOrganization({
  org_type = "govt",
  parent,
  name = `E2E ${org_type === "role" ? "Responsibility" : "Area"} ${faker.string.alphanumeric(8)}`,
  description = "",
}: {
  org_type?: OrganizationRead["org_type"];
  parent?: string;
  name?: string;
  description?: string;
} = {}): Promise<OrganizationRead> {
  return apiRequest<OrganizationRead>("/api/v1/organization/", {
    body: { name, org_type, parent, description, active: true },
  });
}

/** A service account, and its API token when one was generated. */
export interface ServiceAccount extends ApiUser {
  /** Use as `Authorization: Token <token>`. */
  token?: string;
}

/**
 * Creates a service account (a user without a password) as the admin, who
 * becomes its creator. With `organizationId` and `roleName`, links it to
 * that government or role organization. With `withToken`, generates its API
 * token.
 */
export async function createServiceAccount({
  organizationId,
  roleName,
  withToken = false,
  ...userOptions
}: Omit<CreateUserOptions, "isServiceAccount" | "password"> & {
  organizationId?: string;
  roleName?: string;
  withToken?: boolean;
} = {}): Promise<ServiceAccount> {
  const account: ServiceAccount = await createUserViaApi({
    usernamePrefix: "e2e-service",
    ...userOptions,
    isServiceAccount: true,
  });
  if (organizationId && roleName) {
    await linkUserToOrganization(organizationId, account.id, roleName);
  }
  if (withToken) {
    account.token = await generateServiceAccountToken(account.username);
  }
  return account;
}

/** Generates (or replaces) a service account's API token, as the admin. */
export async function generateServiceAccountToken(
  username: string,
): Promise<string> {
  const { token } = await apiRequest<{ token: string }>(
    `/api/v1/users/${username}/generate_service_account_token/`,
    { method: "POST" },
  );
  return token;
}
