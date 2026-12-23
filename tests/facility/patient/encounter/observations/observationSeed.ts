import { faker } from "@faker-js/faker";
import { type Locator, type Page } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { VITAL_CODES } from "tests/helper/observations";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";

/**
 * Data and page helpers for the encounter observation specs (Vitals panel,
 * Observations tab, Observation charts tab and the history panel). Form
 * answers go through `tests/helper/observations.ts`; this file adds
 * observations that a form cannot make (any time, unit or code), value-set
 * choice answers and test results with a normal range.
 */

export const LOINC = "http://loinc.org";
export const UCUM = "http://unitsofmeasure.org";
const INTERPRETATION =
  "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation";

export interface Coding {
  system: string;
  code: string;
  display?: string;
}

export const PER_MIN = { system: UCUM, code: "/min", display: "per minute" };
export const CELSIUS = { system: UCUM, code: "Cel", display: "degree Celsius" };
export const FAHRENHEIT = {
  system: UCUM,
  code: "[degF]",
  display: "degree Fahrenheit",
};
export const PERCENT = { system: UCUM, code: "%", display: "percent" };

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: adminApiHeaders(),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    throw new Error(
      `${path} failed: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as T;
}

/** The encounter's page path, without a tab. */
export function encounterPath(
  facilityId: string,
  patientId: string,
  encounterId: string,
) {
  return `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
}

export interface ObservationEncounter {
  patientId: string;
  encounterId: string;
  /** The encounter's page path, without a tab. */
  path: string;
}

/**
 * A new patient (or `patientId`) with one in-progress encounter of the
 * facility, so the observations of one test never show in another's lists
 * or charts.
 */
export async function newObservationEncounter(
  facilityId: string,
  patientId?: string,
): Promise<ObservationEncounter> {
  const patient = patientId ?? (await createTestPatient("Observations"));
  const encounterId = await createTestEncounter(facilityId, patient);
  return {
    patientId: patient,
    encounterId,
    path: encounterPath(facilityId, patient, encounterId),
  };
}

let adminName: Promise<string> | undefined;

/** The admin's name as the app shows it ("first last"). */
export function adminDisplayName(): Promise<string> {
  adminName ??= api<{ first_name: string; last_name: string }>(
    "/api/v1/users/getcurrentuser/",
  ).then(({ first_name, last_name }) => `${first_name} ${last_name}`);
  return adminName;
}

type EncounterRef = Pick<ObservationEncounter, "patientId" | "encounterId">;

/**
 * Records an observation without a form or a report, through the
 * observation API (a "random" observation, entered by the admin). Unlike a
 * form answer, it can carry any time, code and unit. A code of "" gives an
 * uncoded observation.
 */
export async function recordObservation(
  { patientId, encounterId }: EncounterRef,
  {
    code,
    value,
    unit,
    valueType = "decimal",
    effectiveAt = new Date(),
    note,
  }: {
    code: Coding;
    value: string;
    unit?: Coding;
    valueType?: string;
    effectiveAt?: Date;
    note?: string;
  },
): Promise<{ id: string }> {
  return api(`/api/v1/patient/${patientId}/observation/`, {
    encounter: encounterId,
    main_code: code,
    effective_datetime: effectiveAt.toISOString(),
    value_type: valueType,
    value: unit ? { value, unit } : { value },
    ...(note ? { note } : {}),
  });
}

/** The fixture value set of dose units (mg, g, kg), from the questionnaire setup. */
const DOSE_UNITS_VALUESET = "e2e-dose-units";

export const DOSE_UNIT_CODE = {
  system: LOINC,
  code: "69542-9",
  display: "Dose unit",
} as const;

export const MILLIGRAM = { system: UCUM, code: "mg", display: "milligram" };

let doseUnitForm: Promise<{ id: string; questionId: string }> | undefined;

/**
 * An encounter form with one coded choice question, "Dose unit", whose
 * answers come from a value set. Its answers are saved as codings, not as
 * text, unlike the fixed options of the observation form's "Pain severity".
 */
function doseUnitQuestionnaire() {
  doseUnitForm ??= (async () => {
    const questionId = crypto.randomUUID();
    const suffix = faker.string.alphanumeric(10).toLowerCase();
    const { id } = await api<{ id: string }>("/api/v1/questionnaire/", {
      title: `Dose unit ${suffix}`,
      slug: `dose-unit-${suffix}`,
      version: "1.0",
      description: "E2E coded value-set choice",
      status: "active",
      subject_type: "encounter",
      auth_context: "instance",
      styling_metadata: {},
      organizations: [],
      actions: [],
      questions: [
        {
          id: questionId,
          link_id: "doseUnit",
          text: "Dose unit",
          type: "choice",
          code: DOSE_UNIT_CODE,
          answer_value_set: { slug: DOSE_UNITS_VALUESET },
        },
      ],
    });
    return { id, questionId };
  })();
  return doseUnitForm;
}

/** Answers "Dose unit" with a value-set coding, as a staff fill would. */
export async function submitDoseUnit(
  { patientId, encounterId }: EncounterRef,
  coding: Coding = MILLIGRAM,
): Promise<void> {
  const form = await doseUnitQuestionnaire();
  await api(`/api/v1/questionnaire/${form.id}/submit/`, {
    resource_id: encounterId,
    encounter: encounterId,
    patient: patientId,
    results: [
      {
        question_id: form.questionId,
        values: [{ coding }],
        taken_at: new Date().toISOString(),
      },
    ],
  });
}

/** A normal range, and the highlighted ranges below and above it. */
export interface ResultRanges {
  low?: { max: number; display?: string };
  normal: { min: number; max: number };
  high?: { min: number; display?: string };
}

function interpretation(display: string, code: string) {
  return {
    display,
    highlight: true,
    code: { system: INTERPRETATION, code, display },
  };
}

/**
 * Creates a facility observation definition for a vital sign's code, with a
 * normal range and highlighted Low (code L) / High (code H) ranges. Results
 * saved against it get an interpretation and a reference range.
 */
export async function createVitalDefinition(
  facilityId: string,
  code: Coding,
  unit: Coding,
  { low, normal, high }: ResultRanges,
): Promise<{ slug: string; title: string }> {
  const suffix = faker.string.alphanumeric(8).toLowerCase();
  return api("/api/v1/observation_definition/", {
    title: `E2E ${code.display ?? code.code} ${suffix}`,
    slug_value: `e2e-vital-${suffix}`,
    facility: facilityId,
    status: "active",
    description: "E2E vital sign result with ranges",
    category: "vital_signs",
    code,
    permitted_data_type: "decimal",
    permitted_unit: unit,
    qualified_ranges: [
      {
        conditions: [],
        ranges: [
          ...(low
            ? [
                {
                  interpretation: interpretation(low.display ?? "Low", "L"),
                  max: low.max,
                },
              ]
            : []),
          {
            interpretation: { display: "Normal" },
            min: normal.min,
            max: normal.max,
          },
          ...(high
            ? [
                {
                  interpretation: interpretation(high.display ?? "High", "H"),
                  min: high.min,
                },
              ]
            : []),
        ],
      },
    ],
    component: [],
  });
}

/**
 * Saves test results on a diagnostic report of the encounter, as Save
 * Results does: one result per definition, now. The backend computes each
 * result's interpretation and reference range from its definition.
 */
export async function saveTestResults(
  { patientId }: Pick<ObservationEncounter, "patientId">,
  reportId: string,
  results: { definition: { slug: string }; value: string; unit: Coding }[],
): Promise<void> {
  await api(
    `/api/v1/patient/${patientId}/diagnostic_report/${reportId}/upsert_observations/`,
    {
      observations: results.map(({ definition, value, unit }) => ({
        observation_definition: definition.slug,
        observation: {
          status: "final",
          value_type: "decimal",
          effective_datetime: new Date().toISOString(),
          value: { value, unit },
        },
      })),
    },
  );
}

/** The six vital signs of the default Vitals panel, by the names plots.json gives them. */
export const VITAL_ROWS = [
  { name: "Systolic", key: "systolic", code: VITAL_CODES.systolic },
  { name: "Diastolic", key: "diastolic", code: VITAL_CODES.diastolic },
  { name: "Pulse", key: "heartRate", code: VITAL_CODES.heartRate },
  { name: "Temperature", key: "temperature", code: VITAL_CODES.temperature },
  {
    name: "Respiratory Rate",
    key: "respiratoryRate",
    code: VITAL_CODES.respiratoryRate,
  },
  { name: "SpO2", key: "spo2", code: VITAL_CODES.spo2 },
] as const;

/** The Vitals panel of the encounter Overview. */
export function vitalsPanel(page: Page): Locator {
  return page.getByRole("region", { name: "Vitals", exact: true });
}

/** A row of the Vitals panel, by the vital sign's name. */
export function vitalRow(panel: Locator, name: string): Locator {
  return panel.getByRole("row").filter({
    has: panel.page().getByRole("button", { name, exact: true }),
  });
}

/** The history panel (a sheet titled with the chart or observation name). */
export function historySheet(page: Page, title: string): Locator {
  return page.getByRole("dialog", { name: title, exact: true });
}

/** A chart card on the Observation charts tab, by its title. */
export function chartCard(page: Page, title: string): Locator {
  return page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });
}

/** The entries of the Observations tab that open their history panel. */
export function observationEntries(page: Page): Locator {
  return page.getByRole("button").filter({ hasText: "filed by" });
}
