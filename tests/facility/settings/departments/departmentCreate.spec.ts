import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createDepartment } from "tests/helper/facilitySeed";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { departmentRow, departmentsUrl } from "./departmentPage";

/** A readable department name that no other test (or re-run) uses. */
const uniqueName = (prefix = "") =>
  `${prefix}${faker.word.words(2)} ${faker.string.alphanumeric(6)}`;

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Department/Team Creation", () => {
  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    await page.goto(`/facility/${facilityId}/settings/departments`);
  });

  async function openCreateOrganizationForm(page: Page) {
    await page
      .getByRole("button", { name: "Add Department/Team" })
      .first()
      .click();
  }

  async function fillOrganizationForm(
    page: Page,
    options: {
      name?: string;
      type?: "Department" | "Team";
      description?: string;
    },
  ) {
    if (options.name) {
      await page
        .getByRole("textbox", { name: "Name" })
        .pressSequentially(options.name);
    }

    if (options.type) {
      await page.getByRole("combobox", { name: "Type" }).click();
      await page.getByRole("option", { name: options.type }).first().click();
    }

    if (options.description) {
      await page
        .getByRole("textbox", { name: "Description" })
        .fill(options.description);
    }
  }

  async function submitOrganizationForm(page: Page) {
    await page.getByRole("button", { name: "Create Organization" }).click();
  }

  async function verifyOrganizationCreated(page: Page) {
    await expect(
      page
        .locator("li[data-sonner-toast]")
        .getByText("Organization created successfully"),
    ).toBeVisible({ timeout: 10000 });
  }

  async function createOrganization(
    page: Page,
    name: string,
    type: "Department" | "Team",
    description: string,
  ) {
    await openCreateOrganizationForm(page);
    await fillOrganizationForm(page, { name, type, description });
    await submitOrganizationForm(page);
    await verifyOrganizationCreated(page);
  }

  async function searchDepartment(page: Page, departmentName: string) {
    await page
      .getByRole("textbox", { name: "Search by department/team name" })
      .fill(departmentName);
  }

  async function searchAndOpenDepartment(page: Page, departmentName: string) {
    await searchDepartment(page, departmentName);
    await departmentRow(page, departmentName).click();
  }

  /**
   * After creating a child from its parent's page, the parent's
   * Departments/Teams tab lists it (also after a reload, and when searched),
   * the top-level list does not, and its page sits below the parent.
   */
  async function verifyChildListedUnderParent(
    page: Page,
    parentName: string,
    childName: string,
    type: "Department" | "Team",
  ) {
    const childRow = departmentRow(page, childName);
    await expect(childRow.getByRole("cell").nth(1)).toHaveText(type);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: parentName, exact: true }),
    ).toBeVisible();
    await searchDepartment(page, childName);
    await expect(childRow).toBeVisible();
    await searchDepartment(page, faker.string.uuid());
    await expect(childRow).toBeHidden();

    await searchDepartment(page, childName);
    await childRow.click();
    await expect(
      page.getByRole("heading", { name: childName, exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: parentName, exact: true }),
    ).toBeVisible();

    await page.goto(`/facility/${facilityId}/settings/departments`);
    await searchDepartment(page, childName);
    await expect(page.getByText("No Departments or Teams found")).toBeVisible();
  }

  test("Create a new department", async ({ page }) => {
    const departmentName = uniqueName();
    const description = faker.lorem.sentence();

    await createOrganization(page, departmentName, "Department", description);

    // Verify the department is created and visible in the list
    await searchAndOpenDepartment(page, departmentName);

    // Verify the department details are displayed
    await expect(
      page.getByRole("heading", { name: departmentName }),
    ).toBeVisible();
    await expect(
      page.locator('[data-slot="badge"]').getByText("Department"),
    ).toBeVisible();
    await expect(page.getByText(description)).toBeVisible();
  });

  test("Create a department and then create a sub-department under it", async ({
    page,
  }) => {
    const departmentName = uniqueName();
    const subDepartmentName = uniqueName("Sub-");
    const description = faker.lorem.sentence();

    await createOrganization(page, departmentName, "Department", description);
    await searchAndOpenDepartment(page, departmentName);
    await createOrganization(
      page,
      subDepartmentName,
      "Department",
      description,
    );
    await verifyChildListedUnderParent(
      page,
      departmentName,
      subDepartmentName,
      "Department",
    );
  });

  test("Create a department and then create a sub-team under it", async ({
    page,
  }) => {
    const departmentName = uniqueName();
    const subTeamName = uniqueName("Team-");
    const description = faker.lorem.sentence();

    await createOrganization(page, departmentName, "Department", description);
    await searchAndOpenDepartment(page, departmentName);
    await createOrganization(page, subTeamName, "Team", description);
    await verifyChildListedUnderParent(
      page,
      departmentName,
      subTeamName,
      "Team",
    );
  });

  test("Create a department with only required name field", async ({
    page,
  }) => {
    const departmentName = uniqueName();

    await openCreateOrganizationForm(page);
    await fillOrganizationForm(page, { name: departmentName });
    await submitOrganizationForm(page);
    await verifyOrganizationCreated(page);

    await searchAndOpenDepartment(page, departmentName);

    await expect(
      page.getByRole("heading", { name: departmentName }),
    ).toBeVisible();
    await expect(
      page.locator('[data-slot="badge"]').getByText("Department"),
    ).toBeVisible();
  });

  test("Verify search functionality filters departments correctly", async ({
    page,
  }) => {
    const departmentName = uniqueName();
    const description = faker.lorem.sentence();
    const nonExistentSearch = faker.string.uuid();

    await createOrganization(page, departmentName, "Department", description);
    await searchDepartment(page, departmentName);

    await expect(
      page.getByRole("row").filter({ hasText: departmentName }),
    ).toBeVisible();

    await searchDepartment(page, nonExistentSearch);

    await expect(
      page.getByRole("row").filter({ hasText: departmentName }),
    ).toBeHidden();
  });

  test("Find a department with the tree search", async ({ page }) => {
    const departmentName = faker.word.words(2);
    const description = faker.lorem.sentence();

    await createOrganization(page, departmentName, "Department", description);

    await page
      .getByRole("searchbox", { name: "Search departments..." })
      .fill(departmentName);
    await page
      .getByRole("list", { name: "Search departments..." })
      .getByRole("button", { name: departmentName })
      .click();

    await expect(
      page.getByRole("heading", { name: departmentName }),
    ).toBeVisible();
    await expect(
      page.getByRole("searchbox", { name: "Search departments..." }),
    ).toHaveValue("");
  });

  test("Tree search shows a message when nothing matches", async ({ page }) => {
    await page
      .getByRole("searchbox", { name: "Search departments..." })
      .fill(faker.string.uuid());

    await expect(page.getByText("No departments found")).toBeVisible();
  });

  test("Show empty states in a new department", async ({ page }) => {
    const departmentName = faker.word.words(2);
    const description = faker.lorem.sentence();

    await createOrganization(page, departmentName, "Department", description);
    await searchAndOpenDepartment(page, departmentName);

    await page.getByRole("tab", { name: "Users" }).click();
    await expect(page.getByText("No Users Found")).toBeVisible();

    await page.getByRole("tab", { name: "Service accounts" }).click();
    await expect(page.getByText("No service accounts found")).toBeVisible();

    await page.getByRole("tab", { name: "Departments/Teams" }).click();
    await expect(page.getByText("No Departments or Teams found")).toBeVisible();
  });

  test("Verify cancel button discards department creation", async ({
    page,
  }) => {
    const departmentName = uniqueName();
    const description = faker.lorem.sentence();

    await openCreateOrganizationForm(page);
    await fillOrganizationForm(page, {
      name: departmentName,
      type: "Department",
      description,
    });

    await page.getByRole("button", { name: "Cancel" }).click();
    await searchDepartment(page, departmentName);

    await expect(
      page.getByRole("row").filter({ hasText: departmentName }),
    ).toBeHidden();
  });

  test("rejects a blank or duplicate name", async ({ page, request }) => {
    const sheet = page.getByRole("dialog", { name: "Create Department/Team" });
    const nameInput = sheet.getByRole("textbox", { name: "Name" });
    const create = sheet.getByRole("button", { name: "Create Organization" });

    await test.step("A blank or spaces-only name keeps Create disabled", async () => {
      await openCreateOrganizationForm(page);
      await expect(create).toBeDisabled();
      await nameInput.pressSequentially("   ");
      await expect(create).toBeDisabled();
      await nameInput.clear();
      await nameInput.pressSequentially(uniqueName());
      await expect(create).toBeEnabled();
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toBeHidden();
    });

    await test.step("A name another top-level department has is refused", async () => {
      const existing = await createDepartment(request, facilityId, {
        name: uniqueName("Taken "),
      });
      await openCreateOrganizationForm(page);
      await nameInput.pressSequentially(existing.name);
      await create.click();
      await expectToast(page, "Organization already exists with same name");
      await expect(sheet).toBeVisible();
      await sheet.getByRole("button", { name: "Cancel" }).click();

      await searchDepartment(page, existing.name);
      await expect(departmentRow(page, existing.name)).toHaveCount(1);
    });
  });

  test("Create is enabled once a valid name is pasted", async ({ page }) => {
    test.fixme(
      true,
      "Create Organization stays disabled after a single change to Name (a paste, or one typed character) until another change: the button reads formState.isValid in the default onSubmit mode, src/pages/Facility/settings/organizations/components/FacilityOrganizationFormSheet.tsx:275-279",
    );
    const sheet = page.getByRole("dialog", { name: "Create Department/Team" });
    await openCreateOrganizationForm(page);
    // fill() changes the field once, as a paste does.
    await sheet.getByRole("textbox", { name: "Name" }).fill(uniqueName());
    await expect(
      sheet.getByRole("button", { name: "Create Organization" }),
    ).toBeEnabled();
  });
});

for (const [role, storageState] of [
  ["nurse", "tests/.auth/nurse.json"],
  ["staff user", "tests/.auth/staff.json"],
] as const) {
  test.describe(`Department/Team Creation as a ${role}`, () => {
    test.use({ storageState });

    test(`a ${role} sees the departments but cannot add one`, async ({
      page,
    }) => {
      // Only the Facility Admin role holds "Can Create Facility
      // Organizations"; care-nurse and care-staff hold Nurse and Staff in
      // the fixture facility's Administration.
      await page.goto(departmentsUrl(getFacilityId()));
      await page
        .getByRole("textbox", { name: "Search by department/team name" })
        .fill("Administration");
      await expect(departmentRow(page, "Administration")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Add Department/Team" }),
      ).toHaveCount(0);
    });
  });
}
