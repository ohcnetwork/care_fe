import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createResourceCategory } from "tests/helper/billing";
import {
  categoryPath,
  createProductKnowledgeCategories,
  productKnowledgePath,
  seedProductKnowledge,
} from "tests/helper/productKnowledge";
import { waitForApiList } from "tests/helper/searchParams";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A facility admin gives a product knowledge a product code and moves it to
 * another category from Edit Product Knowledge.
 */

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

/** Opens a category and waits for its (Active) product knowledge list. */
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

test("a product code and a new category are saved from Edit Product Knowledge", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const { parent, leaf: oldCategory } =
    await createProductKnowledgeCategories();
  const newCategory = await createResourceCategory(facilityId, {
    title: `E2E PK other leaf ${faker.string.alphanumeric(8)}`,
    resourceType: "product_knowledge",
    parent: parent.slug,
  });
  const productKnowledge = await seedProductKnowledge({
    category: oldCategory.slug,
  });
  const listRow = (name: string) =>
    page
      .getByRole("table")
      .getByRole("row")
      .filter({ has: page.getByText(name, { exact: true }) });

  await test.step("Pick a product code and another leaf category, then Update", async () => {
    await page.goto(`${productKnowledgePath(productKnowledge.slug)}/edit`);
    await expect(
      page.getByRole("heading", { name: "Edit Product Knowledge" }),
    ).toBeVisible();

    await page
      .getByRole("combobox")
      .filter({ hasText: "Search for product codes" })
      .click();
    const codeSearch = page.getByPlaceholder("Search for product codes");
    await codeSearch.fill("Paracetamol-containing");
    await page
      .getByRole("option", { name: /^Paracetamol-containing product/ })
      .first()
      .click();
    await expect(
      page
        .getByRole("combobox")
        .filter({ hasText: "Paracetamol-containing product" }),
    ).toBeVisible();

    const categoryField = page
      .getByRole("combobox")
      .filter({ hasText: oldCategory.title });
    await categoryField.click();
    await page.getByPlaceholder("Search categories...").fill(newCategory.title);
    await page
      .getByRole("option")
      .filter({ hasText: newCategory.title })
      .click();
    await expect(
      page.getByRole("combobox").filter({ hasText: newCategory.title }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Update", exact: true }).click();
    await expectToast(page, "Product knowledge updated successfully");
    await expect(page).toHaveURL(productKnowledgePath(productKnowledge.slug));
  });

  await test.step("The page shows the code as '<system> | <code>' under the name", async () => {
    const saved = await apiRequest<{
      code: { system: string; code: string; display: string } | null;
      category: { slug: string } | null;
    }>(
      "GET",
      `/api/v1/product_knowledge/${productKnowledge.slug}/?facility=${facilityId}`,
    );
    expect(saved.code).toMatchObject({
      system: "http://snomed.info/sct",
      display: "Paracetamol-containing product",
    });
    expect(saved.category?.slug).toBe(newCategory.slug);
    const heading = page.getByRole("heading", {
      name: productKnowledge.name,
      exact: true,
    });
    await expect(heading).toBeVisible();
    await expect(
      page.getByText(`${saved.code!.system} | ${saved.code!.code}`, {
        exact: true,
      }),
    ).toBeVisible();
  });

  await test.step("The new category lists the entry and the old one no longer does", async () => {
    await openCategory(page, newCategory.slug);
    await expect(listRow(productKnowledge.name)).toBeVisible();
    await openCategory(page, oldCategory.slug);
    await expect(
      page.getByText("No product knowledges found!", { exact: true }),
    ).toBeVisible();
    await expect(listRow(productKnowledge.name)).toHaveCount(0);
  });
});
