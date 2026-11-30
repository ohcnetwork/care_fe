import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import { waitForApiList } from "tests/helper/searchParams";

// The product knowledge searches send `alternate_names`, which the API matches
// against the name and the alternate names of a product (`names_cache`).
// `name` matches only the name. The API is mocked with the same rules.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe("Product knowledge search by alternate name", () => {
  let facilityId: string;
  let listPath: string;

  const category = {
    id: faker.string.uuid(),
    slug: "f-medications",
    title: "Medications",
    level_cache: 0,
    has_children: false,
    resource_type: "product_knowledge",
    resource_sub_type: "all:other",
    slug_config: { slug_value: "medications" },
  };
  const product = {
    id: faker.string.uuid(),
    slug: "f-paracetamol-500",
    name: "Paracetamol 500 mg Tablet",
    names: [{ name_type: "trade_name", name: "Crocin" }],
    product_type: "medication",
    status: "active",
    storage_guidelines: [],
    is_instance_level: false,
    category,
  };

  test.beforeEach(async ({ page }) => {
    facilityId = faker.string.uuid();
    listPath = `/facility/${facilityId}/settings/product_knowledge`;

    await page.addInitScript(() => {
      localStorage.setItem("care_access_token", "product-knowledge-test");
      localStorage.setItem("i18nextLng", "en");
    });
    await page.route("**/api/**", (route) => {
      const { pathname, searchParams } = new URL(route.request().url());
      const categoryPath = `/api/v1/facility/${facilityId}/resource_category/`;
      if (pathname === "/api/v1/users/getcurrentuser/") {
        return route.fulfill({
          json: {
            id: faker.string.uuid(),
            username: "product-knowledge",
            first_name: "Product",
            last_name: "Knowledge",
            is_superuser: true,
            permissions: [],
            flags: [],
            organizations: [],
            facilities: [{ id: facilityId, name: "Test Hospital" }],
            preferences: {},
          },
        });
      }
      if (pathname === `/api/v1/facility/${facilityId}/`) {
        return route.fulfill({
          json: {
            id: facilityId,
            name: "Test Hospital",
            features: [],
            permissions: [],
            root_org_permissions: [],
            child_org_permissions: [],
          },
        });
      }
      if (pathname === "/api/v1/plug_config/") {
        return route.fulfill({ json: { configs: [] } });
      }
      if (pathname === categoryPath) {
        const title = searchParams.get("title")?.toLowerCase();
        const results =
          !searchParams.get("parent") &&
          (!title || category.title.toLowerCase().includes(title))
            ? [category]
            : [];
        return route.fulfill({ json: { count: results.length, results } });
      }
      if (pathname === `${categoryPath}${category.slug}/`) {
        return route.fulfill({ json: category });
      }
      if (pathname === "/api/v1/product_knowledge/") {
        const name = searchParams.get("name")?.toLowerCase();
        const alternateName = searchParams
          .get("alternate_names")
          ?.toLowerCase();
        const names = [product.name, ...product.names.map((n) => n.name)];
        const matches =
          (!name || product.name.toLowerCase().includes(name)) &&
          (!alternateName ||
            names.some((n) => n.toLowerCase().includes(alternateName)));
        const results = matches ? [product] : [];
        return route.fulfill({ json: { count: results.length, results } });
      }
      if (pathname === `/api/v1/product_knowledge/${product.slug}/`) {
        return route.fulfill({ json: product });
      }
      return route.fulfill({ json: { count: 0, results: [] } });
    });
  });

  /** Waits for a product knowledge search that sends only `alternate_names`. */
  function waitForAlternateNameSearch(page: Page, term: string) {
    return waitForApiList(
      page,
      "/product_knowledge/",
      (params) => params.get("alternate_names") === term && !params.has("name"),
    );
  }

  test("finds a product by its alternate name in a category", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${listPath}/categories/${category.slug}`);
    const rows = page.getByRole("table").getByRole("row");
    await expect(rows.filter({ hasText: product.name })).toBeVisible();

    const request = waitForAlternateNameSearch(page, "Crocin");
    await page.getByPlaceholder("Search products").fill("Crocin");
    await request;

    await expect(page).toHaveURL(
      (url) => url.searchParams.get("search") === "Crocin",
    );
    await expect(rows.filter({ hasText: product.name })).toBeVisible();
  });

  test("finds a product by its alternate name in the category search", async ({
    page,
  }) => {
    await page.goto(listPath);
    await expect(
      page.getByRole("heading", { name: category.title }),
    ).toBeVisible();

    const request = waitForAlternateNameSearch(page, "Crocin");
    await page.getByPlaceholder("Search", { exact: true }).fill("Crocin");
    await request;

    await expect(page).toHaveURL(
      (url) => url.searchParams.get("searchCategory") === "Crocin",
    );
    await expect(
      page.getByRole("heading", { name: "Items", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: product.name }),
    ).toBeVisible();
  });

  // `ProductKnowledgeSelect` is the picker of the inventory, pharmacy and
  // product pages. The product list uses it as a filter.
  test("finds a product by its alternate name in the product knowledge picker", async ({
    page,
  }) => {
    await page.goto(`/facility/${facilityId}/settings/product`);
    await page
      .getByRole("combobox")
      .filter({ hasText: "Search Product Knowledge" })
      .click();

    const request = waitForAlternateNameSearch(page, "Crocin");
    await page.getByPlaceholder("Search Product Knowledge").fill("Crocin");
    await request;

    const option = page
      .getByRole("option")
      .filter({ has: page.getByText(product.name, { exact: true }) });
    await option.click();
    await expect(page).toHaveURL(
      (url) => url.searchParams.get("product_knowledge_slug") === product.slug,
    );
  });
});
