import { expect, test } from "@playwright/test";
import { createProductKnowledgeCategory } from "tests/helper/productKnowledge";

import {
  filterSelectButton,
  queryParam,
  recordApiQueries,
  waitForApiList,
  withSearch,
} from "tests/helper/searchParams";
import { selectFromFilterSelect } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The product knowledge pages read their query string with a typed search
// schema (`productKnowledgePageSearch` in `src/lib/router/search/settings.ts`):
// the category search and the filters of the products in a category.

test.describe("Product knowledge search params", () => {
  let facilityId: string;

  test.beforeAll(() => {
    facilityId = getFacilityId();
  });

  const listPath = () => `/facility/${facilityId}/settings/product_knowledge`;

  /**
   * A new category without subcategories. Only such a category lists its
   * product knowledge, and other specs add categories with subcategories
   * that can come first in the list.
   */
  const leafCategorySlug = async () =>
    (await createProductKnowledgeCategory(facilityId)).slug;

  test("writes the product type filter to the URL and the API request", async ({
    page,
  }) => {
    const slug = await leafCategorySlug();
    await page.goto(`${listPath()}/categories/${slug}`);
    await expect(page).toHaveURL(queryParam("status", "active"));

    const request = waitForApiList(
      page,
      "/product_knowledge/",
      (params) =>
        params.get("category") === slug &&
        params.get("product_type") === "consumable",
    );
    await selectFromFilterSelect(page, /product type/i, "^consumable$");
    await request;

    await expect(page).toHaveURL(queryParam("product_type", "consumable"));
    await expect(page).toHaveURL(queryParam("status", "active"));
  });

  test("restores the filters of a category from a bookmarked URL", async ({
    page,
  }) => {
    const slug = await leafCategorySlug();
    const request = waitForApiList(
      page,
      "/product_knowledge/",
      (params) =>
        params.get("category") === slug &&
        params.get("status") === "retired" &&
        params.get("product_type") === "medication",
    );
    await page.goto(
      withSearch(`${listPath()}/categories/${slug}`, {
        status: "retired",
        product_type: "medication",
      }),
    );
    await request;

    await expect(filterSelectButton(page, /status\s*retired/i)).toBeVisible();
    await expect(
      filterSelectButton(page, /product type\s*medication/i),
    ).toBeVisible();
  });

  test("uses the active status in place of invalid filters", async ({
    page,
  }) => {
    const slug = await leafCategorySlug();
    const api = recordApiQueries(page);
    const request = waitForApiList(
      page,
      "/product_knowledge/",
      (params) =>
        params.get("category") === slug &&
        params.get("status") === "active" &&
        params.get("offset") === "0" &&
        !params.has("product_type"),
    );
    await page.goto(
      withSearch(`${listPath()}/categories/${slug}`, {
        status: "bogus",
        product_type: "bogus",
        page: "abc",
      }),
    );
    await request;

    await expect(page).toHaveURL(queryParam("status", "active"));
    await expect(page).not.toHaveURL(/product_type=/);
    api.expectNotSent("bogus");
    api.expectNotSent("abc");
  });
});
