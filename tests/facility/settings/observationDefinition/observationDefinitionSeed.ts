import { faker } from "@faker-js/faker";
import { apiRequest } from "tests/helper/api";

/**
 * Observation definitions seeded through the API (as the admin), for specs
 * that test editing, retiring and interpreting an existing definition.
 */

/** A LOINC code the fixture lab tests use (Lipid panel with direct LDL). */
export const SEED_LOINC_CODE = {
  system: "http://loinc.org",
  code: "LP97557-0",
  display: "Lipid panel with direct LDL",
};

export interface SeedRange {
  display: string;
  min?: number;
  max?: number;
}

export interface SeedRule {
  title?: string;
  /** Conditions in the API's shape, e.g. `{ metric, operation, value }`. */
  conditions?: Record<string, unknown>[];
  ranges: SeedRange[];
  /** Display of the rule's fallback (default) interpretation. */
  fallback?: string;
}

export interface SeededObservationDefinition {
  id: string;
  title: string;
  /** The full slug (`f-<facility>-<slug value>`) the URLs use. */
  slug: string;
  /** The slug value shown in the form's Slug field. */
  slugValue: string;
  status: string;
}

/** A unique title and slug value for a seeded definition. */
export function uniqueObservationTitle(prefix = "E2E Observation") {
  const suffix = faker.string.alphanumeric(8).toLowerCase();
  return { title: `${prefix} ${suffix}`, slugValue: `e2e-obs-${suffix}` };
}

/** Creates an observation definition (Integer unless `dataType` says otherwise). */
export async function createObservationDefinition(
  facilityId: string,
  {
    title,
    slugValue,
    status = "active",
    rules = [],
    description = "E2E observation definition",
    dataType = "integer",
  }: {
    title?: string;
    slugValue?: string;
    status?: "active" | "draft" | "retired" | "unknown";
    rules?: SeedRule[];
    description?: string;
    dataType?: "integer" | "decimal" | "quantity";
  } = {},
): Promise<SeededObservationDefinition> {
  const unique = uniqueObservationTitle();
  const created = await apiRequest<{
    id: string;
    title: string;
    slug: string;
    status: string;
    slug_config: { slug_value: string };
  }>("POST", "/api/v1/observation_definition/", {
    facility: facilityId,
    title: title ?? unique.title,
    slug_value: slugValue ?? unique.slugValue,
    description,
    status,
    category: "laboratory",
    permitted_data_type: dataType,
    code: SEED_LOINC_CODE,
    body_site: null,
    method: null,
    component: [],
    qualified_ranges: rules.map((rule) => ({
      title: rule.title,
      conditions: rule.conditions ?? [],
      ranges: rule.ranges.map(({ display, min, max }) => ({
        interpretation: { display },
        min,
        max,
      })),
      ...(rule.fallback
        ? { default_interpretation: { display: rule.fallback } }
        : {}),
    })),
  });
  return {
    id: created.id,
    title: created.title,
    slug: created.slug,
    slugValue: created.slug_config.slug_value,
    status: created.status,
  };
}

interface ObservationDefinitionRead {
  title: string;
  status: string;
  slug: string;
  slug_config: { slug_value: string };
  qualified_ranges: {
    title?: string;
    ranges: {
      min?: string;
      max?: string;
      interpretation: { display: string };
    }[];
  }[];
}

export function getObservationDefinition(
  facilityId: string,
  slug: string,
): Promise<ObservationDefinitionRead> {
  return apiRequest(
    "GET",
    `/api/v1/observation_definition/${slug}/?facility=${facilityId}`,
  );
}

/** Counts the facility's definitions (any status) whose title contains `title`. */
export async function countObservationDefinitions(
  facilityId: string,
  title: string,
): Promise<number> {
  const { count } = await apiRequest<{ count: number }>(
    "GET",
    `/api/v1/observation_definition/?facility=${facilityId}&title=${encodeURIComponent(title)}`,
  );
  return count;
}
