import { parseISO } from "date-fns";

import type { IndicatorTone } from "@/components/ui/indicator";

import type { Code } from "@/types/base/code/code";
import type {
  DiagnosisClinicalStatus,
  DiagnosisRequest,
} from "@/types/emr/diagnosis/diagnosis";

/** Tone of the outlined Indicator shown next to each clinical status. */
export const DIAGNOSIS_STATUS_TONE: Record<
  DiagnosisClinicalStatus,
  IndicatorTone
> = {
  active: "primary",
  recurrence: "warning",
  relapse: "destructive",
  inactive: "neutral",
  remission: "sky",
  resolved: "info",
};

/** Severity choices from mildest to most severe, as the pickers list them. */
/** Statuses grouped as the pickers list them: still going, then over. */
export const DIAGNOSIS_STATUS_GROUPS = [
  { label: "ongoing", statuses: ["active", "recurrence", "relapse"] },
  { label: "ended", statuses: ["inactive", "remission", "resolved"] },
] as const satisfies readonly {
  label: string;
  statuses: readonly DiagnosisClinicalStatus[];
}[];

export const DIAGNOSIS_SEVERITY_ORDER = ["mild", "moderate", "severe"] as const;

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

/** A row's identity across re-sorts: codes are unique among unsaved rows. */
export function diagnosisKey(diagnosis: DiagnosisRequest) {
  return diagnosis.id ?? newDiagnosisKey(diagnosis.code);
}

/** The key a diagnosis added with this code gets until it is saved. */
export function newDiagnosisKey(code: Code) {
  return `new-${code.code}`;
}

/** Onset as a Date: a date-only value ("2026-12-04") is that local calendar day. */
export function onsetDate(diagnosis: Partial<DiagnosisRequest>) {
  return diagnosis.onset?.onset_datetime
    ? parseISO(diagnosis.onset.onset_datetime)
    : undefined;
}
