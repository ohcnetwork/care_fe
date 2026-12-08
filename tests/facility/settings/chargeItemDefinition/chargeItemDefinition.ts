import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import {
  createChargeItemDefinition,
  createResourceCategory,
  type PriceComponent,
  type SeededDefinition,
} from "tests/helper/billing";

/**
 * Seeding and page helpers for the charge item definition specs. For
 * creating definitions and categories see `tests/helper/billing.ts`.
 */

export type ChargeItemDefinitionStatus = "draft" | "active" | "retired";

/** A charge item definition as the retrieve endpoint returns it. */
export interface ChargeItemDefinitionRead {
  id: string;
  slug: string;
  title: string;
  status: ChargeItemDefinitionStatus;
  can_edit_charge_item: boolean;
  slug_config: { slug_value: string };
  category: { slug: string; title: string } | null;
  price_components: PriceComponent[];
  discount_configuration: unknown;
  tags: { id: string; display: string }[];
}

/** Reads a charge item definition by its full slug. */
export function getChargeItemDefinition(
  facilityId: string,
  slug: string,
): Promise<ChargeItemDefinitionRead> {
  return apiRequest(
    "GET",
    `/api/v1/facility/${facilityId}/charge_item_definition/${slug}/`,
  );
}

/** Sets a definition's status, as Delete (retire) does in the app. */
export async function setChargeItemDefinitionStatus(
  facilityId: string,
  slug: string,
  status: ChargeItemDefinitionStatus,
): Promise<void> {
  const definition = await getChargeItemDefinition(facilityId, slug);
  await apiRequest(
    "PUT",
    `/api/v1/facility/${facilityId}/charge_item_definition/${slug}/`,
    {
      ...definition,
      status,
      category: definition.category?.slug ?? null,
      slug_value: definition.slug_config.slug_value,
      discount_configuration: null,
    },
  );
}

/** Lists the facility's charge item definitions titled exactly `title`. */
export async function findChargeItemDefinitions(
  facilityId: string,
  title: string,
): Promise<{ slug: string; status: string }[]> {
  const params = new URLSearchParams({ title, limit: "50" });
  const { results } = await apiRequest<{
    results: { slug: string; title: string; status: string }[];
  }>("GET", `/api/v1/facility/${facilityId}/charge_item_definition/?${params}`);
  return results.filter((definition) => definition.title === title);
}

/** A new charge item category (leaf) for one spec's definitions. */
export function createChargeItemCategory(
  facilityId: string,
  title = `E2E CID category ${faker.string.alphanumeric(8)}`,
  parent?: string,
): Promise<SeededDefinition> {
  return createResourceCategory(facilityId, {
    title,
    resourceType: "charge_item_definition",
    parent,
  });
}

/** A new Active definition in a new category of its own. */
export async function seedDefinitionInCategory(
  facilityId: string,
  prefix: string,
  opts: Omit<Parameters<typeof createChargeItemDefinition>[1], "title"> = {},
): Promise<{ category: SeededDefinition; definition: SeededDefinition }> {
  const category = await createChargeItemCategory(facilityId);
  const definition = await createChargeItemDefinition(facilityId, {
    title: `${prefix} ${faker.string.alphanumeric(8)}`,
    category: category.slug,
    ...opts,
  });
  return { category, definition };
}

/** The URL of a charge item category's page. */
export function categoryUrl(facilityId: string, categorySlug: string): string {
  return `/facility/${facilityId}/settings/charge_item_definitions/categories/${categorySlug}`;
}

/** The URL of a charge item definition's detail page. */
export function definitionUrl(facilityId: string, slug: string): string {
  return `/facility/${facilityId}/settings/charge_item_definitions/${slug}`;
}

/** Opens a category page and waits for its definition list to settle. */
export async function openCategory(
  page: Page,
  facilityId: string,
  categorySlug: string,
  search = "",
): Promise<void> {
  const params = search ? `?search=${encodeURIComponent(search)}` : "";
  await page.goto(`${categoryUrl(facilityId, categorySlug)}${params}`);
  await expect(page.getByPlaceholder("Search definitions")).toBeVisible();
}

/** The row of a definition in a category's table. */
export function definitionRow(page: Page, title: string): Locator {
  return page.getByRole("table").getByRole("row").filter({ hasText: title });
}

/** A tax of the deployment's tax codes, e.g. CGST at `factor` per cent. */
export function taxComponent(
  code: "cgst" | "sgst" | "igst" | "gst",
  factor: string,
): PriceComponent {
  return {
    monetary_component_type: "tax",
    code: {
      system: "http://ohc.network/codes/monetary/tax",
      code,
      display: code.toUpperCase(),
    },
    factor,
  };
}

interface ResourceCategoryRead {
  slug: string;
  title: string;
  configured_monetary_components: PriceComponent[];
  calculated_monetary_components: PriceComponent[];
}

/** Reads a resource category, with its monetary components. */
export function getResourceCategory(
  facilityId: string,
  slug: string,
): Promise<ResourceCategoryRead> {
  return apiRequest(
    "GET",
    `/api/v1/facility/${facilityId}/resource_category/${slug}/`,
  );
}

/** Sets a charge item category's taxes and discounts, as its sheet does. */
export function setCategoryMonetaryComponents(
  facilityId: string,
  slug: string,
  components: PriceComponent[],
): Promise<ResourceCategoryRead> {
  return apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/resource_category/${slug}/set_monetary_components/`,
    components,
  );
}

/** The card of a category in a category list, by its title. */
export function categoryCard(page: Page, title: string): Locator {
  return page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
}

/**
 * Opens the charge item definitions root, finds a top-level category with
 * the search box, and opens an item of its card menu ("Edit" or "Set
 * Monetary Components").
 */
export async function openCategoryMenuItem(
  page: Page,
  facilityId: string,
  title: string,
  item: "Edit" | "Set Monetary Components",
): Promise<void> {
  await page.goto(`/facility/${facilityId}/settings/charge_item_definitions`);
  await page.getByPlaceholder("Search", { exact: true }).fill(title);
  const card = categoryCard(page, title);
  await card.getByRole("button").click();
  await page.getByRole("menuitem", { name: item }).click();
}
