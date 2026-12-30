import { ClinicalCode, clinicalCodeKey } from "@/types/base/code/code";

interface ClinicalCodeRecord {
  code: ClinicalCode;
  verification_status: string;
}

/** Records entered in error do not count as duplicates. */
export function hasDuplicateClinicalCode(
  records: readonly ClinicalCodeRecord[],
  code: ClinicalCode,
): boolean {
  const key = clinicalCodeKey(code);
  return records.some(
    (record) =>
      clinicalCodeKey(record.code) === key &&
      record.verification_status !== "entered_in_error",
  );
}
