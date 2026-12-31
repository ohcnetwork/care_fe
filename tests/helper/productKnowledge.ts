import { faker } from "@faker-js/faker";
import { apiList, apiRequest } from "tests/helper/api";
import { createResourceCategory } from "tests/helper/billing";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Page } from "tests/test";

/**
 * Helpers for the Product Knowledge settings specs: fresh categories, product
 * knowledge in a given category and status, and the product knowledge
 * picker (`ProductKnowledgeSelect`) that the supply and product pages share.
 */

export type ProductKnowledgeStatus = "draft" | "active" | "retired";

export interface SeededCategory {
  slug: string;
  title: string;
}

export interface SeededProductKnowledge {
  id: string;
  /** The full slug (`f-<facility>-<slug value>`), used in URLs. */
  slug: string;
  name: string;
}

/**
 * Creates a product knowledge category with one subcategory, both new. Only
 * the subcategory (`leaf`) can hold product knowledge.
 */
export async function createProductKnowledgeCategories(
  facilityId = getFacilityId(),
): Promise<{ parent: SeededCategory; leaf: SeededCategory }> {
  const stamp = faker.string.alphanumeric(8);
  const parent = await createResourceCategory(facilityId, {
    title: `E2E PK group ${stamp}`,
    resourceType: "product_knowledge",
  });
  const leaf = await createResourceCategory(facilityId, {
    title: `E2E PK leaf ${stamp}`,
    resourceType: "product_knowledge",
    parent: parent.slug,
  });
  return {
    parent: { slug: parent.slug, title: parent.title },
    leaf: { slug: leaf.slug, title: leaf.title },
  };
}

/** Creates a product knowledge category with no subcategories. */
export async function createProductKnowledgeCategory(
  facilityId = getFacilityId(),
): Promise<SeededCategory> {
  const category = await createResourceCategory(facilityId, {
    title: `E2E PK category ${faker.string.alphanumeric(8)}`,
    resourceType: "product_knowledge",
  });
  return { slug: category.slug, title: category.title };
}

/** The dosage form "Oral tablet", as the fixture medications have it. */
const ORAL_TABLET = {
  system: "http://snomed.info/sct",
  code: "421026006",
  display: "Oral tablet",
};

/**
 * Creates a product knowledge in a category, Active unless `status` says
 * otherwise. By default it is a medication counted in tablets with the
 * dosage form "Oral tablet"; a consumable is counted in "count" and a
 * nutritional product in "mL", with no product definition. `names` are alternate names, for example a trade name.
 */
export function seedProductKnowledge(opts: {
  category: string;
  status?: ProductKnowledgeStatus;
  productType?: "medication" | "consumable" | "nutritional_product";
  name?: string;
  names?: {
    name_type: "trade_name" | "alias" | "original_name" | "preferred";
    name: string;
  }[];
  facilityId?: string;
}): Promise<SeededProductKnowledge & { status: ProductKnowledgeStatus }> {
  const stamp = faker.string.alphanumeric(10).toLowerCase();
  const productType = opts.productType ?? "medication";
  const [code, display] = {
    medication: ["{tbl}", "tablets"],
    consumable: ["{count}", "count"],
    nutritional_product: ["mL", "milliliter"],
  }[productType];
  return apiRequest("POST", `/api/v1/product_knowledge/`, {
    status: opts.status ?? "active",
    product_type: productType,
    name: opts.name ?? `E2E Catalog item ${stamp}`,
    slug_value: `e2e-pk-${stamp}`,
    facility: opts.facilityId ?? getFacilityId(),
    category: opts.category,
    base_unit: { system: "http://unitsofmeasure.org", code, display },
    names: opts.names ?? [],
    storage_guidelines: [],
    definitional:
      productType === "medication"
        ? { dosage_form: ORAL_TABLET, intended_routes: [] }
        : null,
  });
}

/** Reads a product knowledge by its full slug, as admin. */
export function getProductKnowledge(
  slug: string,
  facilityId = getFacilityId(),
) {
  return apiRequest<{
    id: string;
    slug: string;
    name: string;
    status: ProductKnowledgeStatus;
    product_type: string;
    base_unit: { code: string; display: string };
    definitional: unknown;
    slug_config: { slug_value: string };
  }>("GET", `/api/v1/product_knowledge/${slug}/?facility=${facilityId}`);
}

/** The facility's product knowledge in a category with any status, as admin. */
export function listCategoryProductKnowledge(
  category: string,
  facilityId = getFacilityId(),
) {
  return apiList<{ id: string; name: string; status: string }>(
    `/api/v1/product_knowledge/?facility=${facilityId}&category=${category}&limit=100`,
  );
}

/** A product knowledge category's page in Settings. */
export function categoryPath(
  categorySlug: string,
  facilityId = getFacilityId(),
) {
  return `/facility/${facilityId}/settings/product_knowledge/categories/${categorySlug}`;
}

/**
 * Opens a top-level product knowledge category (e.g. the fixture
 * "Medications") from Settings. It searches first: the list is newest first,
 * and other specs add top-level categories that push the fixture ones off
 * the first page.
 */
export async function openTopLevelCategory(
  page: Page,
  title: string,
  facilityId = getFacilityId(),
) {
  await page.goto(`/facility/${facilityId}/settings/product_knowledge`);
  await page.getByPlaceholder("Search", { exact: true }).fill(title);
  await page.getByRole("heading", { name: title, exact: true }).click();
}

/** A product knowledge's page in Settings. */
export function productKnowledgePath(
  slug: string,
  facilityId = getFacilityId(),
) {
  return `/facility/${facilityId}/settings/product_knowledge/${slug}`;
}

/**
 * Searches the open product knowledge picker for `name` and waits for the
 * search it sends. Returns the names the API sent back, so a spec can check
 * that the search itself (not only the rendering) left an entry out.
 */
export async function searchProductKnowledgePicker(
  page: Page,
  name: string,
): Promise<string[]> {
  const search = page.getByPlaceholder("Search Product Knowledge");
  const response = page.waitForResponse((res) => {
    const url = new URL(res.url());
    return (
      res.request().method() === "GET" &&
      url.pathname.endsWith("/product_knowledge/") &&
      url.searchParams.get("alternate_names") === name
    );
  });
  await search.fill(name);
  const res = await response;
  expect(res.ok()).toBe(true);
  // The pickers ask only for Active product knowledge.
  expect(new URL(res.url()).searchParams.get("status")).toBe("active");
  const body = (await res.json()) as { results: { name: string }[] };
  return body.results.map((result) => result.name);
}

/** The option of a product knowledge in the open picker. */
export function pickerOption(page: Page, name: string) {
  return page
    .getByRole("option")
    .filter({ has: page.getByText(name, { exact: true }) });
}

/**
 * Picks a dosage form in the product knowledge form by its name, and checks
 * the field shows it. Options are named by their display (the code only
 * describes them), and a recently used one is listed again above the
 * results, so the first match is picked.
 */
export async function pickDosageForm(page: Page, dosageForm: string) {
  // Anchored: the picker's search ("Select Dosage Form") is a combobox too,
  // and stays in the page while its popover closes.
  const field = page.getByRole("combobox", { name: /^dosage form/i });
  await field.scrollIntoViewIfNeeded();
  await field.click();
  await page.getByPlaceholder("Select Dosage Form").fill(dosageForm);
  await page
    .getByRole("option", { name: dosageForm, exact: true })
    .first()
    .click();
  await expect(field).toContainText(dosageForm);
}
