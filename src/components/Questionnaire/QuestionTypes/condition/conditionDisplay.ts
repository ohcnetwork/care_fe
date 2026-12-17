import { parseISO } from "date-fns";

import type { IndicatorTone } from "@/components/ui/indicator";

import { type Code, clinicalCodeKey } from "@/types/base/code/code";
import type {
  DiagnosisClinicalStatus,
  DiagnosisSeverity,
  DiagnosisVerificationStatus,
  Onset,
} from "@/types/emr/diagnosis/diagnosis";
import type {
  SymptomClinicalStatus,
  SymptomSeverity,
  SymptomVerificationStatus,
} from "@/types/emr/symptom/symptom";

/** The questions built from these parts. */
export type ConditionKind = "diagnosis" | "symptom";

// Values both questions accept, so a shared field writes valid values to
// either. The two lists are the same today; if one grows, these narrow.
export type ConditionClinicalStatus = DiagnosisClinicalStatus &
  SymptomClinicalStatus;
export type ConditionVerificationStatus = DiagnosisVerificationStatus &
  SymptomVerificationStatus;
export type ConditionSeverity = DiagnosisSeverity & SymptomSeverity;

/** A diagnosis or symptom row, as the shared parts read it. */
export interface ConditionRequest {
  /** Set once the record is saved. */
  id?: string;
  code: Code;
  body_site?: Code | null;
  clinical_status: ConditionClinicalStatus;
  verification_status: ConditionVerificationStatus;
  /** A saved diagnosis may have none; a symptom always has one. */
  severity: ConditionSeverity | null;
  onset?: Onset;
  note?: string;
}

/** A change a shared field makes to one row. */
export type ConditionUpdate = Partial<
  Pick<
    ConditionRequest,
    "body_site" | "clinical_status" | "verification_status" | "onset" | "note"
  > & { severity: ConditionSeverity }
>;

/** What differs between the questions: the value set and their wording. */
export const CONDITION_KINDS = {
  diagnosis: {
    system: "system-condition-code",
    /** The table's first column. */
    label: "diagnosis",
    /** The mobile list. */
    listLabel: "diagnoses",
    /** The mobile card's back button. */
    backLabel: "all_diagnoses",
    listHint: "tap_diagnosis_to_edit",
    /** The mobile picker drawer. */
    pickerTitle: "select_diagnosis",
    removeLabel: "remove_diagnosis",
  },
  symptom: {
    system: "system-symptom-code",
    label: "symptom",
    listLabel: "symptoms",
    backLabel: "all_symptoms",
    listHint: "tap_symptom_to_edit",
    pickerTitle: "select_symptom",
    removeLabel: "remove_symptom",
  },
} as const satisfies Record<
  ConditionKind,
  Record<
    | "system"
    | "label"
    | "listLabel"
    | "backLabel"
    | "listHint"
    | "pickerTitle"
    | "removeLabel",
    string
  >
>;

/** Tone of the outlined Indicator shown next to each clinical status. */
export const CONDITION_STATUS_TONE: Record<
  ConditionClinicalStatus,
  IndicatorTone
> = {
  active: "primary",
  recurrence: "warning",
  relapse: "destructive",
  inactive: "neutral",
  remission: "sky",
  resolved: "info",
};

/** Statuses grouped as the pickers list them: still going, then over. */
export const CONDITION_STATUS_GROUPS = [
  { label: "ongoing", statuses: ["active", "recurrence", "relapse"] },
  { label: "ended", statuses: ["inactive", "remission", "resolved"] },
] as const satisfies readonly {
  label: string;
  statuses: readonly ConditionClinicalStatus[];
}[];

/** Verification choices as the pickers list them. "Entered in error" is
 *  listed apart, and only for a saved record. */
export const CONDITION_VERIFICATION_ORDER = [
  "unconfirmed",
  "provisional",
  "differential",
  "confirmed",
  "refuted",
] as const satisfies readonly ConditionVerificationStatus[];

/** Severity choices from mildest to most severe, as the pickers list them. */
export const CONDITION_SEVERITY_ORDER = [
  "mild",
  "moderate",
  "severe",
] as const satisfies readonly ConditionSeverity[];

/** "4 Dec 2026", or "4 Dec" without `year`: the month named in `language`,
 *  the parts in this order in every language. */
export function formatOnsetDate(
  date: Date,
  language: string,
  { year = true } = {},
) {
  const parts = new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value;
  return [part("day"), part("month"), year && part("year")]
    .filter(Boolean)
    .join(" ");
}

/** A row's identity across re-sorts: codes (and typed-in terms) are unique
 *  among unsaved rows. */
export function conditionKey(condition: Pick<ConditionRequest, "id" | "code">) {
  return condition.id ?? newConditionKey(condition.code);
}

/** The key a row added with this code gets until it is saved. */
export function newConditionKey(code: Code) {
  return `new-${clinicalCodeKey(code)}`;
}

/** Onset as a Date: a date-only value ("2026-12-04") is that local calendar day. */
export function onsetDate(condition: Pick<ConditionRequest, "onset">) {
  return condition.onset?.onset_datetime
    ? parseISO(condition.onset.onset_datetime)
    : undefined;
}
