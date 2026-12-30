import { Interpretation } from "@/types/base/qualifiedRange/qualifiedRange";
import {
  ObservationReferenceRange,
  QuestionnaireSubmitResultValue,
} from "@/types/emr/observation/observation";
import { PublicDiagnosticReport } from "@/types/otp/records";

const DEFAULT_SPECIMEN = /^(serum or plasma|serum|plasma|blood)$/i;

// "Glucose [Mass/volume] in Serum or Plasma --fasting" → "Glucose (fasting)".
// Qualifiers and other specimens (arterial blood, urine) stay: they change
// what the result means. A " by method" tail goes only from coded names.
export function plainReportName(display: string) {
  const [coded, ...qualifiers] = display.split(/\s*--\s*/);
  const isCoded = /\[[^\]]*\]| - /.test(coded);
  const dropMethod = (text: string) =>
    isCoded ? text.replace(/\s+by\s+.*$/i, "") : text;
  const [rawName, rawSpecimen] = coded
    .replace(/\s*\[[^\]]*\]/g, "")
    .split(" - ");
  const name = dropMethod(rawName)
    .replace(/\s+(in|of)\s+(serum or plasma|serum|plasma|blood)$/i, "")
    .trim();
  if (!name) return display;
  const specimen = rawSpecimen && dropMethod(rawSpecimen).trim();
  const extras = [
    specimen && !DEFAULT_SPECIMEN.test(specimen) ? specimen : undefined,
    ...qualifiers.map((qualifier) => qualifier.trim()),
  ].filter(Boolean);
  return extras.length ? `${name} (${extras.join(", ")})` : name;
}

export function reportTitle(
  report: PublicDiagnosticReport,
  t: (key: string) => string,
) {
  const fullTitle =
    report.code?.display || report.category?.display || undefined;
  return {
    title: fullTitle ? plainReportName(fullTitle) : t("diagnostic_report"),
    fullTitle,
  };
}

export function reportCategory(
  report: PublicDiagnosticReport,
  t: (key: string) => string,
) {
  const display = report.category?.display;
  if (!display) return undefined;
  return /^lab/i.test(display) ? t("lab_test") : display;
}

const SUPERSCRIPT_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

function formatUnit(unit?: string) {
  if (!unit) return "";
  return unit
    .replace(
      /10\*(\d+)/g,
      (_, power: string) =>
        "10" +
        [...power].map((digit) => SUPERSCRIPT_DIGITS[Number(digit)]).join(""),
    )
    .replace(/(^|[^A-Za-z])u(?=[LgmlM])/g, "$1µ");
}

export function resultValue(value: QuestionnaireSubmitResultValue) {
  return value.value ?? value.coding?.display ?? "";
}

export function resultUnit(value: QuestionnaireSubmitResultValue) {
  return formatUnit(value.unit?.code || value.unit?.display);
}

/** "Normal" as a whole word, so "Abnormal" does not count. */
const NORMAL_LABEL = /\bnormal\b/i;

export function normalRange(ranges?: ObservationReferenceRange[]) {
  if (!ranges?.length) return undefined;
  const label = (range: ObservationReferenceRange) =>
    range.interpretation?.display?.trim() ?? "";
  // "Normal" itself before bands like "Low normal".
  const normal =
    ranges.find((range) => /^normal$/i.test(label(range))) ??
    ranges.find((range) => NORMAL_LABEL.test(label(range))) ??
    (ranges.length === 1 && !ranges[0].interpretation?.display
      ? ranges[0]
      : undefined);
  if (!normal || (normal.min == null && normal.max == null)) return undefined;
  return normal;
}

/** Range limits are inclusive, as the backend matches them. */
export function formatRange(range: ObservationReferenceRange) {
  if (range.min != null && range.max != null)
    return `${range.min}–${range.max}`;
  if (range.min != null) return `≥ ${range.min}`;
  return `≤ ${range.max}`;
}

export type ResultTone = "normal" | "abnormal" | "neutral";

export interface ResultStatus {
  label: string;
  tone: ResultTone;
  direction?: "low" | "high";
}

export function resultStatus(
  interpretation: Interpretation | string | null | undefined,
  value: QuestionnaireSubmitResultValue,
  range?: ObservationReferenceRange,
): ResultStatus | undefined {
  const label =
    typeof interpretation === "string"
      ? interpretation
      : interpretation?.code?.display || interpretation?.display;
  if (!label) return undefined;
  const highlight =
    typeof interpretation === "object" && !!interpretation?.highlight;

  if (!highlight) {
    return { label, tone: NORMAL_LABEL.test(label) ? "normal" : "neutral" };
  }

  const number = value.value ? Number(value.value) : NaN;
  let direction: ResultStatus["direction"];
  if (range && !Number.isNaN(number)) {
    if (range.min != null && number < range.min) direction = "low";
    if (range.max != null && number > range.max) direction = "high";
  }
  return { label, tone: "abnormal", direction };
}
