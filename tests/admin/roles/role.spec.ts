import { faker } from "@faker-js/faker";
import { expect, Page, test } from "@playwright/test";
import { permissions } from "tests/admin/roles/permissions";
import { getFieldErrorMessage } from "tests/helper/error";
import {
  createArea,
  deleteOrganizationIfPresent,
  startLinkUser,
} from "tests/helper/governmentOrganization";
import { escapeRegExp } from "tests/helper/patientForm";
import { deleteRoles, deleteRolesNamed } from "tests/helper/rbac";
import {
  apiRequest,
  createCustomRole,
  createUserViaApi,
  facilityRootOrganizationId,
  rolePermissionSlugs,
} from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const ROLE_CONTEXTS = ["Facility", "Government Organization", "Responsibility"];
/**
 * Creates a role with exactly these contexts. Other specs count the roles
 * of government organizations and responsibilities, so the default is the
 * Facility context only; tests delete the roles they create.
 */
async function createRole(
  page: Page,
  roleName: string,
  description?: string,
  permissions?: string[],
  contexts: string[] = ["Facility"],
) {
  await page.getByRole("button", { name: /Add Role/i }).click();
  await page.getByPlaceholder("Enter role name").fill(roleName);
  if (description) {
    await page.getByPlaceholder("Enter role description").fill(description);
  }
  await page
    .getByRole("button", { name: "Select All" })
    .waitFor({ state: "visible" });

  for (const context of ROLE_CONTEXTS) {
    await page
      .getByRole("checkbox", { name: context, exact: true })
      .setChecked(contexts.includes(context));
  }

  if (permissions) {
    for (const permission of permissions) {
      await page.getByPlaceholder("Search permissions").fill(permission);
      await page
        .getByRole("button", { name: "Select All" })
        .waitFor({ state: "visible" });
      await page.getByLabel(permission).first().check();
    }
  } else {
    // select all permissions
    await page.getByRole("button", { name: "Select All" }).click();
  }

  await page.getByRole("button", { name: /Create Role/i }).click();

  // verify toast message
  await expectToast(page, "Role created successfully");
  await page.getByRole("button", { name: "Close toast" }).click();
}

test.describe("Admin Roles Management", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/admin/rbac/roles");
  });

  /** The names of the roles the test created, deleted after it. */
  let createdRoles: string[] = [];

  test.afterEach(async () => {
    await deleteRolesNamed(createdRoles);
    createdRoles = [];
  });

  test("should show validation error when creating role without required fields", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /Add Role/i }).click();
    await page.getByRole("button", { name: /Create Role/i }).click();
    // verify form validations
    await expect(
      getFieldErrorMessage(page.getByPlaceholder("Enter role name")),
    ).toContainText("This field is required");
    const permissionsError = page
      .locator('[data-slot="form-item"]')
      .filter({ has: page.getByText("Permissions") })
      .locator('[data-slot="form-message"]');
    await permissionsError.scrollIntoViewIfNeeded();
    await expect(permissionsError).toContainText(
      "At least one permission is required",
    );
  });

  test("creates a role with all permissions and verifies assigned permissions", async ({
    page,
  }) => {
    const roleName = `${faker.person.jobTitle()} ${faker.string.alphanumeric(8)}`;
    const description = faker.lorem.sentence();
    const randomPermissions = faker.helpers.arrayElements(permissions, 5);
    createdRoles.push(roleName);
    await createRole(page, roleName, description);

    // verify role in the list
    await page.getByRole("textbox", { name: /Search Roles/i }).fill(roleName);
    await expect(page.getByRole("heading", { name: roleName })).toBeVisible();

    // verify five random permissions are checked
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await page.getByRole("menuitem", { name: /Edit/i }).click();
    for (const permission of randomPermissions) {
      await page.getByPlaceholder("Search permissions").fill(permission);
      await page
        .getByRole("button", { name: "Select All" })
        .waitFor({ state: "visible" });
      await expect(page.getByLabel(permission).first()).toBeChecked();
    }
  });

  test("updates an existing role by removing a permission and verifies the change", async ({
    page,
  }) => {
    const roleName = `${faker.person.jobTitle()} ${faker.string.alphanumeric(8)}`;
    const description = faker.lorem.sentence();
    const uncheckedPermission = faker.helpers.arrayElement(permissions);
    const updatedRoleName = `${roleName} - updated`;
    createdRoles.push(roleName, updatedRoleName);
    await createRole(page, roleName, description);

    // edit role name
    await page.getByRole("textbox", { name: /Search Roles/i }).fill(roleName);
    await page
      .getByRole("button", { name: "Actions", exact: true })
      .first()
      .click();
    await page.getByRole("menuitem", { name: /Edit/i }).click();
    await page.getByPlaceholder("Enter role name").fill(updatedRoleName);

    await page.getByPlaceholder("Search permissions").fill(uncheckedPermission);
    await page
      .getByRole("button", { name: "Select All" })
      .waitFor({ state: "visible" });
    await page.getByLabel(uncheckedPermission).first().uncheck();

    await page.getByRole("button", { name: /Update Role/i }).click();

    // verify toast message
    await expectToast(page, "Role updated successfully");

    // verify in the list
    await page
      .getByRole("textbox", { name: /Search Roles/i })
      .fill(updatedRoleName);
    await expect(
      page.getByRole("heading", { name: updatedRoleName }),
    ).toBeVisible();

    // verify unchecked permission
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await page.getByRole("menuitem", { name: /Edit/i }).click();
    await page.getByPlaceholder("Search permissions").fill(uncheckedPermission);
    await page
      .getByRole("button", { name: "Select All" })
      .waitFor({ state: "visible" });
    await expect(
      page.getByLabel(uncheckedPermission).first(),
    ).not.toBeChecked();
  });

  test("clones an existing role and verifies newly added permissions", async ({
    page,
  }) => {
    const roleName = `${faker.person.jobTitle()} ${faker.string.alphanumeric(8)}`;
    const description = faker.lorem.sentence();
    const randomPermissions = faker.helpers.arrayElements(permissions, 3);
    const clonedRoleName = `${roleName} (Copy)`;
    createdRoles.push(roleName, clonedRoleName);
    await createRole(page, roleName, description, randomPermissions);

    await page.getByRole("textbox", { name: /Search Roles/i }).fill(roleName);
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await page.getByRole("menuitem", { name: /Clone/i }).click();
    await page.getByRole("button", { name: /Create Role/i }).click();

    // verify toast message
    await expectToast(page, "Role created successfully");

    // verify cloned role in the list
    await page
      .getByRole("textbox", { name: /Search Roles/i })
      .fill(clonedRoleName);
    await expect(
      page.getByRole("heading", { name: clonedRoleName }),
    ).toBeVisible();

    // verify three random permissions are checked
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await page.getByRole("menuitem", { name: /Edit/i }).click();
    for (const permission of randomPermissions) {
      await page.getByPlaceholder("Search permissions").fill(permission);
      await page
        .getByRole("button", { name: "Select All" })
        .waitFor({ state: "visible" });
      await expect(page.getByLabel(permission).first()).toBeChecked();
    }
  });
});

// Flows: "Create a role" and "Edit or clone a role". Roles these tests create
// get only the Facility context, and are deleted afterwards: government
// organization and responsibility role lists are counted by other specs.

const PICKED_PERMISSIONS = [
  "Can View Organizations",
  "Can Read Tag Config",
  "Can Manage Facility Organizations",
];

/** The card of the role with exactly this name. */
function roleCard(page: Page, name: string) {
  // The innermost element with both the name and the "N permissions" footer.
  return page
    .locator("div")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .filter({ hasText: / permissions$/ })
    .last();
}

const roleSheet = (page: Page, title: "Add Role" | "Edit Role") =>
  page.getByRole("dialog", { name: title });

const contextCheckbox = (page: Page, context: string) =>
  page.getByRole("checkbox", { name: context, exact: true });

async function searchRoles(page: Page, text: string) {
  await page.getByRole("textbox", { name: "Search Roles" }).fill(text);
}

async function openRoleActions(page: Page, name: string) {
  await roleCard(page, name)
    .getByRole("button", { name: "Actions", exact: true })
    .click();
}

/** Ticks a permission in the open role form, found through its search box. */
async function tickPermission(page: Page, permission: string) {
  await page.getByPlaceholder("Search permissions").fill(permission);
  await page
    .getByRole("checkbox", { name: new RegExp(`^${escapeRegExp(permission)}`) })
    .check();
}

/** Names that differ only in case, for the duplicate-name checks. */
const anyCase = (name: string) => new RegExp(`^${escapeRegExp(name)}$`, "i");

test.describe("Custom and system roles", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/admin/rbac/roles");
    await expect(page.getByRole("heading", { name: "Roles" })).toBeVisible();
  });

  test("rejects a role without a context, and a name another role has in a different case", async ({
    page,
  }) => {
    const existing = await createCustomRole({
      permissions: ["can_view_organization"],
      contexts: ["FACILITY"],
    });
    const name = `E2E Role ${faker.string.alphanumeric(8)}`;
    const rolePosts: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/v1/role/"
      ) {
        rolePosts.push(request.url());
      }
    });
    try {
      await page.getByRole("button", { name: "Add Role" }).click();
      const sheet = roleSheet(page, "Add Role");
      await expect(
        sheet.getByText("Create a new custom role with specific permissions"),
      ).toBeVisible();

      await test.step("A new role starts with Facility and Government Organization", async () => {
        await expect(contextCheckbox(page, "Facility")).toBeChecked();
        await expect(
          contextCheckbox(page, "Government Organization"),
        ).toBeChecked();
        await expect(contextCheckbox(page, "Responsibility")).not.toBeChecked();
        await expect(
          sheet.getByText("0 Selected", { exact: true }),
        ).toBeVisible();
      });

      await test.step("Without a context the form is refused", async () => {
        await sheet.getByPlaceholder("Enter role name").fill(name);
        await contextCheckbox(page, "Facility").uncheck();
        await contextCheckbox(page, "Government Organization").uncheck();
        await tickPermission(page, PICKED_PERMISSIONS[0]);
        await expect(
          sheet.getByText("1 Selected", { exact: true }),
        ).toBeVisible();
        await sheet.getByRole("button", { name: "Create Role" }).click();
        await expect(
          sheet.getByText("Select at least one context", { exact: true }),
        ).toBeVisible();
        expect(rolePosts).toHaveLength(0);
      });

      await test.step("A name that differs only in case is refused", async () => {
        await sheet
          .getByPlaceholder("Enter role name")
          .fill(existing.name.toUpperCase());
        await contextCheckbox(page, "Facility").check();
        await sheet.getByRole("button", { name: "Create Role" }).click();
        await expectToast(page, "Role with this name already exists");
        await expect(sheet).toBeVisible();
        await sheet.getByRole("button", { name: "Cancel" }).click();
        await expect(sheet).toBeHidden();
      });

      await test.step("Only the first role has the name", async () => {
        await searchRoles(page, existing.name);
        await expect(roleCard(page, existing.name)).toBeVisible();
        await expect(
          page.getByRole("heading", { name: anyCase(existing.name) }),
        ).toHaveCount(1);
        await searchRoles(page, name);
        await expect(page.getByText("No roles found")).toBeVisible();
      });
    } finally {
      await deleteRoles([existing.id]);
      await deleteRolesNamed([existing.name, name]);
    }
  });

  test("creates a role whose card shows its description, context and permission count; Cancel discards", async ({
    page,
  }) => {
    const name = `E2E Role ${faker.string.alphanumeric(8)}`;
    const description = `E2E: ${faker.lorem.words(4)}.`;
    const { count: permissionCount } = await apiRequest<{ count: number }>(
      "/api/v1/permission/?limit=1",
    );
    try {
      await test.step("Cancel creates nothing", async () => {
        await page.getByRole("button", { name: "Add Role" }).click();
        const sheet = roleSheet(page, "Add Role");
        await sheet.getByPlaceholder("Enter role name").fill(name);
        await sheet.getByRole("button", { name: "Cancel" }).click();
        await expect(sheet).toBeHidden();
        await searchRoles(page, name);
        await expect(page.getByText("No roles found")).toBeVisible();
        await expect(page.getByText("Adjust role filters")).toBeVisible();
      });

      const sheet = roleSheet(page, "Add Role");

      await test.step("Fill the name, description and Facility context", async () => {
        await page.getByRole("button", { name: "Add Role" }).click();
        await sheet.getByPlaceholder("Enter role name").fill(name);
        await sheet
          .getByPlaceholder("Enter role description")
          .fill(description);
        await contextCheckbox(page, "Government Organization").uncheck();
        await expect(contextCheckbox(page, "Facility")).toBeChecked();
      });

      await test.step("Select All, Clear and the permission search", async () => {
        await sheet.getByRole("button", { name: "Select All" }).click();
        await expect(
          sheet.getByText(`${permissionCount} Selected`, { exact: true }),
        ).toBeVisible();
        await sheet.getByRole("button", { name: "Clear" }).click();
        await expect(
          sheet.getByText("0 Selected", { exact: true }),
        ).toBeVisible();

        await page
          .getByPlaceholder("Search permissions")
          .fill(`zz${faker.string.alpha(10)}`);
        await expect(
          sheet.getByText("No permissions match your search"),
        ).toBeVisible();

        for (const permission of PICKED_PERMISSIONS) {
          await tickPermission(page, permission);
        }
        await expect(
          sheet.getByText("3 Selected", { exact: true }),
        ).toBeVisible();
      });

      await test.step("Create the role", async () => {
        await sheet.getByRole("button", { name: "Create Role" }).click();
        await expectToast(page, "Role created successfully");
        await expect(sheet).toBeHidden();
      });

      await test.step("The card shows the role, and survives a reload", async () => {
        await searchRoles(page, name);
        await page.reload();
        const card = roleCard(page, name);
        await expect(card.getByText(description)).toBeVisible();
        await expect(card.getByText("Facility", { exact: true })).toBeVisible();
        await expect(
          card.getByText("Government Organization", { exact: true }),
        ).toHaveCount(0);
        await expect(
          card.getByText("Responsibility", { exact: true }),
        ).toHaveCount(0);
        await expect(
          card.getByText("3 permissions", { exact: true }),
        ).toBeVisible();
        await expect(card.getByText("System", { exact: true })).toHaveCount(0);

        await openRoleActions(page, name);
        await expect(page.getByRole("menuitem")).toHaveText(["Edit", "Clone"]);
        await page.keyboard.press("Escape");
      });
    } finally {
      await deleteRolesNamed([name]);
    }
  });

  test("system roles can only be cloned, and the clone leaves the original unchanged", async ({
    page,
  }) => {
    const permissionCount = (await rolePermissionSlugs("Nurse")).length;
    const cloneName = `E2E Clone ${faker.string.alphanumeric(8)}`;
    try {
      await searchRoles(page, "Nurse");
      const original = roleCard(page, "Nurse");

      await test.step("Nurse is a system role with only Clone", async () => {
        await expect(
          original.getByText("System", { exact: true }),
        ).toBeVisible();
        await expect(
          original.getByText(`${permissionCount} permissions`, { exact: true }),
        ).toBeVisible();
        await openRoleActions(page, "Nurse");
        await expect(page.getByRole("menuitem")).toHaveText(["Clone"]);
        await page.getByRole("menuitem", { name: "Clone" }).click();
      });

      const sheet = roleSheet(page, "Add Role");

      await test.step("Clone copies the name, contexts and permissions", async () => {
        await expect(sheet.getByPlaceholder("Enter role name")).toHaveValue(
          "Nurse (Copy)",
        );
        await expect(contextCheckbox(page, "Facility")).toBeChecked();
        await expect(
          contextCheckbox(page, "Government Organization"),
        ).toBeChecked();
        await expect(
          sheet.getByText(`${permissionCount} Selected`, { exact: true }),
        ).toBeVisible();
      });

      await test.step("Rename and create the clone", async () => {
        await sheet.getByPlaceholder("Enter role name").fill(cloneName);
        await contextCheckbox(page, "Government Organization").uncheck();
        await sheet.getByRole("button", { name: "Create Role" }).click();
        await expectToast(page, "Role created successfully");
        await expect(sheet).toBeHidden();
      });

      await test.step("The clone is an editable custom role", async () => {
        await searchRoles(page, cloneName);
        const clone = roleCard(page, cloneName);
        await expect(clone.getByText("System", { exact: true })).toHaveCount(0);
        await expect(
          clone.getByText(`${permissionCount} permissions`, { exact: true }),
        ).toBeVisible();
        await openRoleActions(page, cloneName);
        await expect(page.getByRole("menuitem")).toHaveText(["Edit", "Clone"]);
        await page.keyboard.press("Escape");
      });

      await test.step("The original has not changed", async () => {
        await searchRoles(page, "Nurse");
        await expect(
          original.getByText("System", { exact: true }),
        ).toBeVisible();
        await expect(
          original.getByText(`${permissionCount} permissions`, { exact: true }),
        ).toBeVisible();
        await expect(
          original.getByText("Government Organization", { exact: true }),
        ).toBeVisible();
      });
    } finally {
      await deleteRolesNamed([cloneName]);
    }
  });

  test("refuses an edit or a second clone that reuses a role name", async ({
    page,
  }) => {
    const first = await createCustomRole({
      permissions: ["can_view_organization", "can_list_organization_users"],
      contexts: ["FACILITY"],
    });
    const second = await createCustomRole({
      permissions: ["can_view_organization"],
      contexts: ["FACILITY"],
    });
    const copyName = `${first.name} (Copy)`;
    try {
      await test.step("Renaming to another role's name is refused", async () => {
        await searchRoles(page, first.name);
        await openRoleActions(page, first.name);
        await page.getByRole("menuitem", { name: "Edit" }).click();
        const sheet = roleSheet(page, "Edit Role");
        await expect(
          sheet.getByText("Update role name, contexts, and permissions"),
        ).toBeVisible();
        const nameInput = sheet.getByPlaceholder("Enter role name");
        await expect(nameInput).toHaveValue(first.name);
        const update = sheet.getByRole("button", { name: "Update Role" });
        await expect(update).toBeDisabled();

        await nameInput.fill(second.name.toLowerCase());
        await expect(update).toBeEnabled();
        await update.click();
        await expectToast(page, "Role with this name already exists");
        await expect(sheet).toBeVisible();
        await sheet.getByRole("button", { name: "Cancel" }).click();
        await expect(sheet).toBeHidden();

        await expect(roleCard(page, first.name)).toBeVisible();
        await searchRoles(page, second.name);
        await expect(
          page.getByRole("heading", { name: anyCase(second.name) }),
        ).toHaveCount(1);
      });

      await test.step("The first clone keeps the (Copy) name", async () => {
        await searchRoles(page, first.name);
        await openRoleActions(page, first.name);
        await page.getByRole("menuitem", { name: "Clone" }).click();
        const sheet = roleSheet(page, "Add Role");
        await expect(sheet.getByPlaceholder("Enter role name")).toHaveValue(
          copyName,
        );
        await sheet.getByRole("button", { name: "Create Role" }).click();
        await expectAndDismissToast(page, "Role created successfully");
        await expect(sheet).toBeHidden();
        await expect(roleCard(page, copyName)).toBeVisible();
      });

      await test.step("A second clone with the same name is refused", async () => {
        await openRoleActions(page, first.name);
        await page.getByRole("menuitem", { name: "Clone" }).click();
        const sheet = roleSheet(page, "Add Role");
        await expect(sheet.getByPlaceholder("Enter role name")).toHaveValue(
          copyName,
        );
        await sheet.getByRole("button", { name: "Create Role" }).click();
        await expectToast(page, "Role with this name already exists");
        await sheet.getByRole("button", { name: "Cancel" }).click();
        await expect(sheet).toBeHidden();
        await expect(
          page.getByRole("heading", { name: copyName, exact: true }),
        ).toHaveCount(1);
      });
    } finally {
      await deleteRoles([first.id, second.id]);
      await deleteRolesNamed([copyName]);
    }
  });

  test("lists 15 roles a page, newest first", async ({ page }) => {
    const newest = await createCustomRole({
      permissions: ["can_view_organization"],
      contexts: ["FACILITY"],
    });
    interface RolePage {
      count: number;
      results: { id: string; name: string }[];
    }
    const rolePageResponse = (offset: number) =>
      page.waitForResponse((candidate) => {
        const url = new URL(candidate.url());
        return (
          url.pathname === "/api/v1/role/" &&
          url.searchParams.get("limit") === "15" &&
          url.searchParams.get("offset") === String(offset)
        );
      });
    try {
      // Listen only once the reload has replaced the page: the list request of
      // the page beforeEach opened can still be running, and its body is gone
      // after the reload.
      await page.reload({ waitUntil: "commit" });
      const response = rolePageResponse(0);
      const { count, results } = (await (await response).json()) as RolePage;
      expect(results).toHaveLength(Math.min(15, count));
      await expect(page.getByRole("heading", { level: 3 })).toHaveText(
        results.map((role) => role.name),
      );
      await expect(
        page.getByRole("button", { name: "Go to page 2" }),
      ).toHaveCount(count > 15 ? 1 : 0);

      // Roles other specs add meanwhile can push the new one to a later page,
      // so page to it.
      let loaded: RolePage = { count, results };
      const seen = [...results];
      for (let pageNumber = 1; ; pageNumber++) {
        if (loaded.results.some((role) => role.id === newest.id)) break;
        expect(loaded.count, "the new role is listed").toBeGreaterThan(
          pageNumber * 15,
        );
        const next = rolePageResponse(pageNumber * 15);
        await page
          .getByRole("button", { name: `Go to page ${pageNumber + 1}` })
          .click();
        loaded = (await (await next).json()) as RolePage;
        seen.push(...loaded.results);
      }
      // The new role comes before every system role (the oldest roles).
      const listedBefore = seen
        .slice(
          0,
          seen.findIndex((role) => role.id === newest.id),
        )
        .map((role) => role.name);
      for (const systemRole of ["Doctor", "Nurse", "Staff", "Admin"]) {
        expect(listedBefore).not.toContain(systemRole);
      }
    } finally {
      await deleteRoles([newest.id]);
    }
  });

  test("filters roles by context and shows the empty state", async ({
    page,
  }) => {
    const heading = (name: string) =>
      page.getByRole("heading", { name, exact: true });
    // "Admin" matches the system roles Admin (Responsibility), Facility Admin
    // (Facility) and Administrator (Facility, Government Organization).
    await searchRoles(page, "Admin");

    await test.step("All", async () => {
      await expect(heading("Admin")).toBeVisible();
      await expect(heading("Facility Admin")).toBeVisible();
      await expect(heading("Administrator")).toBeVisible();
    });

    await test.step("Facility", async () => {
      await page.getByRole("button", { name: "Facility", exact: true }).click();
      await expect(heading("Admin")).toHaveCount(0);
      await expect(heading("Facility Admin")).toBeVisible();
      await expect(heading("Administrator")).toBeVisible();
    });

    await test.step("Government Organization", async () => {
      await page
        .getByRole("button", { name: "Government Organization", exact: true })
        .click();
      await expect(heading("Facility Admin")).toHaveCount(0);
      await expect(heading("Admin")).toHaveCount(0);
      await expect(heading("Administrator")).toBeVisible();
    });

    await test.step("Responsibility", async () => {
      await page
        .getByRole("button", { name: "Responsibility", exact: true })
        .click();
      await expect(heading("Administrator")).toHaveCount(0);
      await expect(heading("Facility Admin")).toHaveCount(0);
      await expect(roleCard(page, "Admin")).toBeVisible();
      await expect(
        roleCard(page, "Admin").getByText("Responsibility", { exact: true }),
      ).toBeVisible();
    });

    await test.step("No match shows the empty state", async () => {
      await page.getByRole("button", { name: "All", exact: true }).click();
      await searchRoles(page, `zz${faker.string.alpha(10)}`);
      await expect(page.getByText("No roles found")).toBeVisible();
      await expect(page.getByText("Adjust role filters")).toBeVisible();
    });
  });

  test("offers a Facility-only role in department role lists but not in government organizations", async ({
    page,
  }) => {
    const role = await createCustomRole({
      permissions: ["can_view_organization"],
      contexts: ["FACILITY"],
    });
    const area = await createArea();
    const person = await createUserViaApi();
    const facilityId = getFacilityId();
    const rootDepartmentId = await facilityRootOrganizationId(facilityId);
    const roleSearch = page.getByRole("combobox", { name: "Search Roles" });
    try {
      await test.step("A government organization does not offer it", async () => {
        await page.goto(`/organization/${area.id}/users`);
        const { sheet } = await startLinkUser(page, person.username);
        await sheet
          .getByRole("combobox")
          .filter({ hasText: "Select Role" })
          .click();
        await roleSearch.fill("Doctor");
        await expect(
          page.getByRole("option", { name: /^Doctor\b/ }),
        ).toBeVisible();
        await roleSearch.fill(role.name);
        await expect(page.getByText("No roles found")).toBeVisible();
        await expect(
          page.getByRole("option", { name: new RegExp(`^${role.name}`) }),
        ).toHaveCount(0);
      });

      await test.step("A department offers it", async () => {
        await page.goto(
          `/facility/${facilityId}/settings/departments/${rootDepartmentId}/users`,
        );
        await page.getByRole("button", { name: "Link User" }).click();
        const sheet = page.getByRole("dialog", {
          name: "Link User to Facility",
        });
        await sheet
          .getByRole("combobox")
          .filter({ hasText: "Search for a user" })
          .click();
        await page
          .getByRole("combobox", { name: "Search", exact: true })
          .fill(person.username);
        await page
          .getByRole("option", { name: new RegExp(`${person.username}$`) })
          .click();
        await sheet
          .getByRole("combobox")
          .filter({ hasText: "Select Role" })
          .click();
        await roleSearch.fill(role.name);
        await expect(
          page.getByRole("option", { name: new RegExp(`^${role.name}`) }),
        ).toBeVisible();
      });
    } finally {
      await deleteRoles([role.id]);
      await deleteOrganizationIfPresent(area.id);
    }
  });
});
