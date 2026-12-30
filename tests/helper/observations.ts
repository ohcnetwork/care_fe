import { faker } from "@faker-js/faker";

import { adminApiHeaders, apiBaseUrl } from "./questionnaireV2";

/**
 * An encounter form whose answers become observations, and API calls to
 * submit it, read the observations and mark a response entered in error.
 * A coded (LOINC) question gives one observation per answer; an uncoded one
 * gives none; a coded group marked `is_component` gives one observation whose
 * components are its coded questions.
 */

const LOINC = "http://loinc.org";
const UCUM = "http://unitsofmeasure.org";

/** The LOINC codes the Vitals panel and the Primary Parameters plots read. */
export const VITAL_CODES = {
  systolic: {
    system: LOINC,
    code: "8480-6",
    display: "Systolic blood pressure",
  },
  diastolic: {
    system: LOINC,
    code: "8462-4",
    display: "Diastolic blood pressure",
  },
  heartRate: { system: LOINC, code: "8867-4", display: "Heart rate" },
  temperature: { system: LOINC, code: "8310-5", display: "Body temperature" },
  respiratoryRate: {
    system: LOINC,
    code: "9279-1",
    display: "Respiratory rate",
  },
  spo2: {
    system: LOINC,
    code: "2708-6",
    display: "Oxygen saturation in Arterial blood",
  },
} as const;

/** The code of the coded choice question. */
export const PAIN_SEVERITY_CODE = {
  system: LOINC,
  code: "72514-3",
  display: "Pain severity - 0-10 verbal numeric rating [Score] - Reported",
} as const;

/** The code of the component group. */
export const BLOOD_PRESSURE_PANEL_CODE = {
  system: LOINC,
  code: "85354-9",
  display: "Blood pressure panel with all children optional",
} as const;

/** The choices of the coded choice question. */
export const PAIN_SEVERITY_OPTIONS = ["Mild", "Moderate", "Severe"] as const;

/** The question keys of the observation form. Answers are given by key. */
export type ObservationAnswerKey =
  | keyof typeof VITAL_CODES
  /** "Pain severity": a coded choice (Mild / Moderate / Severe). */
  | "painSeverity"
  /** "Clinical note": uncoded text, so no observation. */
  | "clinicalNote"
  /** "Panel systolic" and "Panel diastolic" in the component group. */
  | "panelSystolic"
  | "panelDiastolic";

export interface ObservationQuestion {
  id: string;
  /** The question text the form shows. */
  text: string;
  code?: { system: string; code: string; display: string };
}

export interface ObservationQuestionnaire {
  id: string;
  slug: string;
  title: string;
  questions: Partial<Record<ObservationAnswerKey, ObservationQuestion>>;
  /** "Blood pressure panel", with `componentsGroup`. */
  group?: ObservationQuestion;
}

export interface ObservationRecord {
  id: string;
  status: string;
  encounter: string | null;
  questionnaire_response?: string | null;
  main_code?: { code: string; display?: string } | null;
  value_type: string;
  value: { value?: string; unit?: { code: string } };
  component?: {
    code: { code: string };
    value: { value?: string };
  }[];
  note?: string | null;
  effective_datetime: string;
  created_by?: { username: string };
  data_entered_by?: { username: string } | null;
}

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

const unit = (code: string, display: string) => ({
  system: UCUM,
  code,
  display,
});
const MM_HG = unit("mm[Hg]", "millimeter of mercury");
const PER_MIN = unit("/min", "per minute");

/**
 * Creates an active, instance-wide encounter form with:
 * - the six vitals of {@link VITAL_CODES}, numeric with UCUM units;
 * - "Pain severity", a choice coded with {@link PAIN_SEVERITY_CODE};
 * - "Clinical note", an uncoded text question;
 * - with `componentsGroup`, the optional "Blood pressure panel" group
 *   ({@link BLOOD_PRESSURE_PANEL_CODE}, `is_component`) holding "Panel
 *   systolic" and "Panel diastolic".
 *
 * Open it at `…/encounter/<id>/questionnaire/<slug>`.
 */
export async function createObservationQuestionnaire({
  componentsGroup = false,
  title = `Observations ${faker.string.alphanumeric(8)}`,
}: {
  componentsGroup?: boolean;
  title?: string;
} = {}): Promise<ObservationQuestionnaire> {
  const questions: ObservationQuestionnaire["questions"] = {};
  const question = (
    key: ObservationAnswerKey,
    text: string,
    type: string,
    extra: {
      code?: ObservationQuestion["code"];
      [field: string]: unknown;
    } = {},
  ) => {
    const id = crypto.randomUUID();
    questions[key] = { id, text, code: extra.code };
    return { id, link_id: key, text, type, ...extra };
  };
  const group: ObservationQuestion = {
    id: crypto.randomUUID(),
    text: "Blood pressure panel",
    code: BLOOD_PRESSURE_PANEL_CODE,
  };
  const slug = `obs-${faker.string.alphanumeric(10).toLowerCase()}`;
  const { id } = await api<{ id: string }>("/api/v1/questionnaire/", "POST", {
    title,
    slug,
    version: "1.0",
    description: "E2E observations form",
    status: "active",
    subject_type: "encounter",
    auth_context: "instance",
    styling_metadata: {},
    organizations: [],
    actions: [],
    questions: [
      question("systolic", "Systolic blood pressure", "integer", {
        code: VITAL_CODES.systolic,
        unit: MM_HG,
      }),
      question("diastolic", "Diastolic blood pressure", "integer", {
        code: VITAL_CODES.diastolic,
        unit: MM_HG,
      }),
      question("heartRate", "Heart rate", "integer", {
        code: VITAL_CODES.heartRate,
        unit: PER_MIN,
      }),
      question("temperature", "Body temperature", "decimal", {
        code: VITAL_CODES.temperature,
        unit: unit("Cel", "degree Celsius"),
      }),
      question("respiratoryRate", "Respiratory rate", "integer", {
        code: VITAL_CODES.respiratoryRate,
        unit: PER_MIN,
      }),
      question("spo2", "Oxygen saturation", "integer", {
        code: VITAL_CODES.spo2,
        unit: unit("%", "percent"),
      }),
      question("painSeverity", "Pain severity", "choice", {
        code: PAIN_SEVERITY_CODE,
        answer_option: PAIN_SEVERITY_OPTIONS.map((value) => ({ value })),
      }),
      question("clinicalNote", "Clinical note", "string"),
      ...(componentsGroup
        ? [
            {
              id: group.id,
              link_id: "bloodPressurePanel",
              text: group.text,
              type: "group",
              code: group.code,
              is_component: true,
              questions: [
                question("panelSystolic", "Panel systolic", "integer", {
                  code: VITAL_CODES.systolic,
                  unit: MM_HG,
                }),
                question("panelDiastolic", "Panel diastolic", "integer", {
                  code: VITAL_CODES.diastolic,
                  unit: MM_HG,
                }),
              ],
            },
          ]
        : []),
    ],
  });
  return {
    id,
    slug,
    title,
    questions,
    ...(componentsGroup ? { group } : {}),
  };
}

const questionnaires = new Map<boolean, Promise<ObservationQuestionnaire>>();

/**
 * The observation form of this worker, created on first use (one with and
 * one without the component group). Submitting through it needs no form of
 * your own.
 */
export function observationQuestionnaire({
  componentsGroup = false,
}: { componentsGroup?: boolean } = {}): Promise<ObservationQuestionnaire> {
  let questionnaire = questionnaires.get(componentsGroup);
  if (!questionnaire) {
    questionnaire = createObservationQuestionnaire({ componentsGroup });
    questionnaires.set(componentsGroup, questionnaire);
  }
  return questionnaire;
}

/**
 * Submits answers to the observation form for an encounter, as a staff fill
 * would, and returns the new response's id. Values are strings or numbers by
 * question key (a choice answer is the option text). Without `questionnaire`,
 * the worker's {@link observationQuestionnaire} is used (with the component
 * group when a panel key is answered).
 */
export async function submitObservationAnswers(
  { patientId, encounterId }: { patientId: string; encounterId: string },
  answers: Partial<Record<ObservationAnswerKey, string | number>>,
  {
    questionnaire,
    notes = {},
  }: {
    questionnaire?: ObservationQuestionnaire;
    /** A note per answered question; it becomes the observation's note. */
    notes?: Partial<Record<ObservationAnswerKey, string>>;
  } = {},
): Promise<{ responseId: string; questionnaire: ObservationQuestionnaire }> {
  const form =
    questionnaire ??
    (await observationQuestionnaire({
      componentsGroup:
        "panelSystolic" in answers || "panelDiastolic" in answers,
    }));
  const takenAt = new Date().toISOString();
  const results = Object.entries(answers).map(([key, value]) => {
    const question = form.questions[key as ObservationAnswerKey];
    if (!question) throw new Error(`The observation form has no "${key}"`);
    const note = notes[key as ObservationAnswerKey];
    return {
      question_id: question.id,
      values: [{ value: String(value) }],
      taken_at: takenAt,
      ...(note ? { note } : {}),
    };
  });
  const response = await api<{ id: string }>(
    `/api/v1/questionnaire/${form.id}/submit/`,
    "POST",
    {
      resource_id: encounterId,
      encounter: encounterId,
      patient: patientId,
      results,
    },
  );
  return { responseId: response.id, questionnaire: form };
}

/**
 * Marks a questionnaire response entered in error, as its menu does. The
 * backend marks the response's observations entered in error too.
 */
export async function markResponseEnteredInError(
  patientId: string,
  responseId: string,
): Promise<void> {
  await api(
    `/api/v1/patient/${patientId}/questionnaire_response/${responseId}/`,
    "PUT",
    { status: "entered_in_error" },
  );
}

/**
 * A patient's observations (up to 100, last changed first). `query` adds
 * list filters such as `encounter`, `status`, `codes` or `ignore_group`.
 */
export async function listObservations(
  patientId: string,
  query: Record<string, string> = {},
): Promise<ObservationRecord[]> {
  const search = new URLSearchParams({ limit: "100", ...query });
  return (
    await api<{ results: ObservationRecord[] }>(
      `/api/v1/patient/${patientId}/observation/?${search}`,
    )
  ).results;
}
