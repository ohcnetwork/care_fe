import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createDepartment,
  departmentEditButton,
  departmentRow,
  searchDepartment,
} from "tests/helper/facilityDepartment";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Department/Team Edit", () => {
  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    await page.goto(`/facility/${facilityId}/settings/departments`);
  });

  function editSheet(page: Page) {
    return page.getByRole("dialog", { name: "Edit Department/Team" });
  }

  async function openEditSheet(page: Page, name: string) {
    await searchDepartment(page, name);
    await expect(departmentRow(page, name)).toBeVisible();
    await departmentEditButton(page, name).click();
    const sheet = editSheet(page);
    await expect(sheet).toBeVisible();
    return sheet;
  }

  test("prefills the edit sheet and keeps Update Organization disabled until a change is made", async ({
    page,
  }) => {
    const name = faker.word.words(2);
    const description = faker.lorem.sentence();

    await test.step("Seed a department through the UI", async () => {
      await createDepartment(page, { name, type: "Department", description });
    });

    await test.step("Open the edit sheet and verify the prefill", async () => {
      const sheet = await openEditSheet(page, name);

      await expect(sheet.getByRole("textbox", { name: "Name" })).toHaveValue(
        name,
      );
      await expect(
        sheet.getByRole("textbox", { name: "Description" }),
      ).toHaveValue(description);
      await expect(sheet.getByRole("combobox", { name: "Type" })).toContainText(
        "Department",
      );
    });

    await test.step("Update Organization is disabled while the form is untouched", async () => {
      await expect(
        editSheet(page).getByRole("button", { name: "Update Organization" }),
      ).toBeDisabled();
    });
  });

  test("renames a department and persists the change", async ({ page }) => {
    const name = faker.word.words(2);
    const description = faker.lorem.sentence();
    const newName = `Renamed ${faker.word.words(2)}`;

    await test.step("Seed a department through the UI", async () => {
      await createDepartment(page, { name, type: "Department", description });
    });

    await test.step("Rename it in the edit sheet", async () => {
      const sheet = await openEditSheet(page, name);
      await sheet.getByRole("textbox", { name: "Name" }).fill(newName);

      const update = sheet.getByRole("button", {
        name: "Update Organization",
      });
      await expect(update).toBeEnabled();

      const updateResponse = page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          /\/api\/v1\/facility\/[^/]+\/organizations\/[^/]+\/$/.test(
            response.url(),
          ),
      );
      await update.click();
      expect((await updateResponse).status()).toBe(200);
    });

    await test.step("Verify the toast, the closed sheet and the updated row", async () => {
      await expectToast(page, "Organizations updated successfully");
      await expect(editSheet(page)).toBeHidden();

      await searchDepartment(page, newName);
      await expect(departmentRow(page, newName)).toBeVisible();
    });

    await test.step("The old name is gone and the description survived", async () => {
      await searchDepartment(page, name);
      await expect(departmentRow(page, name)).toBeHidden();

      await page.reload();
      await searchDepartment(page, newName);
      await departmentRow(page, newName).click();
      await expect(page.getByRole("heading", { name: newName })).toBeVisible();
      await expect(page.getByText(description)).toBeVisible();
    });
  });

  test("keeps Update Organization disabled for a whitespace-only name", async ({
    page,
  }) => {
    const name = faker.word.words(2);

    await test.step("Seed a department through the UI", async () => {
      await createDepartment(page, { name, type: "Department" });
    });

    await test.step("Clear the name and verify the submit stays disabled", async () => {
      const sheet = await openEditSheet(page, name);
      const update = sheet.getByRole("button", { name: "Update Organization" });

      await sheet.getByRole("textbox", { name: "Name" }).fill("   ");
      await expect(update).toBeDisabled();

      await sheet.getByRole("textbox", { name: "Name" }).fill("");
      await expect(update).toBeDisabled();
    });
  });

  test("cancel discards an edit", async ({ page }) => {
    const name = faker.word.words(2);
    const abandoned = `Abandoned ${faker.word.words(2)}`;

    await test.step("Seed a department through the UI", async () => {
      await createDepartment(page, { name, type: "Department" });
    });

    await test.step("Type a new name, then cancel", async () => {
      const sheet = await openEditSheet(page, name);
      await sheet.getByRole("textbox", { name: "Name" }).fill(abandoned);
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toBeHidden();
    });

    await test.step("The original name is intact and the new one was never saved", async () => {
      await searchDepartment(page, abandoned);
      await expect(departmentRow(page, abandoned)).toBeHidden();

      await searchDepartment(page, name);
      await expect(departmentRow(page, name)).toBeVisible();
    });
  });
});
