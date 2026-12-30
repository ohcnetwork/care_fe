import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "tests/test";

import {
  createActivityDefinitionCategory,
  createActivityDefinitionViaApi,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import {
  categoryCard,
  getResourceCategory,
  openCategoryMenuItem,
} from "tests/facility/settings/chargeItemDefinition/chargeItemDefinition";
import { apiList, apiRequest } from "tests/helper/api";
import { createResourceCategory } from "tests/helper/billing";
import { expectToast, selectFromFilterSelect } from "tests/helper/ui";
import { expectedSlug } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Definition categories (activity definitions, charge item definitions and
 * product knowledge): nesting, editing, sub types, slugs and permissions.
 * Docs: flows/definitions/resource-category/manage-definition-categories.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();
const settingsUrl = (area: string) =>
  `/facility/${facilityId}/settings/${area}`;

/** The open Create Category / Edit Category sheet. */
function categorySheet(
  page: Page,
  title: "Create Category" | "Edit Category",
): Locator {
  return page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: title }) });
}

/** Opens the edit sheet of a top-level category whose card has one button. */
async function openCardEdit(page: Page, area: string, title: string) {
  await page.goto(settingsUrl(area));
  await page.getByPlaceholder("Search", { exact: true }).fill(title);
  await categoryCard(page, title).getByRole("button").click();
  const sheet = categorySheet(page, "Edit Category");
  await expect(sheet.getByRole("textbox", { name: "Name" })).toHaveValue(title);
  return sheet;
}

test.describe("Definition categories", () => {
  test("subcategories nest, and a category holding an Active definition offers no Add Category", async ({
    page,
  }) => {
    const token = faker.string.alphanumeric(8);
    const parent = await createActivityDefinitionCategory(
      facilityId,
      `E2E Parent ${token}`,
    );
    const childTitle = `E2E Child ${token}`;
    const parentUrl = `${settingsUrl("activity_definitions")}/categories/${parent.slug}`;
    const childSlug = `f-${facilityId}-${expectedSlug(childTitle)}`;
    const addCategory = page.getByRole("button", { name: "Add Category" });

    await test.step("Add Category inside the parent creates a subcategory", async () => {
      await page.goto(parentUrl);
      // An empty activity definition category shows Add Category once the
      // Status filter is changed (as the doc notes).
      await selectFromFilterSelect(page, /status/i, "^active$");
      await addCategory.click();
      const sheet = categorySheet(page, "Create Category");
      await sheet.getByRole("textbox", { name: "Name" }).fill(childTitle);
      await expect(sheet.getByRole("textbox", { name: "Slug" })).toHaveValue(
        expectedSlug(childTitle),
      );
      await sheet.getByRole("button", { name: "Create Category" }).click();
      await expectToast(page, "Category created successfully");
      await expect(page).toHaveURL(
        new RegExp(`/categories/${childSlug}(\\?|$)`),
      );
      const breadcrumb = page
        .locator('[data-slot="breadcrumb"]')
        .filter({ hasText: childTitle });
      await expect(breadcrumb).toContainText(
        new RegExp(`Activity Definition.*${parent.title}.*${childTitle}`),
      );
    });

    await test.step("The parent lists it and offers no Add Activity Definition", async () => {
      await page.goto(parentUrl);
      await expect(categoryCard(page, childTitle)).toBeVisible();
      await expect(
        page
          .locator('[data-slot="breadcrumb"]')
          .filter({ hasText: parent.title }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Add Activity Definition" }),
      ).toBeHidden();
    });

    await test.step("An empty subcategory still offers Add Category", async () => {
      await categoryCard(page, childTitle).click();
      await expect(
        page.getByText("No activity definition found"),
      ).toBeVisible();
      await selectFromFilterSelect(page, /status/i, "^active$");
      await expect(addCategory).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Add Activity Definition" }),
      ).toBeVisible();
    });

    await test.step("Once it holds an Active definition, Add Category is gone", async () => {
      const definition = await createActivityDefinitionViaApi(facilityId, {
        title: `E2E Leaf AD ${token}`,
        category: childSlug,
      });
      await page.reload();
      const row = page.locator('[data-slot="table-row"]', {
        hasText: definition.title,
      });
      await expect(row).toBeVisible();
      await expect(addCategory).toBeHidden();
      await expect(
        page.getByRole("button", { name: "Add Activity Definition" }),
      ).toBeVisible();
      // Only Active records count: with Status = Draft the list is empty
      // and Add Category returns, and it goes again with Active.
      await selectFromFilterSelect(page, /status/i, "^draft$");
      await expect(row).toHaveCount(0);
      await expect(addCategory).toBeVisible();
      await selectFromFilterSelect(page, /status/i, "^active$");
      await expect(row).toBeVisible();
      await expect(addCategory).toBeHidden();
    });
  });

  test("a charge item category is edited from its card menu; an obsolete sub type must be replaced", async ({
    page,
  }) => {
    const title = `E2E Legacy charges ${faker.string.alphanumeric(8)}`;
    const category = await apiRequest<{ slug: string }>(
      "POST",
      `/api/v1/facility/${facilityId}/resource_category/`,
      {
        title,
        slug_value: `e2e-${faker.string.alphanumeric(12).toLowerCase()}`,
        resource_type: "charge_item_definition",
        // A sub type the app no longer offers.
        resource_sub_type: "other",
      },
    );

    await test.step("Update Category stays disabled until a current sub type is chosen", async () => {
      await openCategoryMenuItem(page, facilityId, title, "Edit");
      const sheet = categorySheet(page, "Edit Category");
      const update = sheet.getByRole("button", { name: "Update Category" });
      await expect(sheet.getByRole("textbox", { name: "Name" })).toHaveValue(
        title,
      );
      await expect(update).toBeDisabled();
      await expect(
        sheet.getByText(
          "The saved category type is no longer available. Choose a category type before saving.",
        ),
      ).toBeVisible();

      await sheet.getByRole("combobox").click();
      await page.getByRole("button", { name: "Schedule" }).click();
      await page
        .getByRole("option", { name: "Practitioner", exact: true })
        .click();
      await expect(sheet.getByRole("combobox")).toHaveText(
        "Schedule > Practitioner",
      );
      await expect(update).toBeEnabled();
      await update.click();
      await expectToast(page, "Category updated successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("Reopening the sheet shows the saved sub type", async () => {
      await openCategoryMenuItem(page, facilityId, title, "Edit");
      const sheet = categorySheet(page, "Edit Category");
      await expect(sheet.getByRole("combobox")).toHaveText(
        "Schedule > Practitioner",
      );
      await expect(
        sheet.getByRole("button", { name: "Update Category" }),
      ).toBeEnabled();
      expect(
        (await getResourceCategory(facilityId, category.slug)) as unknown as {
          resource_sub_type: string;
        },
      ).toMatchObject({
        resource_sub_type: "charge_item_definition:schedule:practitioner",
      });
    });
  });

  test("product knowledge categories are created and renamed", async ({
    page,
  }) => {
    const title = `E2E PK category ${faker.string.alphanumeric(8)}`;
    const renamed = `${title} renamed`;

    await page.goto(settingsUrl("product_knowledge"));
    await page.getByRole("button", { name: "Add Category" }).click();
    const sheet = categorySheet(page, "Create Category");
    await sheet.getByRole("textbox", { name: "Name" }).fill(title);
    await sheet.getByRole("button", { name: "Create Category" }).click();
    await expectToast(page, "Category created successfully");
    await expect(page).toHaveURL(
      new RegExp(
        `/product_knowledge/categories/f-${facilityId}-${expectedSlug(title)}`,
      ),
    );
    await expect(
      page.getByRole("button", { name: "Add Product Knowledge" }),
    ).toBeVisible();

    const edit = await openCardEdit(page, "product_knowledge", title);
    await edit.getByRole("textbox", { name: "Name" }).fill(renamed);
    await edit.getByRole("button", { name: "Update Category" }).click();
    await expectToast(page, "Category updated successfully");
    // Saving opens the category.
    await expect(
      page.locator('[data-slot="breadcrumb"]').filter({ hasText: renamed }),
    ).toBeVisible();
    await page.goto(settingsUrl("product_knowledge"));
    await page.getByPlaceholder("Search", { exact: true }).fill(renamed);
    await expect(categoryCard(page, renamed)).toBeVisible();
    await expect(categoryCard(page, title)).toHaveCount(0);
  });

  test("a category slug already in use is refused", async ({ page }) => {
    const existing = await createResourceCategory(facilityId, {
      title: `E2E Existing category ${faker.string.alphanumeric(8)}`,
      resourceType: "activity_definition",
    });
    const slugValue = existing.slug.replace(`f-${facilityId}-`, "");
    const title = `E2E Same slug ${faker.string.alphanumeric(8)}`;

    await page.goto(settingsUrl("activity_definitions"));
    await page.getByRole("button", { name: "Add Category" }).click();
    const sheet = categorySheet(page, "Create Category");
    await sheet.getByRole("textbox", { name: "Name" }).fill(title);
    await sheet.getByRole("textbox", { name: "Slug" }).fill(slugValue);
    await sheet.getByRole("button", { name: "Create Category" }).click();
    await expectToast(page, "Resource category with this slug already exists.");
    await expect(sheet).toBeVisible();
    const matches = await apiList<{ slug: string; title: string }>(
      `/api/v1/facility/${facilityId}/resource_category/?title=${encodeURIComponent(title)}`,
    );
    expect(matches).toEqual([]);
  });

  test("one settings page doesn't show the categories of the page before it", async ({
    page,
  }) => {
    const category = await createResourceCategory(facilityId, {
      title: `E2E PK category ${faker.string.alphanumeric(8)}`,
      resourceType: "product_knowledge",
    });
    await page.goto(settingsUrl("product_knowledge"));
    await expect(categoryCard(page, category.title)).toBeVisible();

    // Hold the next page's list, to look at the page before it arrives.
    let sendList = () => {};
    const held = new Promise<void>((resolve) => (sendList = resolve));
    await page.route(
      (url) =>
        url.pathname.endsWith("/resource_category/") &&
        url.searchParams.get("resource_type") === "charge_item_definition",
      async (route) => {
        await held;
        await route.continue();
      },
    );
    await page
      .getByRole("link", { name: "Charge Item Definitions", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Charge Item Definitions",
        exact: true,
      }),
    ).toBeVisible();
    await expect(categoryCard(page, category.title)).toHaveCount(0);
    sendList();
  });

  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("editing a category is refused and Add Category is not offered", async ({
      page,
    }) => {
      const category = await createActivityDefinitionCategory(
        facilityId,
        `E2E Nurse category ${faker.string.alphanumeric(8)}`,
      );

      const sheet = await openCardEdit(
        page,
        "activity_definitions",
        category.title,
      );
      await sheet
        .getByRole("textbox", { name: "Name" })
        .fill(`${category.title} renamed`);
      await sheet.getByRole("button", { name: "Update Category" }).click();
      await expectToast(page, "Access denied to resource category");
      await expectToast(page, "Failed to update category");
      await expect(sheet).toBeVisible();

      expect((await getResourceCategory(facilityId, category.slug)).title).toBe(
        category.title,
      );
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toBeHidden();
      await expect(categoryCard(page, category.title)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Add Category" }),
      ).toHaveCount(0);
    });
  });
});
