import { faker } from "@faker-js/faker";
import { apiRequest } from "tests/helper/api";

/**
 * Specimen definitions seeded through the API (as the admin), for specs that
 * edit or retire an existing definition.
 */

export interface SeededSpecimenDefinition {
  id: string;
  title: string;
  /** The full slug (`f-<facility>-<slug value>`) the URLs use. */
  slug: string;
  /** The slug value shown in the form's Slug field. */
  slugValue: string;
}

interface SpecimenDefinitionRead {
  id: string;
  title: string;
  status: string;
  slug: string;
  slug_config: { slug_value: string };
}

const specimenPath = (facilityId: string, slug = "") =>
  `/api/v1/facility/${facilityId}/specimen_definition/${slug ? `${slug}/` : ""}`;

/** Creates a urine specimen definition with only the required fields. */
export async function createSpecimenDefinition(
  facilityId: string,
  {
    title,
    status = "active",
  }: { title?: string; status?: "active" | "draft" | "retired" } = {},
): Promise<SeededSpecimenDefinition> {
  const suffix = faker.string.alphanumeric(8).toLowerCase();
  const created = await apiRequest<SpecimenDefinitionRead>(
    "POST",
    specimenPath(facilityId),
    {
      title: title ?? `E2E Specimen ${suffix}`,
      slug_value: `e2e-specimen-${suffix}`,
      description: "E2E specimen definition",
      status,
      type_collected: {
        system: "http://terminology.hl7.org/CodeSystem/v2-0487",
        code: "UR",
        display: "Urine",
      },
      patient_preparation: [],
      collection: null,
      derived_from_uri: null,
      // The API accepts a definition without these, but an update (also the
      // detail page's Delete) requires them, as the form always sends them.
      type_tested: {
        is_derived: false,
        preference: "preferred",
        single_use: false,
      },
    },
  );
  return {
    id: created.id,
    title: created.title,
    slug: created.slug,
    slugValue: created.slug_config.slug_value,
  };
}

export function getSpecimenDefinition(
  facilityId: string,
  slug: string,
): Promise<SpecimenDefinitionRead> {
  return apiRequest("GET", specimenPath(facilityId, slug));
}

/** Counts the facility's definitions (any status) whose title contains `title`. */
export async function countSpecimenDefinitions(
  facilityId: string,
  title: string,
): Promise<number> {
  const { count } = await apiRequest<{ count: number }>(
    "GET",
    `${specimenPath(facilityId)}?title=${encodeURIComponent(title)}`,
  );
  return count;
}
