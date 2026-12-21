import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { apiList } from "tests/helper/api";
import {
  categoryPath,
  listCategoryProductKnowledge,
} from "tests/helper/productKnowledge";
import { filterSelectButton, waitForApiList } from "tests/helper/searchParams";
import { expectToast } from "tests/helper/ui";
import { expectedSlug } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A facility admin builds a product knowledge category tree in Settings >
 * Product Knowledge: a category without subcategories takes entries, one
 * with a subcategory does not, and one holding entries takes no
 * subcategories.
 */

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

/** The open Create Category sheet. */
function createCategorySheet(page: Page): Locator {
  return page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: "Create Category" }) });
}

/** Adds a category from the open page with Add Category and returns its slug. */
async function addCategory(page: Page, title: string) {
  const facilityId = getFacilityId();
  await page.getByRole("button", { name: "Add Category" }).click();
  const sheet = createCategorySheet(page);
  await sheet.getByRole("textbox", { name: "Name" }).fill(title);
  await sheet.getByRole("button", { name: "Create Category" }).click();
  await expectToast(page, "Category created successfully");
  const slug = `f-${facilityId}-${expectedSlug(title)}`;
  // Saving opens the new category.
  await expect(page).toHaveURL(new RegExp(`/categories/${slug}(\\?|$)`));
  await expect(
    page.locator('[data-slot="breadcrumb"]').filter({ hasText: title }),
  ).toBeVisible();
  return slug;
}

/**
 * Sets the list's Status filter to Draft and back to Active, which puts
 * `page=1` in the URL. A category without subcategories offers Add Category
 * only once its list says it has no Active entries, and the list says so
 * only with `page=1` in the URL (`qParams.page === 1` in
 * ProductKnowledgeListComponent), which opening a category does not add.
 * Reported as a bug (QA-425, INV-081).
 */
async function refreshCategoryList(page: Page, categorySlug: string) {
  for (const status of ["Draft", "Active"] as const) {
    const list = waitForApiList(
      page,
      "/product_knowledge/",
      (params) =>
        params.get("category") === categorySlug &&
        params.get("status") === status.toLowerCase(),
    );
    await filterSelectButton(page, "Status").click();
    await page
      .getByRole("menuitemradio", { name: status, exact: true })
      .click();
    await list;
  }
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("page") === "1" &&
      url.searchParams.get("status") === "active",
  );
}

test("a new category takes entries until it gets a subcategory, and a subcategory with entries takes no subcategories", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const stamp = faker.string.alphanumeric(8);
  const parentTitle = `E2E PK tree ${stamp}`;
  const childTitle = `E2E PK branch ${stamp}`;
  const entryName = `E2E PK entry ${stamp}`;
  const addCategoryButton = page.getByRole("button", { name: "Add Category" });
  const addProductKnowledge = page.getByRole("button", {
    name: "Add Product Knowledge",
  });
  let parentSlug = "";
  let childSlug = "";

  await test.step("Add Category creates a category that opens with Add Product Knowledge", async () => {
    await page.goto(`/facility/${facilityId}/settings/product_knowledge`);
    parentSlug = await addCategory(page, parentTitle);
    await expect(
      page.getByText("No product knowledges found!", { exact: true }),
    ).toBeVisible();
    await expect(addProductKnowledge).toBeVisible();
    // An empty category can still take subcategories.
    await refreshCategoryList(page, parentSlug);
    await expect(addCategoryButton).toBeVisible();
  });

  await test.step("A subcategory added inside it opens with Add Product Knowledge", async () => {
    childSlug = await addCategory(page, childTitle);
    await expect(
      page.getByText("No product knowledges found!", { exact: true }),
    ).toBeVisible();
    await expect(addProductKnowledge).toBeVisible();
    await refreshCategoryList(page, childSlug);
    await expect(addCategoryButton).toBeVisible();
  });

  await test.step("The parent lists the subcategory and loses Add Product Knowledge", async () => {
    await page.goto(categoryPath(parentSlug));
    await expect(
      page.getByRole("heading", { name: childTitle, exact: true }),
    ).toBeVisible();
    await expect(addProductKnowledge).toBeHidden();
    await expect(addCategoryButton).toBeVisible();
  });

  await test.step("An entry created in the subcategory takes away its Add Category", async () => {
    await page.getByRole("heading", { name: childTitle, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/categories/${childSlug}(\\?|$)`));
    await addProductKnowledge.click();
    await expect(
      page.getByRole("heading", { name: "Create Product Knowledge" }),
    ).toBeVisible();
    await page
      .getByRole("textbox", { name: "Name *", exact: true })
      .fill(entryName);
    await page.getByRole("combobox", { name: "Product Type" }).click();
    await page.getByRole("option", { name: /^consumable$/i }).click();
    await page.getByRole("combobox", { name: "Base Unit *" }).click();
    await page.getByRole("option", { name: "count", exact: true }).click();
    await page.getByRole("button", { name: "Remove Definition" }).click();
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expectToast(page, "Product knowledge created successfully");
    await expect(page).toHaveURL(new RegExp(`/categories/${childSlug}(\\?|$)`));
    await expect(
      page
        .getByRole("table")
        .getByRole("row")
        .filter({ has: page.getByText(entryName, { exact: true }) }),
    ).toBeVisible();
    await expect(addProductKnowledge).toBeVisible();
    await refreshCategoryList(page, childSlug);
    await expect(
      page
        .getByRole("table")
        .getByRole("row")
        .filter({ has: page.getByText(entryName, { exact: true }) }),
    ).toBeVisible();
    await expect(addCategoryButton).toBeHidden();
  });

  await test.step("The saved tree matches: the parent holds only the subcategory, which holds the entry", async () => {
    const children = await apiList<{ slug: string; title: string }>(
      `/api/v1/facility/${facilityId}/resource_category/?resource_type=product_knowledge&parent=${parentSlug}`,
    );
    expect(children.map(({ slug, title }) => ({ slug, title }))).toEqual([
      { slug: childSlug, title: childTitle },
    ]);
    expect(
      (await listCategoryProductKnowledge(childSlug)).map(({ name }) => name),
    ).toEqual([entryName]);
  });
});
