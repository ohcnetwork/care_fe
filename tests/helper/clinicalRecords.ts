import { getFacilityId } from "tests/support/facilityId";

import { adminApiHeaders, apiBaseUrl } from "./questionnaireV2";

/**
 * API seeding and reads for allergies, symptoms and diagnoses, as the admin
 * superuser. Seed on a throwaway patient (`createQuestionnaireEncounter`):
 * these records are patient-wide, so they show on every encounter of the
 * patient.
 */

export interface Coding {
  system: string;
  code: string;
  display: string;
}

/** Allergy, symptom and diagnosis value sets the clinical forms search. */
export const CLINICAL_VALUE_SETS = {
  allergy: "system-allergy-code",
  symptom: "system-symptom-code",
  diagnosis: "system-condition-code",
} as const;

async function api<T>(path: string, method = "GET", body?: unknown) {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method,
    headers: adminApiHeaders(),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    throw new Error(
      `${method} ${path} failed: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as T;
}

/**
 * The code at `index` (0-based) of a value set, in the order its search
 * lists codes for an empty query. Use different indexes for records that
 * must not share a code.
 */
export async function nthValueSetCoding(
  slug: string,
  index: number,
  facilityId = getFacilityId(),
): Promise<Coding> {
  const { results } = await api<{ results: Coding[] }>(
    "/api/v1/valueset/expand_slug/",
    "POST",
    { slug, facility: facilityId, search: "", count: index + 1 },
  );
  const coding = results[index];
  if (!coding?.display) {
    throw new Error(`${slug} has no code at index ${index}`);
  }
  return {
    system: coding.system,
    code: coding.code,
    display: coding.display,
  };
}

/** The display of the code at `index` of a value set (see {@link nthValueSetCoding}). */
export async function nthValueSetDisplay(
  slug: string,
  index: number,
  facilityId = getFacilityId(),
): Promise<string> {
  return (await nthValueSetCoding(slug, index, facilityId)).display;
}

export interface AllergyRecord {
  id: string;
  encounter: string;
  code: Coding;
  category: string;
  criticality: string;
  clinical_status: string;
  verification_status: string;
  allergy_intolerance_type: string;
  note?: string | null;
  last_occurrence?: string | null;
  recorded_date?: string | null;
  onset?: { onset_datetime?: string | null };
  created_date: string;
  modified_date: string;
}

export interface SeedAllergyOptions {
  /** Defaults to the first code of the allergy value set. */
  code?: Coding;
  category?: "food" | "medication" | "environment" | "biologic";
  criticality?: "low" | "high" | "unable_to_assess";
  clinicalStatus?: "active" | "inactive" | "resolved";
  verificationStatus?:
    "unconfirmed" | "presumed" | "confirmed" | "refuted" | "entered_in_error";
  type?: "allergy" | "intolerance";
  note?: string;
  /** ISO date-time. */
  lastOccurrence?: string;
  /** ISO date-time. */
  onsetDateTime?: string;
}

/**
 * Records an allergy on an encounter through the allergy upsert API (the
 * call the allergy form makes). Defaults: a confirmed, active, low
 * criticality medication allergy.
 */
export async function seedAllergy(
  patientId: string,
  encounterId: string,
  {
    code,
    category = "medication",
    criticality = "low",
    clinicalStatus = "active",
    verificationStatus = "confirmed",
    type = "allergy",
    note,
    lastOccurrence,
    onsetDateTime,
  }: SeedAllergyOptions = {},
): Promise<AllergyRecord> {
  const [allergy] = await api<AllergyRecord[]>(
    `/api/v1/patient/${patientId}/allergy_intolerance/upsert/`,
    "POST",
    {
      datapoints: [
        {
          encounter: encounterId,
          code:
            code ?? (await nthValueSetCoding(CLINICAL_VALUE_SETS.allergy, 0)),
          category,
          criticality,
          clinical_status: clinicalStatus,
          verification_status: verificationStatus,
          allergy_intolerance_type: type,
          ...(note !== undefined ? { note } : {}),
          ...(lastOccurrence ? { last_occurrence: lastOccurrence } : {}),
          ...(onsetDateTime
            ? { onset: { onset_datetime: onsetDateTime, note: "" } }
            : {}),
        },
      ],
    },
  );
  return allergy;
}

/**
 * A patient's allergies, newest change first. `query` adds list filters such
 * as `encounter`, `clinical_status` or `exclude_verification_status`.
 */
export async function listAllergies(
  patientId: string,
  query: Record<string, string> = {},
): Promise<AllergyRecord[]> {
  const search = new URLSearchParams({ limit: "100", ...query });
  return (
    await api<{ results: AllergyRecord[] }>(
      `/api/v1/patient/${patientId}/allergy_intolerance/?${search}`,
    )
  ).results;
}

export interface ConditionRecord {
  id: string;
  encounter: string;
  code: Coding;
  category: string;
  clinical_status: string;
  verification_status: string;
  severity: string;
  note?: string | null;
  onset?: { onset_datetime?: string | null };
  created_date: string;
  modified_date: string;
}

export interface SeedConditionOptions {
  /** Defaults to the first code of the symptom or diagnosis value set. */
  code?: Coding;
  clinicalStatus?:
    | "active"
    | "recurrence"
    | "relapse"
    | "inactive"
    | "remission"
    | "resolved"
    | "unknown";
  verificationStatus?:
    | "unconfirmed"
    | "provisional"
    | "differential"
    | "confirmed"
    | "refuted"
    | "entered_in_error";
  severity?: "mild" | "moderate" | "severe";
  note?: string;
  /** ISO date-time, not in the future. */
  onsetDateTime?: string;
}

async function seedCondition(
  kind: "symptom" | "diagnosis",
  patientId: string,
  encounterId: string,
  category: string,
  {
    code,
    clinicalStatus = "active",
    verificationStatus = "confirmed",
    severity,
    note,
    onsetDateTime,
  }: SeedConditionOptions,
): Promise<ConditionRecord> {
  return api<ConditionRecord>(`/api/v1/patient/${patientId}/${kind}/`, "POST", {
    encounter: encounterId,
    category,
    code: code ?? (await nthValueSetCoding(CLINICAL_VALUE_SETS[kind], 0)),
    clinical_status: clinicalStatus,
    verification_status: verificationStatus,
    ...(severity ? { severity } : {}),
    ...(note !== undefined ? { note } : {}),
    ...(onsetDateTime ? { onset: { onset_datetime: onsetDateTime } } : {}),
  });
}

/**
 * Records a symptom on an encounter through the API. Defaults: active and
 * confirmed, with the first symptom code.
 */
export function seedSymptom(
  patientId: string,
  encounterId: string,
  options: SeedConditionOptions = {},
): Promise<ConditionRecord> {
  return seedCondition(
    "symptom",
    patientId,
    encounterId,
    "problem_list_item",
    options,
  );
}

/**
 * Records a diagnosis on an encounter through the API: an encounter
 * diagnosis, or with `chronic: true` a chronic condition. Defaults: active
 * and confirmed, with the first condition code.
 */
export function seedDiagnosis(
  patientId: string,
  encounterId: string,
  {
    chronic = false,
    ...options
  }: SeedConditionOptions & { chronic?: boolean } = {},
): Promise<ConditionRecord> {
  return seedCondition(
    "diagnosis",
    patientId,
    encounterId,
    chronic ? "chronic_condition" : "encounter_diagnosis",
    options,
  );
}

/**
 * A patient's symptoms or diagnoses. `query` adds list filters such as
 * `encounter`, `category`, `clinical_status` or `exclude_verification_status`.
 */
export async function listConditions(
  patientId: string,
  kind: "symptom" | "diagnosis",
  query: Record<string, string> = {},
): Promise<ConditionRecord[]> {
  const search = new URLSearchParams({ limit: "100", ...query });
  return (
    await api<{ results: ConditionRecord[] }>(
      `/api/v1/patient/${patientId}/${kind}/?${search}`,
    )
  ).results;
}
