import {
  formatDoseRange,
  isDoseRangeReversed,
  roundDosage,
} from "@/components/Medicine/utils";
import {
  buildTimingForTextDosage,
  getTimingBounds,
  hasPeriodEnded,
  MedicationRequestCreate,
  MedicationRequestDosageInstruction,
  MedicationRequestTemplateSpec,
  sumManSlots,
  TimingBounds,
  timingBoundsToRepeat,
} from "@/types/emr/medicationRequest/medicationRequest";
import { QuestionnaireResponseTemplateReadSpec } from "@/types/questionnaire/questionnaireResponseTemplate";
import { UserReadMinimal } from "@/types/user/user";

import { isPositive } from "@/Utils/decimal";

// Moved to Medicine/utils (formatDoseRange reads it); kept here for its callers.
export { isDoseRangeReversed };

/** Shared by the desktop grid and the mobile flow of the medication request form. */

/**
 * A new row key for a medicine. `crypto.randomUUID` exists only in a secure
 * context (HTTPS or localhost): a phone on the dev server's network address
 * has none, and adding a medicine would throw there. `getRandomValues` works
 * in any context.
 */
export function newRowKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** A dose amount (or both ends of a dose range) is set and positive. */
export function hasValidDose(
  dosageInstruction?: MedicationRequestDosageInstruction,
): boolean {
  const doseAndRate = dosageInstruction?.dose_and_rate;
  const doseQuantityValue = doseAndRate?.dose_quantity?.value;
  const doseRange = doseAndRate?.dose_range;

  if (doseQuantityValue != null) {
    return isPositive(doseQuantityValue);
  }

  if (doseRange) {
    const low = doseRange.low?.value;
    const high = doseRange.high?.value;
    return isPositive(low ?? "0") && isPositive(high ?? "0");
  }

  return false;
}

/**
 * A real frequency carries an explicit FHIR timing code, an as-needed flag,
 * or a free-text M-A-N pattern. A bare `timing` is not enough: setting a
 * duration alone auto-creates a `frequency:1` repeat with no code/text, which
 * must not satisfy the frequency requirement.
 */
export function hasFrequency(
  dosageInstruction?: MedicationRequestDosageInstruction,
): boolean {
  return !!(
    dosageInstruction?.as_needed_boolean ||
    dosageInstruction?.text ||
    dosageInstruction?.timing?.code
  );
}

/**
 * The i18n key of what the prescriber still has to do about fixed dates copied
 * from a past order or a template, or null. Copied dates that have already
 * ended must be replaced; others only confirmed. Once the bound is gone (e.g.
 * the frequency was changed to SOS), there is nothing left to do.
 */
export function getCopiedPeriodIssue(
  medication: MedicationRequestCreate,
  dosageIdx: number,
): "copied_dates_ended" | "confirm_copied_dates" | null {
  if (!medication.unconfirmed_period_indexes?.includes(dosageIdx)) return null;
  const bounds = getTimingBounds(
    medication.dosage_instruction[dosageIdx]?.timing?.repeat,
  );
  if (bounds?.type !== "period") return null;
  return hasPeriodEnded(bounds.value)
    ? "copied_dates_ended"
    : "confirm_copied_dates";
}

/** As-needed orders have no schedule, unless one already has a course (e.g. copied fixed dates). */
export function isDurationDisabled(
  dosageInstruction?: MedicationRequestDosageInstruction,
): boolean {
  return (
    !!dosageInstruction?.as_needed_boolean &&
    !getTimingBounds(dosageInstruction?.timing?.repeat)
  );
}

/** The dosage instruction changes for a picked (or cleared) duration bound. */
export function durationToDosageUpdates(
  dosageInstruction: MedicationRequestDosageInstruction | undefined,
  next?: TimingBounds,
): Partial<MedicationRequestDosageInstruction> {
  if (dosageInstruction?.as_needed_boolean && !next) {
    // An as-needed order without a course has no schedule;
    // a repeat without a bound would be rejected on save.
    return { timing: undefined };
  }
  if (dosageInstruction?.timing) {
    return {
      timing: {
        ...dosageInstruction.timing,
        repeat: {
          ...dosageInstruction.timing.repeat,
          ...timingBoundsToRepeat(next),
        },
      },
    };
  }
  if (dosageInstruction?.text && sumManSlots(dosageInstruction.text) !== null) {
    // Text M-A-N dosage: keep the frequency derived from the
    // pattern (e.g. 1-0-1) for every bound type, then apply the
    // chosen duration / range / period.
    const base = buildTimingForTextDosage(dosageInstruction.text, {
      value: "0",
      unit: "d",
    });
    return {
      timing: {
        ...base,
        repeat: {
          ...base.repeat,
          ...timingBoundsToRepeat(next),
        },
      },
    };
  }
  return {
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        ...timingBoundsToRepeat(next),
      },
    },
  };
}

/**
 * Any pick in the duration field is the prescriber's decision on its dates,
 * except keeping dates that have already ended.
 */
export function unconfirmedAfterDurationPick(
  medication: MedicationRequestCreate,
  dosageIdx: number,
  next?: TimingBounds,
): number[] | undefined {
  return next?.type === "period" && hasPeriodEnded(next.value)
    ? medication.unconfirmed_period_indexes
    : medication.unconfirmed_period_indexes?.filter((i) => i !== dosageIdx);
}

/** "1 tablets" or "1–2 tablets"; empty when no amount is set. Safe on partial doses. */
export function summarizeDose(
  dosageInstruction?: MedicationRequestDosageInstruction,
): string {
  const doseAndRate = dosageInstruction?.dose_and_rate;
  const range = doseAndRate?.dose_range;
  // How much to give each time, e.g. "1–2 tablets"; an old taper as one.
  if (range) return formatDoseRange(range);
  const quantity = doseAndRate?.dose_quantity;
  if (!quantity?.value) return "";
  return `${roundDosage(quantity.value)} ${quantity.unit?.display ?? ""}`.trim();
}

/**
 * A new taper/titration step: the previous step's unit, instructions and
 * route, with the amount, the frequency (or as needed) and the duration left
 * to fill in, as a step usually changes how often as well as how much.
 */
export function nextDosageStep(
  previous?: MedicationRequestDosageInstruction,
): MedicationRequestDosageInstruction {
  if (!previous) return { as_needed_boolean: false };
  const unit =
    previous.dose_and_rate?.dose_quantity?.unit ??
    previous.dose_and_rate?.dose_range?.high?.unit;
  return {
    as_needed_boolean: false,
    additional_instruction: previous.additional_instruction,
    route: previous.route,
    dose_and_rate: unit
      ? { type: "ordered", dose_quantity: { value: "", unit } }
      : undefined,
  };
}

/**
 * A medicine being prescribed now: not saved yet, and not marked entered in
 * error. Only these take a requester: a saved order keeps the one it was
 * written by (the server doesn't change it), and sending it again would only
 * rewrite it, moving a stopped order's end to now.
 */
export function isNewMedicationRow(medication: MedicationRequestCreate) {
  return !medication.id && medication.status !== "entered_in_error";
}

/** "Requester for all entries": the new rows get the requester; saved ones
 *  are left as they are, and not sent again. */
export function applyRequesterToNewRows(
  medications: MedicationRequestCreate[],
  requester: UserReadMinimal,
): MedicationRequestCreate[] {
  return medications.map((medication) =>
    isNewMedicationRow(medication)
      ? { ...medication, requester, dirty: true }
      : medication,
  );
}

/** The requester all new rows share, shown as "Requester for all entries";
 *  none while they differ. */
export function sharedNewRowRequester(
  medications: MedicationRequestCreate[],
): UserReadMinimal | undefined {
  const rows = medications.filter(isNewMedicationRow);
  const first = rows[0]?.requester;
  return rows.every((row) => row.requester?.username === first?.username)
    ? first
    : undefined;
}

/**
 * A saved step's range ("5–7 days", how long it lasts) as a duration of its
 * longest, for a new order to start: there a range would read as days of the
 * order ("Day 5–7").
 */
export function savedRangeAsDuration(
  step: MedicationRequestDosageInstruction,
): MedicationRequestDosageInstruction {
  const range = step.timing?.repeat?.bounds_range;
  if (!range || !step.timing) return step;
  return {
    ...step,
    timing: {
      ...step.timing,
      repeat: {
        ...step.timing.repeat,
        ...timingBoundsToRepeat({ type: "duration", value: range.high }),
      },
    },
  };
}

type TemplateData = QuestionnaireResponseTemplateReadSpec["template_data"];

/**
 * In a template's `meta`: its medicines' ranges are days of the order ("Day
 * 4–6"), as this form writes them. A template without it was written when a
 * range was how long a step lasts ("5–7 days"). The marker sits in `meta`
 * because the server keeps only known fields on each medicine.
 */
const TEMPLATE_RANGES_KEY = "medication_ranges";

/** A template's `meta`, marked as holding ranges of the order. */
export function templateMetaForRanges(
  meta?: Record<string, unknown>,
): Record<string, unknown> {
  return { ...meta, [TEMPLATE_RANGES_KEY]: "order" };
}

/**
 * A template's medicines with their ranges as days of the order, as the form
 * reads them. In a template from before, a range is how long the step lasts:
 * it becomes a duration of its longest, as a copied saved order's does.
 */
export function templateMedications(
  data?: TemplateData,
): MedicationRequestTemplateSpec[] {
  const medications = data?.medication_request ?? [];
  if (data?.meta?.[TEMPLATE_RANGES_KEY] === "order") return medications;
  return medications.map((medication) => ({
    ...medication,
    dosage_instruction:
      medication.dosage_instruction?.map(savedRangeAsDuration),
  }));
}

/**
 * Numbers the dose steps in the order they are given (FHIR `sequence`), so a
 * taper or titration keeps its order wherever the request is read.
 */
export function numberDosageSteps(
  steps: MedicationRequestDosageInstruction[],
): MedicationRequestDosageInstruction[] {
  return steps.map((step, index) => ({ ...step, sequence: index + 1 }));
}

/**
 * A saved order's steps, copied into a new order (re-prescribing), in what
 * the form means by them:
 * - a range of days ("5–7 days", how long the step lasts) runs for its
 *   longest, as it was given: a duration of 7 days. In the form a range is
 *   days of the order ("Day 5–7"), which would start it on day 5.
 * - a dose range with a larger start than end is an old taper ("40 → 10
 *   mg"), not a dose each time: its dose is left to enter again, and
 *   `legacy_taper_dose` keeps what it was to say so.
 */
export function copySavedDosageSteps(
  steps: MedicationRequestDosageInstruction[],
): MedicationRequestDosageInstruction[] {
  return steps.map((step) => {
    let copy = savedRangeAsDuration(step);
    const doseRange = step.dose_and_rate?.dose_range;
    if (doseRange && isDoseRangeReversed(doseRange)) {
      copy = {
        ...copy,
        legacy_taper_dose: doseRange,
        dose_and_rate: {
          type: "ordered",
          dose_quantity: { value: "", unit: doseRange.high.unit },
        },
      };
    }
    return copy;
  });
}
