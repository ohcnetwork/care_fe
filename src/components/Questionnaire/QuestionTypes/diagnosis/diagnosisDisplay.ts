import type { IndicatorTone } from "@/components/ui/indicator";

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

/** Short date for a field, e.g. "4 Dec 2026". */
export const ONSET_DATE_FORMAT = "d MMM yyyy";

/** A row's identity across re-sorts: codes are unique among unsaved rows. */
export function diagnosisKey(diagnosis: DiagnosisRequest) {
  return diagnosis.id ?? `new-${diagnosis.code.code}`;
}

export function onsetDate(diagnosis: Partial<DiagnosisRequest>) {
  return diagnosis.onset?.onset_datetime
    ? new Date(diagnosis.onset.onset_datetime)
    : undefined;
}
