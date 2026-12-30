import { faker } from "@faker-js/faker";
import {
  copySpecimenDefinition,
  FIXTURE_ACTIVITY_CODE,
  RESOURCE_CATEGORY_SLUG,
  uniqueSlugValue,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import type { SeedRange } from "tests/facility/settings/observationDefinition/observationDefinitionSeed";
import { apiList, apiRequest } from "tests/helper/api";

import {
  type ActivityDefinition,
  type Coding,
  LAB_SERVICE,
  locationIdByName,
} from "./specimen";

/**
 * A lab test that a spec creates for itself, so that it does not depend on
 * how the fixture panels are coded: one specimen (a copy of the fixture
 * Lipid Panel tube), one quantity result with a unit and ranges, and a
 * report code of its own. It is performed at the fixture lab location by the
 * fixture lab service, like the fixture tests. Specs read the titles they
 * assert from here.
 */
export interface LabTest {
  definition: ActivityDefinition;
  /** The report code's display: the title of the report's cards. */
  report: string;
  /** The result's title: its input's label and its row in the results. */
  result: string;
  /** The result's unit; its code is shown beside the input. */
  unit: Coding;
}

/** The report code of a created lab test (LOINC). */
export const LAB_TEST_REPORT_CODE: Coding = {
  system: "http://loinc.org",
  code: "2093-3",
  display: "Cholesterol [Mass/volume] in Serum or Plasma",
};

/** The result's default unit (UCUM). */
export const MG_PER_DL: Coding = {
  system: "http://unitsofmeasure.org",
  code: "mg/dL",
  display: "milligram per deciliter",
};

/**
 * The result's default ranges. The pages show them as
 * "Desirable: < 200 Borderline High: 200 - 239 High: > 239".
 */
export const LAB_TEST_RANGES: SeedRange[] = [
  { display: "Desirable", max: 200 },
  { display: "Borderline High", min: 200, max: 239 },
  { display: "High", min: 239 },
];

/**
 * Creates a lab test with one result through the API, as the admin. Pass
 * `inLabTestsCategory` to list it under the fixture "Lab Tests" category of
 * the Service Request form; otherwise it has no category, and specs order it
 * through the API (`orderActivityDefinition`).
 */
export async function createSingleResultLabTest(
  facilityId: string,
  {
    unit = MG_PER_DL,
    ranges = LAB_TEST_RANGES,
    inLabTestsCategory = false,
  }: { unit?: Coding; ranges?: SeedRange[]; inLabTestsCategory?: boolean } = {},
): Promise<LabTest> {
  const suffix = faker.string.alphanumeric(8).toLowerCase();

  const [specimen, observation, locationId, serviceId] = await Promise.all([
    copySpecimenDefinition(facilityId, {
      from: "lipid-panel-blood-specimen",
      title: `E2E Blood Specimen ${suffix}`,
    }),
    apiRequest<{ slug: string }>("POST", "/api/v1/observation_definition/", {
      facility: facilityId,
      title: `E2E Cholesterol ${suffix}`,
      slug_value: uniqueSlugValue("e2e-obs"),
      description: "E2E lab test result",
      status: "active",
      category: "laboratory",
      permitted_data_type: "quantity",
      permitted_unit: unit,
      code: LAB_TEST_REPORT_CODE,
      body_site: null,
      method: null,
      component: [],
      qualified_ranges: [
        {
          conditions: [],
          ranges: ranges.map(({ display, min, max }) => ({
            interpretation: { display },
            min,
            max,
          })),
        },
      ],
    }),
    locationIdByName(facilityId),
    healthcareServiceIdByName(facilityId, LAB_SERVICE),
  ]);

  const created = await apiRequest<{ slug: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/activity_definition/`,
    {
      title: `E2E Lab Test ${suffix}`,
      slug_value: uniqueSlugValue("e2e-lab"),
      category: inLabTestsCategory
        ? `f-${facilityId}-${RESOURCE_CATEGORY_SLUG}`
        : null,
      status: "active",
      description: "E2E lab test with one result",
      usage: "Seeded by the Playwright suite",
      classification: "laboratory",
      kind: "service_request",
      code: FIXTURE_ACTIVITY_CODE,
      body_site: null,
      derived_from_uri: null,
      diagnostic_report_codes: [LAB_TEST_REPORT_CODE],
      healthcare_service: serviceId,
      charge_item_definitions: [],
      specimen_requirements: [specimen.slug],
      observation_result_requirements: [observation.slug],
      locations: [locationId],
    },
  );
  const definition = await apiRequest<ActivityDefinition>(
    "GET",
    `/api/v1/facility/${facilityId}/activity_definition/${created.slug}/`,
  );
  return {
    definition,
    report: definition.diagnostic_report_codes[0].display,
    result: definition.observation_result_requirements[0].title,
    unit,
  };
}

async function healthcareServiceIdByName(
  facilityId: string,
  name: string,
): Promise<string> {
  const services = await apiList<{ id: string; name: string }>(
    `/api/v1/facility/${facilityId}/healthcare_service/?name=${encodeURIComponent(name)}&limit=50`,
  );
  const service = services.find((item) => item.name === name);
  if (!service) throw new Error(`No healthcare service named "${name}"`);
  return service.id;
}
