import {
  Code,
  isOtherCode,
  normalizeOtherCodeDisplay,
} from "@/types/base/code/code";

type ClinicalCode = Pick<Code, "system" | "code" | "display">;

interface ClinicalCodeRecord {
  code: ClinicalCode;
  verification_status: string;
}

/**
 * Entries typed in by the clinician all share the "other" code, so they are
 * the same only when they say the same thing.
 */
function isSameClinicalCode(a: ClinicalCode, b: ClinicalCode): boolean {
  if (isOtherCode(a) || isOtherCode(b)) {
    return (
      isOtherCode(a) &&
      isOtherCode(b) &&
      normalizeOtherCodeDisplay(a.display ?? "").toLowerCase() ===
        normalizeOtherCodeDisplay(b.display ?? "").toLowerCase()
    );
  }
  return a.code === b.code;
}

/** Records entered in error do not count as duplicates. */
export function hasDuplicateClinicalCode(
  records: readonly ClinicalCodeRecord[],
  code: ClinicalCode,
): boolean {
  return records.some(
    (record) =>
      isSameClinicalCode(record.code, code) &&
      record.verification_status !== "entered_in_error",
  );
}
