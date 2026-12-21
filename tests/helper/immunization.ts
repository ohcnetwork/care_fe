import { faker } from "@faker-js/faker";

import type {
  ImmunizationRead,
  ImmunizationWrite,
} from "@/types/emr/immunization/immunization";
import type {
  ImmunizationPolicyCoding,
  ImmunizationPolicyRead,
  ImmunizationPolicyTemplate,
} from "@/types/emr/immunizationPolicy/immunizationPolicy";
import type {
  ImmunizationRecommendationCreate,
  ImmunizationRecommendationRead,
} from "@/types/emr/immunizationRecommendation/immunizationRecommendation";

import { adminApiHeaders, apiBaseUrl } from "./questionnaireV2";

/**
 * Immunization policies, recommendations (the schedule) and records, seeded
 * through the API as the admin superuser.
 */

/** A vaccine code the medication value set accepts. */
export const TEST_VACCINE = {
  system: "http://snomed.info/sct",
  code: "871822003",
  display: "Hepatitis B virus antigen only vaccine product",
} as const satisfies ImmunizationPolicyCoding;

async function api<T>(path: string, method: string, body: unknown) {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method,
    headers: adminApiHeaders(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(
      `${method} ${path} failed: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as T;
}

/**
 * One leaf of a policy template: a dose of {@link TEST_VACCINE} unless
 * `codes` says otherwise. Offsets (`earliest_date`, `due_date`,
 * `overdue_date`) are whole days from the start date the policy is applied
 * with.
 */
export function policyDose(
  dose: Partial<ImmunizationPolicyTemplate> = {},
): ImmunizationPolicyTemplate {
  return { codes: [TEST_VACCINE], is_group: false, children: [], ...dose };
}

/**
 * Creates an immunization policy. With a facility id it is a facility
 * policy; with `null` an instance policy (shared by every facility, and only
 * a superuser may create one). `template` is the policy's root: pass a group
 * (`is_group: true`) whose `children` are doses (see {@link policyDose}).
 */
export async function createPolicy(
  facilityId: string | null,
  template: ImmunizationPolicyTemplate,
  {
    name = `E2E policy ${faker.string.alphanumeric(8)}`,
    description,
  }: { name?: string; description?: string } = {},
): Promise<ImmunizationPolicyRead> {
  return api<ImmunizationPolicyRead>("/api/v1/immunization/policy/", "POST", {
    name,
    ...(description !== undefined ? { description } : {}),
    facility: facilityId,
    policy_template: template,
  });
}

export type RecommendationSeed = Partial<
  Omit<ImmunizationRecommendationCreate, "patient">
>;

/**
 * Adds recommendations (schedule rows) to a patient, one request each, in
 * order. Each defaults to a due, non-group recommendation of
 * {@link TEST_VACCINE}; set `encounter` to tie it to an encounter (a closed
 * encounter then refuses changes to it), and dates as `yyyy-MM-dd`.
 */
export async function addRecommendations(
  patientId: string,
  recommendations: RecommendationSeed[],
): Promise<ImmunizationRecommendationRead[]> {
  const created: ImmunizationRecommendationRead[] = [];
  for (const recommendation of recommendations) {
    created.push(
      await api<ImmunizationRecommendationRead>(
        `/api/v1/patient/${patientId}/immunization/recommendation/`,
        "POST",
        {
          codes: [TEST_VACCINE],
          is_group: false,
          forecast_status: "due",
          ...recommendation,
          patient: patientId,
        },
      ),
    );
  }
  return created;
}

/**
 * Records an immunization on an encounter. Defaults to a completed dose of
 * {@link TEST_VACCINE} given now, from a primary source. Pass
 * `recommendation` to record it against a schedule row (that row is not
 * marked complete by this call).
 */
export async function createRecord(
  patientId: string,
  encounterId: string,
  record: Partial<ImmunizationWrite> = {},
): Promise<ImmunizationRead> {
  return api<ImmunizationRead>(
    `/api/v1/patient/${patientId}/immunization/record/`,
    "POST",
    {
      status: "completed",
      code: TEST_VACCINE,
      primary_source: true,
      occurrence: new Date().toISOString(),
      ...record,
      encounter: encounterId,
    },
  );
}
