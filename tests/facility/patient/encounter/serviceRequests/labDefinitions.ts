import { faker } from "@faker-js/faker";
import {
  copySpecimenDefinition,
  FIXTURE_ACTIVITY_CODE,
  RESOURCE_CATEGORY_SLUG,
  uniqueSlugValue,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import { apiList, apiRequest } from "tests/helper/api";

import { LAB_TEST_REPORT_CODE } from "./labTest";
import {
  type ActivityDefinition,
  type Coding,
  LAB_SERVICE,
  type LabOrder,
  locationIdByName,
} from "./specimen";

/**
 * Lab and imaging tests that a spec creates for itself (as the admin, through
 * the API), for the cases the fixture tests can't show: several specimens, a
 * panel with component results, highlighted interpretations and an imaging
 * study without specimens or results. Like the fixture tests they are
 * performed at the fixture lab by the fixture lab service.
 */

/** A numeric range of an interpretation rule, in the API's shape. */
export interface RangeSeed {
  display: string;
  min?: number;
  max?: number;
  highlight?: boolean;
}

/** One rule (qualified range) of an observation definition. */
export interface RuleSeed {
  ranges: RangeSeed[];
  /** The rule's Fallback interpretation (`default_interpretation`). */
  fallback?: { display: string; highlight?: boolean };
}

export function qualifiedRanges(rules: RuleSeed[]) {
  return rules.map(({ ranges, fallback }) => ({
    conditions: [],
    ranges: ranges.map(({ display, min, max, highlight }) => ({
      interpretation: { display, ...(highlight ? { highlight: true } : {}) },
      min,
      max,
    })),
    ...(fallback
      ? {
          default_interpretation: {
            display: fallback.display,
            ...(fallback.highlight ? { highlight: true } : {}),
          },
        }
      : {}),
  }));
}

/** A component of a panel observation definition. */
export interface ComponentSeed {
  code: Coding;
  unit: Coding;
  rules: RuleSeed[];
}

/**
 * Creates an observation definition. A `components` definition is a panel:
 * its result is entered and shown per component.
 */
export async function createObservationDefinitionSeed(
  facilityId: string,
  {
    title,
    dataType = "quantity",
    unit,
    rules = [],
    components = [],
    code = LAB_TEST_REPORT_CODE,
  }: {
    title: string;
    dataType?: "quantity" | "string" | "decimal";
    unit?: Coding;
    rules?: RuleSeed[];
    components?: ComponentSeed[];
    code?: Coding;
  },
): Promise<{ slug: string; title: string }> {
  return apiRequest("POST", "/api/v1/observation_definition/", {
    facility: facilityId,
    title,
    slug_value: uniqueSlugValue("e2e-obs"),
    description: "E2E lab result",
    status: "active",
    category: "laboratory",
    permitted_data_type: dataType,
    permitted_unit: unit ?? null,
    code,
    body_site: null,
    method: null,
    component: components.map((component) => ({
      code: component.code,
      permitted_data_type: "quantity",
      permitted_unit: component.unit,
      qualified_ranges: qualifiedRanges(component.rules),
    })),
    qualified_ranges: qualifiedRanges(rules),
  });
}

async function healthcareServiceId(facilityId: string): Promise<string> {
  const services = await apiList<{ id: string; name: string }>(
    `/api/v1/facility/${facilityId}/healthcare_service/?name=${encodeURIComponent(LAB_SERVICE)}&limit=50`,
  );
  const service = services.find(({ name }) => name === LAB_SERVICE);
  if (!service) throw new Error(`No healthcare service named "${LAB_SERVICE}"`);
  return service.id;
}

/**
 * Creates an activity definition performed at the fixture lab and returns it
 * as the API reads it. `specimens` are fixture specimen definition slug values
 * (e.g. "lipid-panel-blood-specimen"); each is copied, so the test's tubes are
 * its own. `observations` are observation definition slugs. With
 * `inLabTestsCategory` the Service Request form lists it under the fixture
 * "Lab Tests" category.
 */
export async function createLabDefinition(
  facilityId: string,
  {
    prefix = "E2E Lab Test",
    classification = "laboratory",
    specimens = [],
    observations = [],
    reportCode = LAB_TEST_REPORT_CODE,
    inLabTestsCategory = false,
  }: {
    prefix?: string;
    classification?: string;
    specimens?: string[];
    observations?: string[];
    reportCode?: Coding;
    inLabTestsCategory?: boolean;
  },
): Promise<ActivityDefinition> {
  const suffix = faker.string.alphanumeric(8).toLowerCase();
  const [copies, locationId, serviceId] = await Promise.all([
    Promise.all(
      specimens.map((from, index) =>
        copySpecimenDefinition(facilityId, {
          from,
          title: `E2E Specimen ${index + 1} ${suffix}`,
        }),
      ),
    ),
    locationIdByName(facilityId),
    healthcareServiceId(facilityId),
  ]);
  const created = await apiRequest<{ slug: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/activity_definition/`,
    {
      title: `${prefix} ${suffix}`,
      slug_value: uniqueSlugValue("e2e-lab"),
      category: inLabTestsCategory
        ? `f-${facilityId}-${RESOURCE_CATEGORY_SLUG}`
        : null,
      status: "active",
      description: "E2E test",
      usage: "Seeded by the Playwright suite",
      classification,
      kind: "service_request",
      code: FIXTURE_ACTIVITY_CODE,
      body_site: null,
      derived_from_uri: null,
      diagnostic_report_codes: [reportCode],
      healthcare_service: serviceId,
      charge_item_definitions: [],
      specimen_requirements: copies.map(({ slug }) => slug),
      observation_result_requirements: observations,
      locations: [locationId],
    },
  );
  return apiRequest<ActivityDefinition>(
    "GET",
    `/api/v1/facility/${facilityId}/activity_definition/${created.slug}/`,
  );
}

/**
 * Orders `definition` for an encounter as `orderActivityDefinition` does (as
 * the admin), but with `requesterId` as the requesting practitioner.
 */
export async function orderRequestedBy(
  facilityId: string,
  encounterId: string,
  definition: ActivityDefinition,
  requesterId: string,
): Promise<LabOrder> {
  const created = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/service_request/apply_activity_definition/`,
    {
      activity_definition: definition.slug,
      encounter: encounterId,
      service_request: {
        title: definition.title,
        status: "active",
        intent: "order",
        priority: "routine",
        category: definition.classification,
        do_not_perform: false,
        note: null,
        code: definition.code,
        body_site: definition.body_site,
        occurance: null,
        patient_instruction: null,
        requester: requesterId,
        locations: definition.locations.map(({ id }) => id),
      },
    },
  );
  return {
    id: created.id,
    title: definition.title,
    facilityId,
    encounterId,
    definition,
  };
}
