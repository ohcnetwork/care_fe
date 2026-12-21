import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";

import {
  activityDefinitionUrl,
  createActivityDefinitionCategory,
  createActivityDefinitionViaApi,
  fillRequiredActivityDefinitionFields,
  findActivityDefinitions,
  getActivityDefinitionViaApi,
  newActivityDefinitionUrl,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A nurse of the facility's root department can read activity definitions
 * but holds no "Can Create Activity Definition on Facility": the forms open,
 * and the server refuses every save. Docs:
 * flows/definitions/activity-definition/create-activity-definition.mdx and
 * update-or-retire-activity-definition.mdx.
 */

test.use({ storageState: "tests/.auth/nurse.json" });

const facilityId = getFacilityId();
const ACCESS_DENIED = "Access Denied to Activity Definition";

test.describe("Activity definition permissions (nurse)", () => {
  test("a nurse can open the create form but Create is refused", async ({
    page,
  }) => {
    const category = await createActivityDefinitionCategory(
      facilityId,
      `E2E AD category ${faker.string.alphanumeric(8)}`,
    );

    const data =
      await test.step("Open the create form and fill it", async () => {
        await page.goto(newActivityDefinitionUrl(facilityId, category.slug));
        await expect(
          page.getByRole("heading", { name: "Create Activity Definition" }),
        ).toBeVisible();
        return fillRequiredActivityDefinitionFields(page);
      });

    await test.step("Create is refused and nothing is saved", async () => {
      const refused = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().endsWith("/activity_definition/"),
      );
      await page.getByRole("button", { name: /^create$/i }).click();
      expect((await refused).status()).toBe(403);
      await expectToast(page, ACCESS_DENIED);
      await expect(page).toHaveURL(/\/new$/);
      expect(await findActivityDefinitions(facilityId, data.title)).toEqual([]);
    });
  });

  test("Edit and Delete are offered to a nurse but both are refused", async ({
    page,
  }) => {
    const category = await createActivityDefinitionCategory(
      facilityId,
      `E2E AD category ${faker.string.alphanumeric(8)}`,
    );
    const definition = await createActivityDefinitionViaApi(facilityId, {
      title: `E2E Nurse AD ${faker.string.alphanumeric(8)}`,
      category: category.slug,
    });
    const detailUrl = activityDefinitionUrl(facilityId, definition.slug);

    await test.step("Delete is shown, and Confirm is refused", async () => {
      await page.goto(detailUrl);
      await expect(
        page.getByRole("heading", { name: definition.title }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Delete" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(
        dialog.getByText(
          `Are you sure you want to delete ${definition.title}?`,
        ),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expectToast(page, ACCESS_DENIED);
      await page.reload();
      await expect(
        page.getByRole("heading", { name: definition.title }),
      ).toBeVisible();
      await expect(
        page.locator('[data-slot="badge"]', { hasText: "Active" }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    });

    await test.step("Edit opens the form, and Save is refused", async () => {
      await page.getByRole("link", { name: "Edit" }).click();
      await expect(
        page.getByRole("heading", { name: "Edit Activity Definition" }),
      ).toBeVisible();
      await page.getByLabel(/title.*\*/i).fill(`${definition.title} renamed`);
      await page.getByRole("button", { name: "Save" }).click();
      await expectToast(page, ACCESS_DENIED);
      await expect(page).toHaveURL(/\/edit$/);
    });

    const saved = await getActivityDefinitionViaApi(
      facilityId,
      definition.slug,
    );
    expect(saved.status).toBe("active");
    expect(saved.title).toBe(definition.title);
  });
});
