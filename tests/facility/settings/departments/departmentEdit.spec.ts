import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createDepartment } from "tests/helper/facilitySeed";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  departmentRow,
  departmentsUrl,
  editIcon,
  rowActionButtons,
  searchDepartments,
} from "./departmentPage";

// Flow: "Edit a department or team"
// (flows/facility/department/update-department.mdx). Each test seeds its own
// departments of the fixture facility through the API.

test.describe("Edit a department or team", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("edits the name, type and description of a sub-department", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const suffix = faker.string.alphanumeric(8);
    const parent = await createDepartment(request, facilityId, {
      name: `Edit parent ${suffix}`,
    });
    const child = await createDepartment(request, facilityId, {
      name: `Edit child ${suffix}`,
      parent: parent.id,
      description: "Before the edit",
    });
    const newName = `Edited team ${suffix}`;
    const newDescription = `After the edit ${faker.lorem.words(3)}`;
    const sheet = page.getByRole("dialog", { name: "Edit Department/Team" });
    const nameInput = sheet.getByRole("textbox", { name: "Name" });
    const update = sheet.getByRole("button", { name: "Update Organization" });

    await page.goto(departmentsUrl(facilityId, parent.id));
    const row = departmentRow(page, child.name);
    await expect(row).toContainText("Department");

    await test.step("The form opens with the saved values and Update disabled", async () => {
      await (await editIcon(page, row)).click();
      await expect(sheet).toBeVisible();
      await expect(nameInput).toHaveValue(child.name);
      await expect(sheet.getByRole("combobox", { name: "Type" })).toHaveText(
        "Department",
      );
      await expect(
        sheet.getByRole("textbox", { name: "Description" }),
      ).toHaveValue("Before the edit");
      await expect(update).toBeDisabled();
    });

    await test.step("A blank name cannot be saved, and Cancel discards it", async () => {
      await nameInput.fill("   ");
      await expect(update).toBeDisabled();
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toBeHidden();
      await expect(row).toBeVisible();
      await (await editIcon(page, row)).click();
      await expect(nameInput).toHaveValue(child.name);
      await expect(update).toBeDisabled();
    });

    await test.step("Save a new name, type and description", async () => {
      await nameInput.fill(newName);
      await sheet.getByRole("combobox", { name: "Type" }).click();
      await page.getByRole("option", { name: "Team", exact: true }).click();
      await sheet
        .getByRole("textbox", { name: "Description" })
        .fill(newDescription);
      await expect(update).toBeEnabled();
      await update.click();
      await expectToast(page, "Organizations updated successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("The parent still lists it, under the new name, as a team", async () => {
      await page.reload();
      await expect(departmentRow(page, child.name)).toHaveCount(0);
      const edited = departmentRow(page, newName);
      await expect(edited.getByRole("cell").nth(1)).toHaveText("Team");
      await searchDepartments(page, newName);
      await expect(edited).toBeVisible();
    });

    await test.step("Its page shows the new details, below the same parent", async () => {
      await departmentRow(page, newName).click();
      await expect(
        page.getByRole("heading", { name: newName, exact: true }),
      ).toBeVisible();
      await expect(page.getByText(newDescription)).toBeVisible();
      // Departments › parent › this department.
      const breadcrumb = page
        .getByRole("navigation", { name: "Breadcrumb" })
        .filter({
          has: page.getByRole("link", { name: parent.name, exact: true }),
        });
      await expect(breadcrumb).toHaveText(
        new RegExp(`^Departments.*${parent.name}.*${newName}$`),
      );
    });
  });
});

test.describe("Edit a department or team: permissions", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse sees the departments but no Edit or Delete icon", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Nurse view ${faker.string.alphanumeric(8)}`,
    });

    await page.goto(departmentsUrl(facilityId));
    await searchDepartments(page, department.name);
    const row = departmentRow(page, department.name);
    await expect(row).toContainText("Department");
    await expect(rowActionButtons(row)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Add Department/Team" }),
    ).toHaveCount(0);
  });
});
