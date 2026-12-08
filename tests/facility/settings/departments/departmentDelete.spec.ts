import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createDepartment,
  departmentDeleteButton,
  departmentRow,
  searchDepartment,
} from "tests/helper/facilityDepartment";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Department/Team Delete", () => {
  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    await page.goto(`/facility/${facilityId}/settings/departments`);
  });

  async function openDeleteDialog(page: Page, name: string) {
    await searchDepartment(page, name);
    await expect(departmentRow(page, name)).toBeVisible();
    await departmentDeleteButton(page, name).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    return dialog;
  }

  test("deletes a childless department after confirming", async ({ page }) => {
    const name = faker.word.words(2);

    await test.step("Seed a department through the UI", async () => {
      await createDepartment(page, { name, type: "Department" });
    });

    await test.step("Open the confirmation and verify what it asks", async () => {
      const dialog = await openDeleteDialog(page, name);
      await expect(dialog).toContainText(
        `Are you sure you want to delete ${name}?`,
      );
    });

    await test.step("Confirm and verify the DELETE succeeded", async () => {
      const deleteResponse = page.waitForResponse(
        (response) =>
          response.request().method() === "DELETE" &&
          /\/api\/v1\/facility\/[^/]+\/organizations\/[^/]+\/$/.test(
            response.url(),
          ),
      );
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: /^Remove/ })
        .click();
      expect((await deleteResponse).ok()).toBe(true);

      await expectToast(page, "Organization deleted successfully");
    });

    await test.step("The department is gone from the list and stays gone", async () => {
      await expect(departmentRow(page, name)).toBeHidden();

      await page.reload();
      await searchDepartment(page, name);
      await expect(departmentRow(page, name)).toBeHidden();
      await expect(
        page.getByText("No Departments or Teams found"),
      ).toBeVisible();
    });
  });

  test("cancelling the confirmation keeps the department", async ({ page }) => {
    const name = faker.word.words(2);

    await test.step("Seed a department through the UI", async () => {
      await createDepartment(page, { name, type: "Department" });
    });

    await test.step("Open the confirmation and cancel it", async () => {
      const dialog = await openDeleteDialog(page, name);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("The department is still listed after a reload", async () => {
      await expect(departmentRow(page, name)).toBeVisible();

      await page.reload();
      await searchDepartment(page, name);
      await expect(departmentRow(page, name)).toBeVisible();
    });
  });

  test("offers no delete control for a department that has children", async ({
    page,
  }) => {
    const parentName = faker.word.words(2);
    const childName = `Sub-${faker.word.words(2)}`;

    await test.step("Seed a parent department through the UI", async () => {
      await createDepartment(page, { name: parentName, type: "Department" });
    });

    await test.step("Add a sub-department under it", async () => {
      await searchDepartment(page, parentName);
      await departmentRow(page, parentName).click();
      await expect(
        page.getByRole("heading", { name: parentName }),
      ).toBeVisible();

      await createDepartment(page, { name: childName, type: "Department" });
      await expect(departmentRow(page, childName)).toBeVisible();
    });

    await test.step("Back in the list, the parent row has no delete button", async () => {
      await page.goto(`/facility/${facilityId}/settings/departments`);
      await searchDepartment(page, parentName);

      const row = departmentRow(page, parentName);
      await expect(row).toBeVisible();
      // Only the Edit button renders; Delete is replaced by a spacer.
      await expect(row.getByRole("button")).toHaveCount(1);
    });
  });
});
