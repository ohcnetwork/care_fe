/**
 * Disposable users with a chosen role, and signed-in browser contexts for
 * them. Use these for permission tests instead of changing the fixture users.
 *
 * Fixture memberships (verified against `care/fixtures/scripts/default_fixtures.py`
 * and the fixture database, 2026-12):
 *
 * - "FACILITY WITH PATIENTS" (`getFacilityId()`) has one root organization,
 *   "Administration" (org_type `root`). Its members: care-fac-admin (Facility
 *   Admin), care-nurse (Nurse), care-staff (Staff), care-doctor (Doctor) and
 *   admin (Facility Admin, as the facility's creator).
 * - Its 20 departments (General Medicine, Emergency, Laboratory, Pharmacy, …)
 *   are org_type `team` with no parent. No user holds a role in any of them.
 * - care-volunteer and care-admin hold no role in any facility organization.
 * - The "Pharmacy" location (and "Ward A" with its beds) is linked to no
 *   department: the fixture passes `organizations`, but the location create
 *   API ignores it. Their only organization is the root "Administration". So
 *   no user holds a role at the Pharmacy location's departments. Only the
 *   "Bio-Chemistry Lab" location is linked to a department (Laboratory).
 * - No fixture user belongs to a government organization (Kerala, Ernakulam).
 *   Each default user holds its role in a same-named `role` organization
 *   (care-doctor → "Doctor" → Doctor, care-admin → "Administrator" →
 *   Administrator, care-volunteer → "Volunteer" → Volunteer, …).
 * - The "Health Department" role organization: admin, care-admin and
 *   care-role-admin (Admin), care-doctor and care-role-manager (Manager),
 *   care-role-member (Member).
 * - "SECONDARY FACILITY" has only admin (Facility Admin) in its root.
 * - Roles: Doctor, Nurse, Staff, Volunteer, Administrator (FACILITY and
 *   GOVT_ORG); Facility Admin, Pharmacist (FACILITY only); Admin, Manager,
 *   Member (ROLE_ORG). No fixture user holds Pharmacist.
 */
import { faker } from "@faker-js/faker";
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  DEFAULT_DISPOSABLE_USER_PASSWORD,
  signIn,
  type StorageState,
} from "tests/helper/user";
import { getFacilityId } from "tests/support/facilityId";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Error thrown by {@link apiRequest} for a non-2xx response. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Sends a JSON request to the backend and returns the parsed response (or
 * `undefined` for an empty one). Acts as the admin unless `headers` are
 * given (for example {@link ApiSession.headers}). Throws {@link ApiError} with
 * the status and body when the response is not 2xx. The method defaults to
 * POST when there is a body and GET otherwise.
 */
export async function apiRequest<T = unknown>(
  path: string,
  {
    method,
    body,
    headers = adminApiHeaders(),
  }: {
    method?: HttpMethod;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const verb = method ?? (body === undefined ? "GET" : "POST");
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method: verb,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new ApiError(
      response.status,
      text,
      `${verb} ${path} failed: ${response.status} — ${text.slice(0, 2000)}`,
    );
  }
  return (text ? JSON.parse(text) : undefined) as T;
}

interface Paginated<T> {
  count: number;
  results: T[];
}

/** Pages through a list endpoint until `match` finds an item. */
async function findInList<T>(
  path: string,
  match: (item: T) => boolean,
): Promise<T | undefined> {
  const separator = path.includes("?") ? "&" : "?";
  for (let offset = 0; ; offset += 100) {
    const page = await apiRequest<Paginated<T>>(
      `${path}${separator}limit=100&offset=${offset}`,
    );
    const found = page.results.find(match);
    if (found || offset + 100 >= page.count) return found;
  }
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

/** Where a role can be granted: facility, government or role organizations. */
export type RoleContext = "FACILITY" | "GOVT_ORG" | "ROLE_ORG";

/** A role, as memberships and {@link RoleUser} refer to it. */
export interface RoleRef {
  id: string;
  name: string;
}

/** A role name (exact, e.g. "Doctor") or a role already looked up or created. */
export type RoleInput = string | RoleRef;

interface RoleRead extends RoleRef {
  contexts: RoleContext[];
  permissions: { slug: string }[];
}

const roleCache = new Map<string, RoleRead>();

async function findRole(name: string, context?: RoleContext) {
  const key = `${name}|${context ?? ""}`;
  const cached = roleCache.get(key);
  if (cached) return cached;
  // The API's name filter matches substrings, so match the exact name here.
  const role = await findInList<RoleRead>(
    `/api/v1/role/?name=${encodeURIComponent(name)}${context ? `&context=${context}` : ""}`,
    (item) => item.name === name,
  );
  if (!role) {
    throw new Error(
      `Role not found: "${name}"${context ? ` (context ${context})` : ""}`,
    );
  }
  roleCache.set(key, role);
  return role;
}

/**
 * Returns the id of the role with exactly this name ("Doctor", "Pharmacist",
 * "Admin", …). Pass `context` to require a role usable there.
 */
export async function roleIdByName(
  name: string,
  context?: RoleContext,
): Promise<string> {
  return (await findRole(name, context)).id;
}

/** Returns the permission slugs of the role with exactly this name. */
export async function rolePermissionSlugs(
  name: string,
  context?: RoleContext,
): Promise<string[]> {
  return (await findRole(name, context)).permissions.map((item) => item.slug);
}

async function resolveRole(
  role: RoleInput,
  context?: RoleContext,
): Promise<RoleRef> {
  if (typeof role !== "string") return role;
  const { id, name } = await findRole(role, context);
  return { id, name };
}

/**
 * Creates a custom role with exactly these permission slugs (the backend
 * drops unknown slugs). The name defaults to a unique "E2E Role …".
 */
export async function createCustomRole({
  permissions,
  name = `E2E Role ${faker.string.alphanumeric(8)}`,
  contexts = ["FACILITY"],
  description = "E2E: custom role",
}: {
  permissions: string[];
  name?: string;
  contexts?: RoleContext[];
  description?: string;
}): Promise<RoleRef> {
  const role = await apiRequest<{ id: string }>("/api/v1/role/", {
    body: { name, description, contexts, permissions },
  });
  return { id: role.id, name };
}

// ---------------------------------------------------------------------------
// Organizations and memberships
// ---------------------------------------------------------------------------

/** Returns the id of the facility's root organization ("Administration"). */
export async function facilityRootOrganizationId(
  facilityId = getFacilityId(),
): Promise<string> {
  const { results } = await apiRequest<Paginated<{ id: string }>>(
    `/api/v1/facility/${facilityId}/organizations/?org_type=root`,
  );
  if (results.length !== 1) {
    throw new Error(`Expected one root organization, found ${results.length}`);
  }
  return results[0].id;
}

/** Returns the id of the facility organization with exactly this name, e.g. "Pharmacy". */
export async function facilityOrganizationIdByName(
  name: string,
  facilityId = getFacilityId(),
): Promise<string> {
  const organization = await findInList<{ id: string; name: string }>(
    `/api/v1/facility/${facilityId}/organizations/?name=${encodeURIComponent(name)}`,
    (item) => item.name === name,
  );
  if (!organization) {
    throw new Error(`Facility organization not found: ${name}`);
  }
  return organization.id;
}

/** Returns the id of the user with this username. */
export async function userIdByUsername(username: string): Promise<string> {
  return (await apiRequest<{ id: string }>(`/api/v1/users/${username}/`)).id;
}

interface MembershipRead {
  id: string;
  user: { id: string };
  role: { id: string };
}

/**
 * Creates the membership at `usersPath`, or changes the role of the user's
 * existing membership there, so a re-run on the same database still works.
 */
async function upsertMembership(
  usersPath: string,
  userId: string,
  roleId: string,
) {
  try {
    await apiRequest(usersPath, { body: { user: userId, role: roleId } });
  } catch (error) {
    if (
      !(error instanceof ApiError) ||
      !error.body.includes("User association already exists")
    ) {
      throw error;
    }
    const existing = await findInList<MembershipRead>(
      usersPath,
      (item) => item.user.id === userId,
    );
    if (!existing) throw error;
    if (existing.role.id !== roleId) {
      await apiRequest(`${usersPath}${existing.id}/`, {
        method: "PUT",
        body: { user: userId, role: roleId },
      });
    }
  }
}

/**
 * Gives the user `role` in a facility organization: the facility's root
 * ("Administration") by default, or the department `organizationId`. If the
 * user already belongs to that organization, its role is changed instead.
 */
export async function setFacilityOrganizationRole({
  userId,
  role,
  facilityId = getFacilityId(),
  organizationId,
}: {
  userId: string;
  role: RoleInput;
  facilityId?: string;
  organizationId?: string;
}): Promise<RoleRef> {
  const resolved = await resolveRole(role, "FACILITY");
  const orgId =
    organizationId ?? (await facilityRootOrganizationId(facilityId));
  await upsertMembership(
    `/api/v1/facility/${facilityId}/organizations/${orgId}/users/`,
    userId,
    resolved.id,
  );
  return resolved;
}

/**
 * Gives the user `role` in a government or role organization. If the user
 * already belongs to that organization, its role is changed instead.
 */
export async function setOrganizationRole({
  userId,
  role,
  organizationId,
}: {
  userId: string;
  role: RoleInput;
  organizationId: string;
}): Promise<RoleRef> {
  const resolved = await resolveRole(role);
  await upsertMembership(
    `/api/v1/organization/${organizationId}/users/`,
    userId,
    resolved.id,
  );
  return resolved;
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

/** Username and password to sign in with. */
export interface Credentials {
  username: string;
  password: string;
}

/** A user created through the API. */
export interface ApiUser extends Credentials {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
}

export interface CreateUserOptions {
  /** Defaults to `<usernamePrefix>-<random>`. */
  username?: string;
  /** Defaults to "e2e-user". */
  usernamePrefix?: string;
  /** Defaults to {@link DEFAULT_DISPOSABLE_USER_PASSWORD} ("" for a service account). */
  password?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  /** Defaults to a unique Indian mobile number in E.164 (+91…). */
  phoneNumber?: string;
  gender?: "male" | "female" | "transgender" | "non_binary";
  /** A government organization (the user's home area). */
  geoOrganizationId?: string;
  /** Memberships of `role` organizations, granted on create. */
  roleOrgs?: { organization: string; role: string }[];
  /** A service account has no password and cannot sign in. */
  isServiceAccount?: boolean;
}

/**
 * Creates a user through the users API, as the admin. The user has no role
 * until a membership is added (see {@link createRoleUser}).
 */
export async function createUserViaApi(
  options: CreateUserOptions = {},
): Promise<ApiUser> {
  const suffix = faker.string.alphanumeric(8).toLowerCase();
  const username =
    options.username ?? `${options.usernamePrefix ?? "e2e-user"}-${suffix}`;
  const user: Omit<ApiUser, "id"> = {
    username,
    password: options.isServiceAccount
      ? ""
      : (options.password ?? DEFAULT_DISPOSABLE_USER_PASSWORD),
    firstName: options.firstName ?? faker.person.firstName(),
    lastName: options.lastName ?? faker.person.lastName(),
    email: options.email ?? `${username}@example.test`,
    phoneNumber:
      options.phoneNumber ?? `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`,
  };
  const created = await apiRequest<{ id: string }>("/api/v1/users/", {
    body: {
      username: user.username,
      password: user.password || undefined,
      first_name: user.firstName,
      last_name: user.lastName,
      email: user.email,
      phone_number: user.phoneNumber,
      gender: options.gender ?? "non_binary",
      geo_organization: options.geoOrganizationId,
      is_service_account: options.isServiceAccount ?? false,
      role_orgs: options.roleOrgs ?? [],
    },
  });
  return { id: created.id, ...user };
}

/** A disposable user holding one role in one organization. */
export interface RoleUser extends ApiUser {
  role: RoleRef;
  /** The organization the role was granted in. */
  organizationId: string;
  /** Set when the role is in a facility organization. */
  facilityId?: string;
}

type RoleChoice =
  | {
      /** A role name ("Doctor", "Nurse", "Pharmacist", …) or a {@link RoleRef}. */
      role: RoleInput;
      permissions?: never;
      customRoleName?: never;
    }
  | {
      /** Creates a custom role with exactly these permission slugs. */
      permissions: string[];
      /** Name of the custom role. Defaults to a unique one. */
      customRoleName?: string;
      role?: never;
    };

type RolePlacement =
  | {
      /** Defaults to the fixture facility. */
      facilityId?: string;
      /** A department of the facility. Defaults to its root ("Administration"). */
      facilityOrganizationId?: string;
      governmentOrganizationId?: never;
    }
  | {
      /** Grants the role in this government organization instead. */
      governmentOrganizationId: string;
      facilityId?: never;
      facilityOrganizationId?: never;
    };

export type CreateRoleUserOptions = RoleChoice &
  RolePlacement &
  Omit<CreateUserOptions, "isServiceAccount">;

/**
 * Creates a disposable user with one role: by default in the fixture
 * facility's root organization ("Administration"), or in a department, or in
 * a government organization. With `permissions`, it first creates a custom
 * role with exactly those permissions.
 *
 * ```ts
 * const pharmacist = await createRoleUser({ role: "Pharmacist" });
 * const { context, page } = await newSignedInPage(browser, pharmacist);
 * ```
 */
export async function createRoleUser(
  options: CreateRoleUserOptions,
): Promise<RoleUser> {
  const { governmentOrganizationId } = options;
  const context: RoleContext = governmentOrganizationId
    ? "GOVT_ORG"
    : "FACILITY";
  const role =
    options.permissions !== undefined
      ? await createCustomRole({
          permissions: options.permissions,
          name: options.customRoleName,
          contexts: [context],
        })
      : await resolveRole(options.role, context);
  const user = await createUserViaApi({
    usernamePrefix: `e2e-${role.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    ...options,
  });

  if (governmentOrganizationId) {
    await setOrganizationRole({
      userId: user.id,
      role,
      organizationId: governmentOrganizationId,
    });
    return { ...user, role, organizationId: governmentOrganizationId };
  }
  const facilityId = options.facilityId ?? getFacilityId();
  const organizationId =
    options.facilityOrganizationId ??
    (await facilityRootOrganizationId(facilityId));
  await setFacilityOrganizationRole({
    userId: user.id,
    role,
    facilityId,
    organizationId,
  });
  return { ...user, role, organizationId, facilityId };
}

// ---------------------------------------------------------------------------
// Signing in
// ---------------------------------------------------------------------------

/** Tokens of a signed-in user, and headers to call the API as that user. */
export interface ApiSession {
  access: string;
  refresh: string;
  headers: Record<string, string>;
}

/** The signed-in user, as `/api/v1/users/getcurrentuser/` returns it. */
export interface CurrentUser {
  id: string;
  username: string;
  is_superuser: boolean;
  is_service_account: boolean;
  facilities: { id: string; name: string }[];
  organizations: { id: string; name: string }[];
  permissions: string[];
}

function sessionFrom(tokens: { access: string; refresh: string }): ApiSession {
  return {
    access: tokens.access,
    refresh: tokens.refresh,
    headers: {
      Authorization: `Bearer ${tokens.access}`,
      "Content-Type": "application/json",
    },
  };
}

/** Signs in through the login API, without a browser. */
export async function apiLogin(user: Credentials): Promise<ApiSession> {
  const tokens = await apiRequest<{ access: string; refresh: string }>(
    "/api/v1/auth/login/",
    {
      body: { username: user.username, password: user.password },
      headers: { "Content-Type": "application/json" },
    },
  );
  return sessionFrom(tokens);
}

/** The app's origin: the running test's `baseURL`, else the config's default. */
function appOrigin(): string {
  let baseURL: string | undefined;
  try {
    baseURL = test.info().project.use.baseURL;
  } catch {
    // Called outside a test.
  }
  return new URL(
    baseURL ?? `http://localhost:${process.env.PLAYWRIGHT_PORT || 4000}`,
  ).origin;
}

/**
 * Signs in through the login API and returns a storage state with the
 * tokens in localStorage, where the app keeps them. Faster than the login
 * page. `baseURL` defaults to the running test's.
 */
export async function apiStorageState(
  user: Credentials,
  baseURL?: string,
): Promise<StorageState> {
  const { access, refresh } = await apiLogin(user);
  return {
    cookies: [],
    origins: [
      {
        origin: baseURL ? new URL(baseURL).origin : appOrigin(),
        localStorage: [
          { name: "care_access_token", value: access },
          { name: "care_refresh_token", value: refresh },
        ],
      },
    ],
  };
}

/**
 * Signs in through the login page on an open, signed-out page. Returns the
 * session and the signed-in user, read from the app's own requests.
 */
export async function signInOnPage(
  page: Page,
  user: Credentials,
): Promise<ApiSession & { identity: CurrentUser }> {
  await page.goto("/login");
  await page.getByRole("textbox", { name: /username/i }).fill(user.username);
  await page.getByLabel(/^password$/i).fill(user.password);
  const loginResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/auth/login/" &&
      response.request().method() === "POST",
  );
  const identityResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/users/getcurrentuser/",
  );
  await page.getByRole("button", { name: /^sign in$/i }).click();
  const login = await loginResponse;
  expect(login.ok(), "login response").toBeTruthy();
  const tokens = (await login.json()) as { access: string; refresh: string };
  const identity = await identityResponse;
  expect(identity.ok(), "current user response").toBeTruthy();
  return {
    ...sessionFrom(tokens),
    identity: (await identity.json()) as CurrentUser,
  };
}

export interface SignedInContextOptions extends BrowserContextOptions {
  /** "api" (default) stores tokens from the login API; "ui" signs in on the login page. */
  via?: "api" | "ui";
}

/**
 * Opens a new browser context signed in as `user`. Other options go to
 * `browser.newContext()` (e.g. `timezoneId`, `viewport`). Close it when done.
 */
export async function newSignedInContext(
  browser: Browser,
  user: Credentials,
  { via = "api", ...contextOptions }: SignedInContextOptions = {},
): Promise<BrowserContext> {
  const storageState =
    via === "ui"
      ? await signIn(browser, user)
      : await apiStorageState(user, contextOptions.baseURL);
  return browser.newContext({ ...contextOptions, storageState });
}

/** {@link newSignedInContext} plus a page in it. Close the context when done. */
export async function newSignedInPage(
  browser: Browser,
  user: Credentials,
  options: SignedInContextOptions = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await newSignedInContext(browser, user, options);
  return { context, page: await context.newPage() };
}
