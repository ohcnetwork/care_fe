import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { getFieldErrorMessage } from "tests/helper/error";
import {
  categoryPath,
  createProductKnowledgeCategories,
  getProductKnowledge,
  listCategoryProductKnowledge,
  pickerOption,
  productKnowledgePath,
  searchProductKnowledgePicker,
  seedProductKnowledge,
} from "tests/helper/productKnowledge";
import { filterSelectButton, waitForApiList } from "tests/helper/searchParams";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

let facilityId: string;
/**
 * The Product Type option of a consumable. It is matched without case
 * because the app shows the raw key "consumable" (see the fixme test at
 * the end); the label itself is checked there.
 */
const CONSUMABLE = /^consumable$/i;
const SLUG_LENGTH_ERROR =
  "Must be at least 5 characters and at most 50 characters";

/** The row of a product knowledge in a category's list. */
function listRow(page: Page, name: string) {
  return page
    .getByRole("table")
    .getByRole("row")
    .filter({ has: page.getByText(name, { exact: true }) });
}

/** The status badge beside a product knowledge's name on its page. */
function statusBadge(page: Page, name: string) {
  return page
    .getByRole("heading", { name, exact: true })
    .locator("xpath=following-sibling::*[1]");
}

/** The rows of a category's product knowledge list, without the header. */
function listRows(page: Page) {
  return page.getByRole("table").locator("tbody tr");
}

/**
 * Opens a category and waits for its product knowledge list with the
 * default status filter (Active).
 */
async function openCategory(page: Page, categorySlug: string) {
  const list = waitForApiList(
    page,
    "/product_knowledge/",
    (params) =>
      params.get("category") === categorySlug &&
      params.get("status") === "active",
  );
  await page.goto(categoryPath(categorySlug));
  await list;
}

/** Sets the Status filter of a category's list and waits for its rows. */
async function filterByStatus(
  page: Page,
  categorySlug: string,
  status: "Draft" | "Active" | "Retired",
) {
  const list = waitForApiList(
    page,
    "/product_knowledge/",
    (params) =>
      params.get("category") === categorySlug &&
      params.get("status") === status.toLowerCase(),
  );
  await filterSelectButton(page, "Status").click();
  await page.getByRole("menuitemradio", { name: status, exact: true }).click();
  await list;
}

/**
 * Checks whether the Product Knowledge picker of the Products page offers
 * `name`: the search the picker sends returns it and the option shows, or
 * neither. When it is offered, picks it and checks the list filter.
 */
async function expectPickerOffers(
  page: Page,
  productKnowledge: { name: string; slug: string },
  offered: boolean,
) {
  await page.goto(`/facility/${facilityId}/settings/product`);
  await page
    .getByRole("combobox")
    .filter({ hasText: "Search Product Knowledge" })
    .click();
  const names = await searchProductKnowledgePicker(page, productKnowledge.name);
  if (!offered) {
    expect(names).not.toContain(productKnowledge.name);
    await expect(pickerOption(page, productKnowledge.name)).toHaveCount(0);
    await page.keyboard.press("Escape");
    return;
  }
  expect(names).toContain(productKnowledge.name);
  await pickerOption(page, productKnowledge.name).click();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("product_knowledge_slug") === productKnowledge.slug,
  );
  await expect(
    page.getByRole("combobox").filter({ hasText: productKnowledge.name }),
  ).toBeVisible();
}

/** A category's page, with or without the list filters in its query. */
function categoryUrl(categorySlug: string) {
  return new RegExp(`${categoryPath(categorySlug)}(\\?.*)?$`);
}

/** Picks an option of a select (Product Type, Base Unit, Status) in the form. */
async function chooseOption(
  page: Page,
  field: string,
  option: string | RegExp,
) {
  await page.getByRole("combobox", { name: field }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(page.getByRole("combobox", { name: field })).toHaveText(option);
}

test.describe("Product knowledge lifecycle", () => {
  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("Add Product Knowledge shows only in a category without subcategories, and the slug follows the name", async ({
    page,
  }) => {
    const { parent, leaf } = await createProductKnowledgeCategories();
    const stamp = faker.string.alphanumeric(6).toLowerCase();
    const name = `E2E Café & Gauze 10cm ${stamp}`;
    const slug = `e2e-cafe-gauze-10cm-${stamp}`;
    const nameField = page.getByRole("textbox", {
      name: "Name *",
      exact: true,
    });
    const slugField = page.getByRole("textbox", {
      name: "Slug *",
      exact: true,
    });
    const addProductKnowledge = page.getByRole("button", {
      name: "Add Product Knowledge",
    });

    await test.step("A category with a subcategory has no Add Product Knowledge", async () => {
      await page.goto(categoryPath(parent.slug));
      // The breadcrumb shows once the category has loaded.
      await expect(page.getByText(parent.title, { exact: true })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: leaf.title, exact: true }),
      ).toBeVisible();
      await expect(addProductKnowledge).toBeHidden();
    });

    await test.step("The subcategory has it and opens the create form", async () => {
      await page
        .getByRole("heading", { name: leaf.title, exact: true })
        .click();
      await expect(page).toHaveURL(categoryUrl(leaf.slug));
      await expect(
        page.getByText("No product knowledges found!", { exact: true }),
      ).toBeVisible();
      await addProductKnowledge.click();
      await expect(page).toHaveURL(`${categoryPath(leaf.slug)}/new`);
      await expect(
        page.getByRole("heading", { name: "Create Product Knowledge" }),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox").filter({ hasText: leaf.title }),
      ).toBeVisible();
    });

    await test.step("The slug follows the name: lowercase, no accents or symbols, at most 50 characters", async () => {
      await nameField.fill(
        "E2E Sterile gauze swab pack for wound dressing, large",
      );
      await expect(slugField).toHaveValue(
        "e2e-sterile-gauze-swab-pack-for-wound-dressing-lar",
      );
      await nameField.fill(name);
      await expect(slugField).toHaveValue(slug);
    });

    await test.step("A slug needs 5 to 50 characters and keeps only lowercase letters, digits, - and _", async () => {
      await slugField.fill("Ab C");
      await expect(slugField).toHaveValue("abc");
      await expect(getFieldErrorMessage(slugField)).toHaveText(
        SLUG_LENGTH_ERROR,
      );
      await slugField.fill("a".repeat(51));
      await expect(getFieldErrorMessage(slugField)).toHaveText(
        SLUG_LENGTH_ERROR,
      );
      await slugField.fill("-abcde");
      await expect(getFieldErrorMessage(slugField)).toHaveText(
        "Slug must only contain letters, numbers, underscores, and hyphens, and must start and end with a letter or number",
      );
      await slugField.fill(`E2E_Slug ${stamp}!`);
      await expect(slugField).toHaveValue(`e2e_slug${stamp}`);
      await expect(getFieldErrorMessage(slugField)).toHaveCount(0);
      // Typing in Name fills the slug again.
      await nameField.fill("");
      await expect(slugField).toHaveValue("");
      await nameField.fill(name);
      await expect(slugField).toHaveValue(slug);
    });

    await test.step("Create saves it and returns to the category", async () => {
      await chooseOption(page, "Product Type", CONSUMABLE);
      await chooseOption(page, "Base Unit *", "count");
      await page.getByRole("button", { name: "Remove Definition" }).click();
      await expect(
        page.getByRole("button", { name: "Add Definition" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Create", exact: true }).click();
      await expectToast(page, "Product knowledge created successfully");
      await expect(page).toHaveURL(categoryUrl(leaf.slug));
      await expect(listRow(page, name)).toContainText("Active");
      await expect(listRows(page)).toHaveCount(1);
      const saved = await getProductKnowledge(`f-${facilityId}-${slug}`);
      expect(saved).toMatchObject({
        name,
        product_type: "consumable",
        status: "active",
        base_unit: { code: "{count}" },
      });
    });

    await test.step("The saved slug is the one Care filled in", async () => {
      await listRow(page, name).getByRole("link", { name: "View" }).click();
      await expect(page).toHaveURL(
        productKnowledgePath(`f-${facilityId}-${slug}`),
      );
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
    });
  });

  test("a Draft product knowledge stays out of its category and the pickers until it is made Active", async ({
    page,
  }) => {
    test.slow();
    const { leaf } = await createProductKnowledgeCategories();
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const name = `E2E Draft dressing ${stamp}`;
    const slug = `e2e-draft-${stamp}`;
    const productKnowledge = { name, slug: `f-${facilityId}-${slug}` };

    await test.step("Create it with the status Draft", async () => {
      await openCategory(page, leaf.slug);
      await page.getByRole("button", { name: "Add Product Knowledge" }).click();
      await page
        .getByRole("textbox", { name: "Name *", exact: true })
        .fill(name);
      await page
        .getByRole("textbox", { name: "Slug *", exact: true })
        .fill(slug);
      await expect(
        page.getByRole("combobox", { name: "Product Type" }),
      ).toHaveText("Medication");
      await chooseOption(page, "Base Unit *", "tablets");
      await expect(page.getByRole("combobox", { name: "Status" })).toHaveText(
        "Active",
      );
      await chooseOption(page, "Status", "Draft");
      await page.getByRole("combobox", { name: "Dosage Form *" }).click();
      await page.getByPlaceholder("Select Dosage Form").fill("Oral tablet");
      await page
        .getByRole("option", { name: "Oral tablet (421026006)", exact: true })
        .click();
      await expect(
        page.getByRole("combobox", { name: "Dosage Form *" }),
      ).toContainText("Oral tablet");
      const list = waitForApiList(
        page,
        "/product_knowledge/",
        (params) =>
          params.get("category") === leaf.slug &&
          params.get("status") === "active",
      );
      await page.getByRole("button", { name: "Create", exact: true }).click();
      await expectAndDismissToast(
        page,
        "Product knowledge created successfully",
      );
      await expect(page).toHaveURL(categoryUrl(leaf.slug));
      await list;
    });

    await test.step("The category lists it only under Status Draft", async () => {
      await expect(
        page.getByText("No product knowledges found!", { exact: true }),
      ).toBeVisible();
      const saved = await listCategoryProductKnowledge(leaf.slug);
      expect(saved.map(({ name, status }) => ({ name, status }))).toEqual([
        { name, status: "draft" },
      ]);
      await filterByStatus(page, leaf.slug, "Draft");
      await expect(listRows(page)).toHaveCount(1);
      await expect(listRow(page, name)).toContainText("Draft");
    });

    await test.step("The product knowledge picker does not offer it", async () => {
      await expectPickerOffers(page, productKnowledge, false);
    });

    await test.step("Setting the status to Active saves it", async () => {
      await page.goto(`${productKnowledgePath(productKnowledge.slug)}/edit`);
      await expect(
        page.getByRole("heading", { name: "Edit Product Knowledge" }),
      ).toBeVisible();
      await expect(page.getByRole("combobox", { name: "Status" })).toHaveText(
        "Draft",
      );
      await chooseOption(page, "Status", "Active");
      await page.getByRole("button", { name: "Update", exact: true }).click();
      await expectToast(page, "Product knowledge updated successfully");
      await expect(page).toHaveURL(productKnowledgePath(productKnowledge.slug));
      await expect(statusBadge(page, name)).toHaveText("Active");
    });

    await test.step("Now the category lists it and the picker offers it", async () => {
      await openCategory(page, leaf.slug);
      await expect(listRows(page)).toHaveCount(1);
      await expect(listRow(page, name)).toContainText("Active");
      await expectPickerOffers(page, productKnowledge, true);
    });
  });

  test("editing keeps Update disabled until a change, and a new slug moves the page", async ({
    page,
  }) => {
    const { leaf } = await createProductKnowledgeCategories();
    const productKnowledge = await seedProductKnowledge({
      category: leaf.slug,
    });
    const original = await getProductKnowledge(productKnowledge.slug);
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const newName = `E2E Renamed bandage ${stamp}`;
    const newSlug = `e2e-renamed-${stamp}`;
    const nameField = page.getByRole("textbox", {
      name: "Name *",
      exact: true,
    });
    const slugField = page.getByRole("textbox", {
      name: "Slug *",
      exact: true,
    });
    const update = page.getByRole("button", { name: "Update", exact: true });

    await test.step("Edit on the row opens the form with the saved details and Update unavailable", async () => {
      await openCategory(page, leaf.slug);
      await listRow(page, productKnowledge.name)
        .getByRole("link", { name: "Edit" })
        .click();
      await expect(page).toHaveURL(
        `${productKnowledgePath(productKnowledge.slug)}/edit`,
      );
      await expect(
        page.getByRole("heading", { name: "Edit Product Knowledge" }),
      ).toBeVisible();
      await expect(nameField).toHaveValue(productKnowledge.name);
      await expect(slugField).toHaveValue(original.slug_config.slug_value);
      await expect(update).toBeDisabled();
    });

    await test.step("A new slug and name are saved and the page moves to the new slug", async () => {
      await nameField.fill(newName);
      await expect(update).toBeEnabled();
      // In the edit form the name no longer fills the slug.
      await expect(slugField).toHaveValue(original.slug_config.slug_value);
      await slugField.fill(newSlug);
      await update.click();
      await expectToast(page, "Product knowledge updated successfully");
      await expect(page).toHaveURL(
        productKnowledgePath(`f-${facilityId}-${newSlug}`),
      );
      await expect(
        page.getByRole("heading", { name: newName, exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(
        page.getByRole("heading", { name: newName, exact: true }),
      ).toBeVisible();
    });

    await test.step("The old address no longer opens it", async () => {
      await page.goto(productKnowledgePath(productKnowledge.slug));
      await expect(
        page.getByText("Product Knowledge Not Found", { exact: true }),
      ).toBeVisible();
    });

    await test.step("The category lists it under the new name", async () => {
      await openCategory(page, leaf.slug);
      await expect(listRows(page)).toHaveCount(1);
      await expect(listRow(page, newName)).toBeVisible();
    });
  });

  test("retiring hides the entry everywhere except the Retired filter, and Active brings it back", async ({
    page,
  }) => {
    test.slow();
    const { leaf } = await createProductKnowledgeCategories();
    const productKnowledge = await seedProductKnowledge({
      category: leaf.slug,
    });
    const deleteButton = page.getByRole("button", {
      name: "Delete",
      exact: true,
    });

    await test.step("Delete asks to confirm and retires it", async () => {
      await openCategory(page, leaf.slug);
      await listRow(page, productKnowledge.name)
        .getByRole("link", { name: "View" })
        .click();
      await expect(statusBadge(page, productKnowledge.name)).toHaveText(
        "Active",
      );
      await deleteButton.click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText(
        `Are you sure you want to delete ${productKnowledge.name}?`,
      );
      const list = waitForApiList(
        page,
        "/product_knowledge/",
        (params) =>
          params.get("category") === leaf.slug &&
          params.get("status") === "active",
      );
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expectToast(page, "Product knowledge deleted successfully");
      await expect(page).toHaveURL(categoryUrl(leaf.slug));
      await list;
      expect((await getProductKnowledge(productKnowledge.slug)).status).toBe(
        "retired",
      );
    });

    await test.step("Only the Retired filter lists it", async () => {
      await expect(
        page.getByText("No product knowledges found!", { exact: true }),
      ).toBeVisible();
      await filterByStatus(page, leaf.slug, "Retired");
      await expect(listRows(page)).toHaveCount(1);
      await expect(listRow(page, productKnowledge.name)).toContainText(
        "Retired",
      );
    });

    await test.step("A retired entry has no Delete", async () => {
      await listRow(page, productKnowledge.name)
        .getByRole("link", { name: "View" })
        .click();
      await expect(statusBadge(page, productKnowledge.name)).toHaveText(
        "Retired",
      );
      await expect(page.getByRole("link", { name: "Edit" })).toBeVisible();
      await expect(deleteButton).toHaveCount(0);
    });

    await test.step("The product knowledge picker does not offer it", async () => {
      await expectPickerOffers(page, productKnowledge, false);
    });

    await test.step("Setting the status back to Active reactivates it", async () => {
      await page.goto(`${productKnowledgePath(productKnowledge.slug)}/edit`);
      await expect(page.getByRole("combobox", { name: "Status" })).toHaveText(
        "Retired",
      );
      await chooseOption(page, "Status", "Active");
      await page.getByRole("button", { name: "Update", exact: true }).click();
      await expectToast(page, "Product knowledge updated successfully");
      await expect(page).toHaveURL(productKnowledgePath(productKnowledge.slug));
      await expect(statusBadge(page, productKnowledge.name)).toHaveText(
        "Active",
      );
      await expect(deleteButton).toBeVisible();
    });

    await test.step("It is back in the category and the picker", async () => {
      await openCategory(page, leaf.slug);
      await expect(listRow(page, productKnowledge.name)).toContainText(
        "Active",
      );
      await expectPickerOffers(page, productKnowledge, true);
    });
  });

  test("search finds an entry by its alternate name in its category and across categories", async ({
    page,
  }) => {
    const { leaf } = await createProductKnowledgeCategories();
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const tradeName = `Zyntrax ${stamp}`;
    const productKnowledge = await seedProductKnowledge({
      category: leaf.slug,
      name: `E2E Generic swab ${stamp}`,
      names: [{ name_type: "trade_name", name: tradeName }],
    });
    const other = await seedProductKnowledge({ category: leaf.slug });

    await test.step("Search products in the category matches the trade name", async () => {
      await openCategory(page, leaf.slug);
      await expect(listRows(page)).toHaveCount(2);
      const search = waitForApiList(
        page,
        "/product_knowledge/",
        (params) =>
          params.get("category") === leaf.slug &&
          params.get("alternate_names") === tradeName,
      );
      await page.getByPlaceholder("Search products").fill(tradeName);
      await search;
      await expect(listRow(page, productKnowledge.name)).toBeVisible();
      await expect(listRow(page, other.name)).toHaveCount(0);
    });

    await test.step("The search on the categories page lists it under Items", async () => {
      await page.goto(`/facility/${facilityId}/settings/product_knowledge`);
      const search = waitForApiList(
        page,
        "/product_knowledge/",
        (params) => params.get("alternate_names") === tradeName,
      );
      await page.getByPlaceholder("Search", { exact: true }).fill(tradeName);
      await search;
      await expect(
        page.getByRole("heading", { name: "Items", exact: true }),
      ).toBeVisible();
      const item = page.getByRole("heading", {
        name: productKnowledge.name,
        exact: true,
      });
      await expect(item).toBeVisible();
      await item.click();
      await expect(page).toHaveURL(productKnowledgePath(productKnowledge.slug));
      await expect(page.getByText(tradeName, { exact: true })).toBeVisible();
      await expect(page.getByText("Trade Name", { exact: true })).toBeVisible();
    });
  });

  test("the categories page explains when the facility has no categories", async ({
    page,
  }) => {
    // Every facility in the fixtures has categories, so the category list
    // answers empty here.
    await page.route("**/api/v1/facility/*/resource_category/**", (route) => {
      const url = new URL(route.request().url());
      if (
        route.request().method() === "GET" &&
        url.searchParams.get("resource_type") === "product_knowledge" &&
        !url.searchParams.get("parent")
      ) {
        return route.fulfill({ json: { count: 0, results: [] } });
      }
      return route.fallback();
    });
    await page.goto(`/facility/${facilityId}/settings/product_knowledge`);
    await expect(
      page.getByText("No categories found for this resource type", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText("Create your first category to get started", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add Product Knowledge" }),
    ).toBeHidden();
  });

  // Expected: the product type of a consumable reads "Consumable" (en.json
  // key `consumable`), like "Medication" and "Nutritional Product". Actual:
  // en.json has had no `consumable` key since 7a7297ad4, so `t(type)` shows
  // the raw key "consumable" in the form (ProductKnowledgeForm.tsx:438), the
  // category list (ProductKnowledgeListComponent.tsx:153) and the page
  // (ProductKnowledgeView.tsx:195).
  test.fixme("a consumable shows the product type Consumable", async ({
    page,
  }) => {
    const { leaf } = await createProductKnowledgeCategories();
    const productKnowledge = await seedProductKnowledge({
      category: leaf.slug,
      productType: "consumable",
    });

    await openCategory(page, leaf.slug);
    await expect(listRow(page, productKnowledge.name)).toContainText(
      "Consumable",
    );
    await page.goto(productKnowledgePath(productKnowledge.slug));
    await expect(page.getByText("Consumable", { exact: true })).toBeVisible();
    await page.goto(`${categoryPath(leaf.slug)}/new`);
    await page.getByRole("combobox", { name: "Product Type" }).click();
    await expect(page.getByRole("option")).toHaveText([
      "Medication",
      "Nutritional Product",
      "Consumable",
    ]);
  });

  // Expected: a product knowledge saved without a product definition (every
  // consumable created with Remove Definition) opens in the edit form with
  // Add Definition, and Update saves a change to another field. Actual: the
  // form's field array for intended routes (ProductKnowledgeForm.tsx:261)
  // turns the empty definition into { intended_routes: [] }, so the section
  // opens (line 861) and Update stops at "Required" under Dosage Form until
  // the user selects Remove Definition again.
  test.fixme("editing a product knowledge without a definition saves without removing it again", async ({
    page,
  }) => {
    const { leaf } = await createProductKnowledgeCategories();
    const productKnowledge = await seedProductKnowledge({
      category: leaf.slug,
      productType: "consumable",
    });
    const newName = `E2E Renamed consumable ${faker.string.alphanumeric(8)}`;

    await page.goto(`${productKnowledgePath(productKnowledge.slug)}/edit`);
    await expect(
      page.getByRole("textbox", { name: "Name *", exact: true }),
    ).toHaveValue(productKnowledge.name);
    await expect(
      page.getByRole("button", { name: "Add Definition" }),
    ).toBeVisible();
    await page
      .getByRole("textbox", { name: "Name *", exact: true })
      .fill(newName);
    await page.getByRole("button", { name: "Update", exact: true }).click();
    await expectToast(page, "Product knowledge updated successfully");
    await expect(
      page.getByRole("heading", { name: newName, exact: true }),
    ).toBeVisible();
  });
});
