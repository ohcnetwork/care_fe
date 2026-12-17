import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  activityDefinitionUrl,
  createActivityDefinitionCategory,
  createActivityDefinitionViaApi,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import {
  definitionRow,
  definitionUrl,
  getChargeItemDefinition,
  openCategory,
  seedDefinitionInCategory,
} from "tests/facility/settings/chargeItemDefinition/chargeItemDefinition";
import {
  expectToast,
  getCardByTitle,
  selectFromFilterSelect,
} from "tests/helper/ui";
import { expectedSlug } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Retiring (Delete) and reactivating a charge item definition.
 * Docs: flows/definitions/charge-item-definition/update-or-retire-charge-item-definition.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Charge Item Definition Delete operations", () => {
  let facilityId: string;
  let title: string;
  let slug: string;
  let basePrice: string;
  let categoryName: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    const chargeItemName = faker.string.alphanumeric(10);
    title = chargeItemName;
    slug = expectedSlug(chargeItemName);
    basePrice = faker.commerce.price({ dec: 0 });
    categoryName = "Consumables";

    await page.goto(
      `/facility/${facilityId}/settings/charge_item_definitions/`,
    );
    await page.getByRole("textbox", { name: "Search" }).fill(categoryName);
    await page.getByRole("heading", { name: categoryName }).click();
  });

  test("quick create and delete charge item definition", async ({ page }) => {
    await page.getByRole("button", { name: /add definition/i }).click();
    await page.getByRole("textbox", { name: /title/i }).fill(title);
    await page.getByRole("textbox", { name: /slug/i }).fill(slug);
    await page.getByRole("textbox", { name: /base price/i }).fill(basePrice);

    await page.getByRole("button", { name: /create/i }).click();

    await expect(
      page.getByText(/charge item definition.*created successfully/i),
    ).toBeVisible();

    // Verify in search results (retry to handle search indexing delay)
    await expect(async () => {
      await page.getByRole("textbox", { name: /search/i }).clear();
      await page.getByRole("textbox", { name: /search/i }).fill(title);
      await expect(page.getByRole("table").getByText(title)).toBeVisible();
    }).toPass({ intervals: [2_000, 3_000, 5_000], timeout: 30_000 });

    await page.getByRole("link", { name: "view" }).first().click();
    await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Confirm" }).click();

    // The app names no definition type in this toast (en.json
    // definition_deleted_successfully).
    await expectToast(page, "Definition deleted successfully");
    await expect(page).toHaveURL(/\/charge_item_definitions\/categories\//);

    await page.getByRole("textbox", { name: /search/i }).fill(title);
    await expect(page.getByRole("table").getByText(title)).toBeHidden();
  });
});

test.describe("Charge Item Definition retire and reactivate", () => {
  const facilityId = getFacilityId();

  test("a retired definition leaves the default list, loses Delete, stays on linked activity definitions, and can be reactivated", async ({
    page,
  }) => {
    const { category, definition } = await seedDefinitionInCategory(
      facilityId,
      "E2E Retire CID",
    );
    const activityCategory = await createActivityDefinitionCategory(
      facilityId,
      `E2E AD category ${faker.string.alphanumeric(8)}`,
    );
    const activity = await createActivityDefinitionViaApi(facilityId, {
      title: `E2E AD with fee ${faker.string.alphanumeric(8)}`,
      category: activityCategory.slug,
      chargeItemDefinitions: [definition.slug],
    });
    const detailUrl = definitionUrl(facilityId, definition.slug);

    await test.step("Delete asks first, then retires the definition", async () => {
      await page.goto(detailUrl);
      await expect(
        page.getByRole("heading", { name: definition.title }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Delete" }).click();
      const dialog = page.getByRole("alertdialog", {
        name: "Delete charge item definition",
      });
      await expect(
        dialog.getByText(
          `Are you sure you want to delete ${definition.title}?`,
        ),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expectToast(page, "Definition deleted successfully");
      await expect(page).toHaveURL(
        new RegExp(
          `/charge_item_definitions/categories/${category.slug}(\\?|$)`,
        ),
      );
      await expect(page.getByText("No charge items found")).toBeVisible();
      expect(
        (await getChargeItemDefinition(facilityId, definition.slug)).status,
      ).toBe("retired");
    });

    await test.step("Status = Retired lists it, and its page has no Delete", async () => {
      await selectFromFilterSelect(page, /status/i, "^retired$");
      const row = definitionRow(page, definition.title);
      await expect(row.getByText("Retired", { exact: true })).toBeVisible();
      await row.getByRole("link", { name: "View" }).click();
      await expect(
        page.getByRole("heading", { name: definition.title }),
      ).toBeVisible();
      await expect(page.getByText("Retired", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Edit" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
    });

    await test.step("The activity definition linked before still lists it", async () => {
      await page.goto(activityDefinitionUrl(facilityId, activity.slug));
      await expect(
        getCardByTitle(page, "Charge Item Definitions").getByText(
          definition.title,
        ),
      ).toBeVisible();
    });

    await test.step("Edit sets it back to Active", async () => {
      await page.goto(`${detailUrl}/edit`);
      const status = page.getByRole("combobox", { name: "Status" });
      await expect(status).toHaveText("Retired");
      await status.click();
      await page.getByRole("option", { name: "Active", exact: true }).click();
      await page.getByRole("button", { name: "Update" }).click();
      await expectToast(page, "Charge item definition updated successfully");
      await expect(definitionRow(page, definition.title)).toBeVisible();
      await openCategory(page, facilityId, category.slug);
      await expect(
        definitionRow(page, definition.title).getByText("Active", {
          exact: true,
        }),
      ).toBeVisible();
      await page.goto(detailUrl);
      await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    });
  });
});
