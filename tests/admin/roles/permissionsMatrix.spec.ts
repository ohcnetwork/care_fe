import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { deleteRoles } from "tests/helper/rbac";
import { apiRequest, createCustomRole } from "tests/helper/roleUser";

// Flow: "View the permissions matrix" (/admin/rbac/permissions). Each column
// is a role (15 a page, newest first); each row is a permission held by at
// least one role on the page.

interface RolePage {
  count: number;
  results: {
    id: string;
    name: string;
    permissions: { slug: string; name: string }[];
  }[];
}

const MATRIX_PATH = "/admin/rbac/permissions";

/** The role list request the matrix sends for the page at `offset`. */
function rolePageResponse(page: Page, offset: number) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === "GET" &&
      url.pathname === "/api/v1/role/" &&
      url.searchParams.get("limit") === "15" &&
      url.searchParams.get("offset") === String(offset)
    );
  });
}

/** The permissions that the roles of a page hold, in first-seen order. */
function heldPermissionNames(roles: RolePage["results"]) {
  const names: string[] = [];
  for (const role of roles) {
    for (const permission of role.permissions) {
      if (!names.includes(permission.name)) names.push(permission.name);
    }
  }
  return names;
}

const bodyRows = (page: Page) =>
  page.getByRole("row").filter({ has: page.getByRole("cell") });

/** The matrix cell of a permission row in the column of a role. */
function matrixCell(page: Page, permission: string, roleColumn: number) {
  return page
    .getByRole("row", { name: permission, exact: true })
    .getByRole("cell")
    .nth(roleColumn);
}

// The check and cross icons have no accessible name
// (src/pages/Admin/Permissions/PermissionsIndex.tsx:93-98), so they are found
// by their colour class.
const checkIcon = (scope: Locator) => scope.locator("svg.text-green-500");
const crossIcon = (scope: Locator) => scope.locator("svg.text-red-500");
const columnCells = (page: Page, roleColumn: number) =>
  page.locator(`tbody tr td:nth-child(${roleColumn + 1})`);

/** Checks the columns and rows against the roles the page loaded. */
async function expectMatrixFor(page: Page, roles: RolePage["results"]) {
  await expect(page.getByRole("columnheader")).toHaveText([
    "Permission",
    ...roles.map((role) => role.name),
  ]);
  await expect(bodyRows(page)).toHaveText(heldPermissionNames(roles));
}

test.describe("Permissions matrix", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("shows a check for each permission a role holds and a cross for the others", async ({
    page,
  }) => {
    const role = await createCustomRole({
      name: `E2E Matrix ${faker.string.alphanumeric(8)}`,
      permissions: ["can_view_organization", "can_list_organization_users"],
      contexts: ["FACILITY"],
    });
    try {
      const response = rolePageResponse(page, 0);
      await page.goto(MATRIX_PATH);
      let loaded = (await (await response).json()) as RolePage;
      await expect(page.getByRole("heading", { name: "Roles" })).toBeVisible();

      // Newest first, 15 a page: roles other specs add meanwhile can push the
      // new one to a later page, so page to it.
      for (let pageNumber = 1; ; pageNumber++) {
        if (loaded.results.some((item) => item.id === role.id)) break;
        expect(loaded.count, "the new role is listed").toBeGreaterThan(
          pageNumber * 15,
        );
        const next = rolePageResponse(page, pageNumber * 15);
        await page
          .getByRole("button", { name: `Go to page ${pageNumber + 1}` })
          .click();
        loaded = (await (await next).json()) as RolePage;
      }
      const roles = loaded.results;

      await test.step("A column per role and a row per permission they hold", async () => {
        await expectMatrixFor(page, roles);
      });

      await test.step("The new role's column marks exactly its two permissions", async () => {
        // Columns: Permission, then the roles, newest first.
        const roleColumn = roles.findIndex((item) => item.id === role.id) + 1;
        for (const permission of [
          "Can View Organizations",
          "Can List Users in an Organizations",
        ]) {
          const cell = matrixCell(page, permission, roleColumn);
          await expect(checkIcon(cell)).toBeVisible();
          await expect(crossIcon(cell)).toHaveCount(0);
        }
        const rowCount = heldPermissionNames(roles).length;
        await expect(checkIcon(columnCells(page, roleColumn))).toHaveCount(2);
        await expect(crossIcon(columnCells(page, roleColumn))).toHaveCount(
          rowCount - 2,
        );
      });

      await test.step("The matrix is read-only", async () => {
        await expect(page.getByRole("textbox")).toHaveCount(0);
        await expect(page.getByRole("checkbox")).toHaveCount(0);
      });
    } finally {
      await deleteRoles([role.id]);
    }
  });

  test("the next page holds older roles, with its own rows", async ({
    page,
  }) => {
    // A second page needs more than 15 roles. Other specs add and delete
    // roles meanwhile, so count only the system roles, which stay. (Newest
    // first: past 100 roles some are not listed, and more fillers are made.)
    const { results: listed } = await apiRequest<{
      results: { is_system: boolean }[];
    }>("/api/v1/role/?limit=100");
    const systemRoles = listed.filter((role) => role.is_system).length;
    const fillers: { id: string; name: string }[] = [];
    for (let index = systemRoles; index < 16; index += 1) {
      fillers.push(
        await createCustomRole({
          name: `E2E Matrix ${faker.string.alphanumeric(8)}`,
          permissions: ["can_view_organization"],
          contexts: ["FACILITY"],
        }),
      );
    }
    // Other specs add and delete roles meanwhile, which shifts the pages
    // between their loads. Serve both pages from one snapshot of the role
    // list (the page's own request, newest first) so they are consistent.
    let snapshot: RolePage | undefined;
    await page.route(
      (url) =>
        url.pathname === "/api/v1/role/" &&
        url.searchParams.get("limit") === "15",
      async (route) => {
        const url = new URL(route.request().url());
        const offset = Number(url.searchParams.get("offset") ?? 0);
        if (!snapshot) {
          url.searchParams.set("limit", "30");
          url.searchParams.set("offset", "0");
          const response = await route.fetch({ url: url.toString() });
          snapshot = (await response.json()) as RolePage;
        }
        await route.fulfill({
          json: {
            ...snapshot,
            results: snapshot.results.slice(offset, offset + 15),
          },
        });
      },
    );
    try {
      const firstResponse = rolePageResponse(page, 0);
      await page.goto(MATRIX_PATH);
      const first = (await (await firstResponse).json()) as RolePage;
      await expectMatrixFor(page, first.results);

      const secondResponse = rolePageResponse(page, 15);
      await page.getByRole("button", { name: "Go to page 2" }).click();
      const second = (await (await secondResponse).json()) as RolePage;
      await expect(page).toHaveURL(/[?&]page=2(&|$)/);

      await test.step("Page 2 lists the next, older roles and their permissions", async () => {
        await expectMatrixFor(page, second.results);
        const ids = (roles: RolePage["results"]) =>
          roles.map((role) => role.id);
        expect(ids(second.results).length).toBeGreaterThan(0);
        // The list is newest first, so the roles after the first 15 are the
        // older ones, and none of page 1's.
        expect(ids(second.results)).toEqual(
          ids(snapshot!.results.slice(15, 30)),
        );
        expect(
          ids(second.results).filter((id) => ids(first.results).includes(id)),
        ).toEqual([]);
      });
    } finally {
      await page.unrouteAll({ behavior: "wait" });
      await deleteRoles(fillers.map((item) => item.id));
    }
  });
});

test.describe("Admin access control", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("RBAC and organization admin pages are not found for a non-superuser", async ({
    page,
  }) => {
    const { results } = await apiRequest<{ results: { id: string }[] }>(
      "/api/v1/organization/?org_type=govt&parent=&limit=1",
    );
    for (const path of [
      "/admin/rbac/roles",
      "/admin/rbac/permissions",
      "/admin/organizations/govt",
      `/admin/organizations/govt/${results[0].id}`,
      "/admin/organizations/role",
      "/admin/organizations/product_supplier",
    ]) {
      await test.step(path, async () => {
        await page.goto(path);
        await expect(
          page.getByRole("heading", { name: "Page Not Found" }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Add Role" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Add Organization" }),
        ).toHaveCount(0);
      });
    }
  });
});
