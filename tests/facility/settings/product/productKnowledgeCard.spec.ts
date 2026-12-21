import { expect, type Page, test } from "@playwright/test";
import { SEEDED_MEDICINES } from "tests/helper/inventory";
import { findSeededMedicine } from "tests/helper/medication";
import {
  createProductKnowledgeCategory,
  pickerOption,
  productKnowledgePath,
  searchProductKnowledgePicker,
  seedProductKnowledge,
} from "tests/helper/productKnowledge";
import { createProduct } from "tests/helper/supply";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A nurse opens a batch from Settings > Products. The batch's Product
 * Knowledge card links to the product knowledge only when the facility owns
 * it: the instance catalog has no facility page.
 */

test.use({ storageState: "tests/.auth/nurse.json" });

/** Picks a product knowledge in the Products page's picker and waits for its batches. */
async function filterByProductKnowledge(
  page: Page,
  productKnowledge: { name: string; slug: string },
  search: string,
) {
  await page.goto(`/facility/${getFacilityId()}/settings/product`);
  await page
    .getByRole("combobox")
    .filter({ hasText: "Search Product Knowledge" })
    .click();
  expect(await searchProductKnowledgePicker(page, search)).toContain(
    productKnowledge.name,
  );
  const list = page.waitForResponse((res) => {
    const url = new URL(res.url());
    return (
      res.request().method() === "GET" &&
      url.pathname.endsWith("/product/") &&
      url.searchParams.get("product_knowledge") === productKnowledge.slug
    );
  });
  await pickerOption(page, productKnowledge.name).click();
  expect((await list).ok()).toBe(true);
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("product_knowledge_slug") === productKnowledge.slug,
  );
}

/** The Product Knowledge card of a product's page. */
function productKnowledgeCard(page: Page) {
  return page.locator('[data-slot="card"]').filter({
    has: page
      .locator('[data-slot="card-title"]')
      .getByText("Product Knowledge", { exact: true }),
  });
}

test("a batch of instance product knowledge has no View Details; a facility one opens its page", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const rows = page.getByRole("table").locator("tbody tr");

  await test.step("An instance catalog batch shows type, name and slug without View Details", async () => {
    const paracetamol = await findSeededMedicine(SEEDED_MEDICINES.paracetamol);
    await filterByProductKnowledge(
      page,
      paracetamol,
      SEEDED_MEDICINES.paracetamol.search,
    );
    await expect(rows.first()).toBeVisible();
    // Only the chosen product knowledge's batches are listed.
    for (const name of await rows.locator("td:first-child").allTextContents()) {
      expect(name).toBe(paracetamol.name);
    }
    await rows.first().getByRole("link", { name: "View", exact: true }).click();
    await expect(page).toHaveURL(
      new RegExp(`/facility/${facilityId}/settings/product/[^/?]+$`),
    );
    const card = productKnowledgeCard(page);
    await expect(card).toBeVisible();
    await expect(card.getByText("Medication", { exact: true })).toBeVisible();
    await expect(
      card.getByRole("heading", { name: paracetamol.name, exact: true }),
    ).toBeVisible();
    await expect(
      card.getByText(paracetamol.slug, { exact: true }),
    ).toBeVisible();
    await expect(card.getByRole("link", { name: "View Details" })).toHaveCount(
      0,
    );
  });

  await test.step("A facility product knowledge's batch has View Details, which opens its page", async () => {
    const category = await createProductKnowledgeCategory();
    const productKnowledge = await seedProductKnowledge({
      category: category.slug,
    });
    await createProduct({ productKnowledge, price: null });
    await filterByProductKnowledge(
      page,
      productKnowledge,
      productKnowledge.name,
    );
    await expect(rows).toHaveCount(1);
    await rows.getByRole("link", { name: "View", exact: true }).click();
    const card = productKnowledgeCard(page);
    await expect(
      card.getByRole("heading", { name: productKnowledge.name, exact: true }),
    ).toBeVisible();
    await expect(
      card.getByText(productKnowledge.slug, { exact: true }),
    ).toBeVisible();
    await card.getByRole("link", { name: "View Details" }).click();
    await expect(page).toHaveURL(productKnowledgePath(productKnowledge.slug));
    await expect(
      page.getByRole("heading", { name: productKnowledge.name, exact: true }),
    ).toBeVisible();
  });
});
