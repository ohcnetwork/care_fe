import { Code } from "@/types/base/code/code";
import {
  PrescriptionCreate,
  PrescriptionList,
} from "@/types/emr/prescription/prescription";
import { InventoryRead } from "@/types/inventory/product/inventory";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";
import { UserReadMinimal } from "@/types/user/user";
import { add, divide, isZero, multiply } from "@/Utils/decimal";
import { addDays, format, isSameDay, isSameMonth } from "date-fns";
import Decimal from "decimal.js";

export const MEDICATION_REQUEST_STATUS_COLORS = {
  active: "primary",
  completed: "blue",
  cancelled: "destructive",
  draft: "secondary",
  on_hold: "yellow",
  unknown: "secondary",
  ended: "purple",
  entered_in_error: "destructive",
} as const satisfies Record<MedicationRequestStatus, string>;

export const DOSAGE_UNITS_CODES = [
  {
    code: "{tbl}",
    display: "tablets",
    system: "http://unitsofmeasure.org",
  },
  {
    code: "g",
    display: "gram",
    system: "http://unitsofmeasure.org",
  },
  {
    code: "mg",
    display: "milligram",
    system: "http://unitsofmeasure.org",
  },
  {
    code: "ug",
    display: "microgram",
    system: "http://unitsofmeasure.org",
  },
  {
    code: "mL",
    display: "milliliter",
    system: "http://unitsofmeasure.org",
  },
  {
    code: "[drp]",
    display: "drop",
    system: "http://unitsofmeasure.org",
  },
  {
    code: "[iU]",
    display: "international unit",
    system: "http://unitsofmeasure.org",
  },
  {
    code: "{count}",
    display: "count",
    system: "http://unitsofmeasure.org",
  },
] as const;

export const UCUM_TIME_UNITS = [
  // TODO: Are these smaller units required?
  // "ms",
  // "s,
  // "min",
  "d",
  "h",
  "wk",
  "mo",
  "a",
] as const;

export const ACTIVE_MEDICATION_STATUSES = [
  "active",
  "on_hold",
  "draft",
  "unknown",
] as const;

export const INACTIVE_MEDICATION_STATUSES = [
  "ended",
  "completed",
  "cancelled",
  "entered_in_error",
] as const;

export const MEDICATION_REQUEST_STATUS = [
  ...ACTIVE_MEDICATION_STATUSES,
  ...INACTIVE_MEDICATION_STATUSES,
] as const;

export type MedicationRequestStatus =
  (typeof MEDICATION_REQUEST_STATUS)[number];

export const MEDICATION_REQUEST_STATUS_REASON = [
  "altchoice",
  "clarif",
  "drughigh",
  "hospadm",
  "labint",
  "non_avail",
  "preg",
  "salg",
  "sddi",
  "sdupther",
  "sintol",
  "surg",
  "washout",
] as const;

export type MedicationRequestStatusReason =
  (typeof MEDICATION_REQUEST_STATUS_REASON)[number];

export const MEDICATION_REQUEST_INTENT = [
  "proposal",
  "plan",
  "order",
  "original_order",
  "reflex_order",
  "filler_order",
  "instance_order",
] as const;

export type MedicationRequestIntent =
  (typeof MEDICATION_REQUEST_INTENT)[number];

export interface DosageQuantity {
  value: string;
  unit: Code;
}

export interface BoundsDuration {
  value: string;
  unit: (typeof UCUM_TIME_UNITS)[number];
}

export interface DoseRange {
  low: DosageQuantity;
  high: DosageQuantity;
}

/** A range of timing quantities, e.g. dose duration between low and high. */
export interface TimingRange {
  low: BoundsDuration;
  high: BoundsDuration;
}

/** An explicit period with timezone-aware ISO-8601 start/end timestamps. */
export interface PeriodSpec {
  start?: string;
  end?: string;
}

/**
 * The scheduling bound on `timing.repeat`, as a discriminated union — exactly
 * one of duration / range / period. On the wire these live as three mutually
 * exclusive optional fields; use {@link getTimingBounds} /
 * {@link timingBoundsToRepeat} to convert at the boundary.
 */
export type TimingBounds =
  | { type: "duration"; value: BoundsDuration }
  | { type: "range"; value: TimingRange }
  | { type: "period"; value: PeriodSpec };

type RepeatBoundFields = Pick<
  Timing["repeat"],
  "bounds_duration" | "bounds_range" | "bounds_period"
>;

/** Read the active bound off a `timing.repeat`, or undefined if none is set. */
export function getTimingBounds(
  repeat?: RepeatBoundFields,
): TimingBounds | undefined {
  if (repeat?.bounds_range)
    return { type: "range", value: repeat.bounds_range };
  if (repeat?.bounds_period)
    return { type: "period", value: repeat.bounds_period };
  if (repeat?.bounds_duration && repeat.bounds_duration.value !== "0") {
    return { type: "duration", value: repeat.bounds_duration };
  }
  return undefined;
}

/**
 * Expand a {@link TimingBounds} (or undefined) into the three repeat fields,
 * with the inactive ones set to undefined. Spread into an existing
 * `timing.repeat` to switch the active bound.
 */
export function timingBoundsToRepeat(bounds?: TimingBounds): RepeatBoundFields {
  return {
    bounds_duration: bounds?.type === "duration" ? bounds.value : undefined,
    bounds_range: bounds?.type === "range" ? bounds.value : undefined,
    bounds_period: bounds?.type === "period" ? bounds.value : undefined,
  };
}

/**
 * Period bounds are date-only (stored as UTC calendar-date timestamps). Parse
 * one to a LOCAL Date so both the display and the active-window math land on the
 * clinician's calendar day — an end stored at 23:59:59.999Z would otherwise roll
 * to the next day for UTC+ users (e.g. "Ends 26" instead of "Ends 25" at +5:30).
 */
function periodBoundToLocalDate(iso: string, endOfDay = false): Date {
  return new Date(`${dateOnly(iso)}T${endOfDay ? "23:59:59.999" : "00:00:00"}`);
}

/** True once the last day of a fixed-dates bound is over (local calendar). */
export function hasPeriodEnded(period: PeriodSpec, now = new Date()): boolean {
  return !!period.end && periodBoundToLocalDate(period.end, true) < now;
}

/**
 * Fixed dates as a short range, as CareUI writes them: "9–11 Dec",
 * "28 Nov – 2 Dec", with the year only when it isn't this year's
 * ("28 Dec 2026 – 2 Jan 2027").
 */
function formatPeriodBounds({ start, end }: PeriodSpec): string {
  const from = start ? periodBoundToLocalDate(start) : undefined;
  const to = end ? periodBoundToLocalDate(end) : undefined;
  if (!from || !to) {
    const day = (date?: Date) => (date ? format(date, "d MMM yyyy") : "…");
    return `${day(from)} – ${day(to)}`;
  }
  const thisYear = new Date().getFullYear();
  const withYear =
    from.getFullYear() !== thisYear || to.getFullYear() !== thisYear;
  const last = format(to, withYear ? "d MMM yyyy" : "d MMM");
  if (isSameDay(from, to)) return last;
  if (isSameMonth(from, to)) return `${format(from, "d")}–${last}`;
  return from.getFullYear() === to.getFullYear()
    ? `${format(from, "d MMM")} – ${last}`
    : `${format(from, "d MMM yyyy")} – ${last}`;
}

export interface MedicationActiveWindow {
  /** When the request becomes active. */
  start: Date;
  /** When it stops being active, or undefined for open-ended requests. */
  end?: Date;
}

/**
 * The window of each dosage instruction, in the order of `dosage_instruction`.
 *
 * Steps are taken in `sequence` order (FHIR): a step starts when the steps
 * before it end, and steps that share a sequence run together. So "40 mg for
 * 5 days, then 30 mg for 5 days" is days 1–5, then days 6–10. When no step
 * has a sequence, the steps run together from the start, as orders written
 * before steps were numbered meant them.
 *
 * Start:
 * - `bounds_period.start` when present — the prescriber-set start is
 *   authoritative, whether it's in the past (documenting an ongoing course) or
 *   the future (scheduled to begin later).
 * - otherwise where the previous steps end. The first steps (or a step after
 *   an open-ended one) start at `authored_on` — duration/range bounds are
 *   relative durations with no explicit start, so the course is anchored to
 *   when the order was placed (not `created_date`, which is merely when the
 *   record was persisted).
 *
 * End:
 * - `bounds_period` → its explicit end; `bounds_duration` → `start + duration`;
 *   `bounds_range` → `start + high`: as FHIR, a range is how long the step
 *   lasts ("5–7 days"), so it runs until its longest end, and administration
 *   isn't cut off early; no bound → open-ended.
 */
export function getDosageInstructionWindows(
  request: Pick<MedicationRequestRead, "authored_on" | "dosage_instruction">,
): MedicationActiveWindow[] {
  return dosageStepWindows(request, "length");
}

/**
 * What a `bounds_range` means: as stored, how long the step lasts
 * ("length", FHIR); while a new order is being written, days (hours, weeks,
 * months) of the order ("order", "Day 4–6"), which are saved as dates.
 */
export type RangeMeaning = "length" | "order";

/** Each step's window, and where it would start with no bound of its own. */
function dosageStepWindows(
  request: Pick<MedicationRequestRead, "authored_on" | "dosage_instruction">,
  ranges: RangeMeaning,
): (MedicationActiveWindow & { anchor: Date })[] {
  const authoredStart = new Date(request.authored_on);
  const orderDay = new Date(
    authoredStart.getFullYear(),
    authoredStart.getMonth(),
    authoredStart.getDate(),
  );
  const instructions = request.dosage_instruction ?? [];
  const addDuration = (from: Date, d: BoundsDuration) =>
    new Date(
      from.getTime() + convertToHours(d.value, d.unit).toNumber() * 3_600_000,
    );

  // `d` after the start of a range of the order's first unit. Hour 1 is the
  // hour the order was written: hours are elapsed time. Day, week and month 1
  // start with its day, and count in calendar days, so each starts at local
  // midnight even across a DST change (a day of 23 or 25 hours).
  const orderRangeDate = (range: TimingRange, d: BoundsDuration) =>
    range.high.unit === "h"
      ? addDuration(authoredStart, d)
      : addDays(orderDay, convertToHours(d.value, d.unit).toNumber() / 24);

  // Steps grouped by sequence, in order. Without any sequence, one group.
  const numbered = instructions.some(
    (instruction) => instruction.sequence != null,
  );
  const order = instructions
    .map((instruction, index) => ({
      index,
      sequence: numbered ? (instruction.sequence ?? index + 1) : 0,
    }))
    .sort((a, b) => a.sequence - b.sequence || a.index - b.index);

  const windows: (MedicationActiveWindow & { anchor: Date })[] = [];
  let anchor = authoredStart;
  for (let at = 0; at < order.length;) {
    const sequence = order[at].sequence;
    // The group's latest end, so the next step starts where these really
    // end, even before the anchor (a past fixed period).
    let groupEnd: Date | undefined;
    let groupOpen = false;
    for (; at < order.length && order[at].sequence === sequence; at++) {
      const { index } = order[at];
      const bounds = getTimingBounds(instructions[index]?.timing?.repeat);
      const orderRange = ranges === "order" && bounds?.type === "range";
      const start =
        bounds?.type === "period" && bounds.value.start
          ? periodBoundToLocalDate(bounds.value.start)
          : orderRange
            ? orderRangeDate(bounds.value, {
                ...bounds.value.low,
                value: String(Number(bounds.value.low.value) - 1),
              })
            : anchor;

      let end: Date | undefined;
      switch (bounds?.type) {
        case "period":
          end = bounds.value.end
            ? periodBoundToLocalDate(bounds.value.end, true)
            : undefined;
          break;
        case "duration":
          end = addDuration(start, bounds.value);
          break;
        case "range":
          end = orderRange
            ? orderRangeDate(bounds.value, bounds.value.high)
            : addDuration(start, bounds.value.high);
          break;
      }
      windows[index] = { start, end, anchor };
      if (end === undefined) groupOpen = true;
      else if (!groupEnd || end > groupEnd) groupEnd = end;
    }
    // An open-ended step never hands over, so what follows can only start
    // with the order.
    anchor = groupOpen || !groupEnd ? authoredStart : groupEnd;
  }
  return windows;
}

const isValidDate = (date?: Date) => !!date && !Number.isNaN(date.getTime());

/**
 * Why a new order's step can't be saved as its range of the order means, by
 * step (null where it can), as an i18n key:
 * - its days run past the last date there is ("Day 1–99999999");
 * - hours that start after the order or the steps before it ("Hour 7–9"
 *   after "Hour 1–3", "Hour 3–5" alone): saved, a period holds whole days
 *   and a duration starts where the steps before end, so neither keeps the
 *   hours it starts at.
 */
export function getOrderRangeErrors(
  request: Pick<MedicationRequestRead, "authored_on" | "dosage_instruction">,
): (string | null)[] {
  const instructions = request.dosage_instruction ?? [];
  if (!instructions.some((i) => i.timing?.repeat?.bounds_range)) {
    return instructions.map(() => null);
  }
  const windows = dosageStepWindows(request, "order");
  return instructions.map((instruction, index) => {
    const range = instruction.timing?.repeat?.bounds_range;
    const window = windows[index];
    if (!range || !window) return null;
    if (!isValidDate(window.start) || !isValidDate(window.end)) {
      return "range_too_long";
    }
    if (
      range.high.unit === "h" &&
      window.start.getTime() !== window.anchor.getTime()
    ) {
      return "hour_range_must_follow";
    }
    return null;
  });
}

/**
 * A new order's steps as they are saved. A range of the order ("Day 4–6",
 * days of the order) would read back as how long the step lasts, so each is
 * saved as what it means:
 * - a range of days, weeks or months: its dates, whole days;
 * - a range of hours that starts with the order or right after the steps
 *   before it: how many hours it lasts, exact.
 *
 * Any other range is one {@link getOrderRangeErrors} rejects before saving:
 * it throws rather than save a window wider or other than the one written.
 */
export function toSavedDosageInstructions(
  request: Pick<MedicationRequestRead, "authored_on" | "dosage_instruction">,
): MedicationRequestDosageInstruction[] {
  const instructions = request.dosage_instruction ?? [];
  if (!instructions.some((i) => i.timing?.repeat?.bounds_range)) {
    return instructions;
  }
  const windows = dosageStepWindows(request, "order");
  const errors = getOrderRangeErrors(request);
  return instructions.map((instruction, index) => {
    const range = instruction.timing?.repeat?.bounds_range;
    const window = windows[index];
    if (!range || !instruction.timing || !window?.end) return instruction;
    if (errors[index]) {
      throw new Error(`Dose ${index + 1} can't be saved: ${errors[index]}`);
    }
    const hours = (window.end.getTime() - window.start.getTime()) / 3_600_000;
    const bounds: TimingBounds =
      range.high.unit === "h"
        ? { type: "duration", value: { value: String(hours), unit: "h" } }
        : periodBounds(window.start, new Date(window.end.getTime() - 1));
    return {
      ...instruction,
      timing: {
        ...instruction.timing,
        repeat: {
          ...instruction.timing.repeat,
          ...timingBoundsToRepeat(bounds),
        },
      },
    };
  });
}

/**
 * The dosage instruction in effect at a moment: the one whose window holds
 * it, else the next to start, else the last to end. 0 without instructions.
 */
export function getCurrentDosageInstructionIndex(
  request: Pick<MedicationRequestRead, "authored_on" | "dosage_instruction">,
  at: Date = new Date(),
): number {
  const windows = getDosageInstructionWindows(request);
  if (windows.length < 2) return 0;
  const time = at.getTime();
  const current = windows.findIndex(
    (window) =>
      window.start.getTime() <= time &&
      (!window.end || time < window.end.getTime()),
  );
  if (current >= 0) return current;
  const upcoming = windows
    .map((window, index) => ({ window, index }))
    .filter(({ window }) => window.start.getTime() > time)
    .sort((a, b) => a.window.start.getTime() - b.window.start.getTime());
  if (upcoming.length) return upcoming[0].index;
  return windows
    .map((window, index) => ({ window, index }))
    .sort(
      (a, b) => (b.window.end?.getTime() ?? 0) - (a.window.end?.getTime() ?? 0),
    )[0].index;
}

/**
 * Derive the active window of a medication request from its scheduling bounds,
 * clamped by lifecycle events: the span of its dosage instructions' windows
 * (see getDosageInstructionWindows) — earliest start to latest end,
 * open-ended if any instruction is — so no valid slot is dimmed or gated.
 * Without instructions it starts at `authored_on` and is open-ended.
 *
 * It is clamped to the discontinuation time for inactive requests: a med
 * stopped early ends when it was stopped, not when its prescribed course would
 * have. `modified_date` is exact here — bounds are set once at creation and
 * edits create a new record, so an inactive record's only mutation is its
 * stop.
 *
 * `status` stays authoritative for active/inactive; this only bounds where the
 * schedule applies.
 */
export function getMedicationActiveWindow(
  request: Pick<
    MedicationRequestRead,
    "authored_on" | "modified_date" | "status" | "dosage_instruction"
  >,
): MedicationActiveWindow {
  const authoredStart = new Date(request.authored_on);
  const windows = getDosageInstructionWindows(request);

  let start: Date | undefined;
  let end: Date | undefined;
  let openEnded = !windows.length;
  for (const window of windows) {
    if (!start || window.start < start) start = window.start;
    if (window.end === undefined) openEnded = true;
    else if (!end || window.end > end) end = window.end;
  }

  start = start ?? authoredStart;
  let finalEnd = openEnded ? undefined : end;

  // Discontinued early → the window ends when it was stopped.
  const isInactive = INACTIVE_MEDICATION_STATUSES.includes(
    request.status as (typeof INACTIVE_MEDICATION_STATUSES)[number],
  );
  if (isInactive && request.modified_date) {
    const stoppedAt = new Date(request.modified_date);
    if (!finalEnd || stoppedAt < finalEnd) finalEnd = stoppedAt;
  }

  return { start, end: finalEnd };
}

export type DurationView = "list" | "range" | "period";

/**
 * Where a dose's duration picker opens: the editor of the bound it holds, or,
 * while empty, the one the dose before used, so a taper continues it ("Day
 * 1–3", then "Day 4–…").
 */
export function initialDurationView(
  value?: TimingBounds,
  previous?: TimingBounds,
): DurationView {
  const type = value ? value.type : previous?.type;
  return type === "range" || type === "period" ? type : "list";
}

/** Units a range of the order is counted in: "Hour 1–6" … "Month 1–3". */
export const RANGE_UNITS = ["h", "d", "wk", "mo"] as const;
export type RangeUnit = (typeof RANGE_UNITS)[number];

/** Where a range starts after the dose before's: "Day 1–3" → day 4. */
export function nextRangeStart(previous?: TimingBounds): string {
  return previous?.type === "range"
    ? String(Number(previous.value.high.value) + 1)
    : "";
}

/** The unit a range continues in: the dose before's, else days. */
export function nextRangeUnit(previous?: TimingBounds): RangeUnit {
  const unit = previous?.type === "range" ? previous.value.high.unit : "d";
  return (RANGE_UNITS as readonly string[]).includes(unit)
    ? (unit as RangeUnit)
    : "d";
}

/** "Day", "Week": a range's unit as it heads one. */
export function rangeUnitTitle(unit: string): string {
  const singular = DURATION_UNIT_LABELS[unit as RangeUnit]?.singular ?? unit;
  return singular.charAt(0).toUpperCase() + singular.slice(1);
}

/** The date fixed dates start after the dose before's: the day after its end. */
export function nextPeriodStart(previous?: TimingBounds): Date | undefined {
  if (previous?.type !== "period" || !previous.value.end) return undefined;
  const end = periodBoundToLocalDate(previous.value.end);
  return new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
}

/**
 * Why a range being typed can't be set, as an i18n key and its values: a
 * start before 1, or an end before the start. Undefined while it's fine or
 * not yet filled in.
 */
export function rangeDraftError(
  low: string,
  high: string,
  unit: string,
):
  | { field: "low" | "high"; key: string; values: Record<string, string> }
  | undefined {
  const name = rangeUnitTitle(unit).toLowerCase();
  if (low !== "" && Number(low) < 1) {
    return {
      field: "low",
      key: "range_start_too_small",
      values: { unit: name },
    };
  }
  if (low !== "" && high !== "" && Number(high) < Number(low)) {
    return {
      field: "high",
      key: "range_end_before_start",
      values: { unit: name, low: String(Number(low)) },
    };
  }
  if (
    high !== "" &&
    !rangeEndsOnADate({ value: high, unit } as BoundsDuration)
  ) {
    return { field: "high", key: "range_too_long", values: {} };
  }
  return undefined;
}

/** Days (or hours, weeks, months) `low`–`high` of the order. */
export function orderRange(
  low: number,
  high: number,
  unit: RangeUnit = "d",
): TimingBounds {
  return {
    type: "range",
    value: {
      low: { value: String(low), unit },
      high: { value: String(high), unit },
    },
  };
}

/**
 * Human-readable label for a scheduling bound. A range reads as it means
 * (see {@link RangeMeaning}): in a new order being written, days of the order
 * ("Day 4–6"); saved, how long the step lasts ("5–7 days").
 */
export function formatTimingBounds(
  bounds: TimingBounds,
  ranges: RangeMeaning = "order",
): string {
  switch (bounds.type) {
    case "duration":
      return formatDurationLabel(bounds.value);
    case "range": {
      const { low, high } = bounds.value;
      if (ranges === "order") {
        return `${rangeUnitTitle(high.unit)} ${low.value}–${high.value}`;
      }
      return low.unit === high.unit
        ? `${low.value}–${formatDurationLabel(high)}`
        : `${formatDurationLabel(low)} – ${formatDurationLabel(high)}`;
    }
    case "period":
      return formatPeriodBounds(bounds.value);
  }
}

/** Fixed dates from the first day to the last, whole days, as stored. */
export function periodBounds(from: Date, to: Date): TimingBounds {
  return {
    type: "period",
    value: {
      start: dateOnlyToIso(format(from, "yyyy-MM-dd")),
      end: dateOnlyToIso(format(to, "yyyy-MM-dd"), true),
    },
  };
}

const RANGE_UNIT_WORDS: Record<string, RangeUnit> = {
  h: "h",
  hr: "h",
  hrs: "h",
  hour: "h",
  hours: "h",
  d: "d",
  day: "d",
  days: "d",
  w: "wk",
  wk: "wk",
  wks: "wk",
  week: "wk",
  weeks: "wk",
  m: "mo",
  mo: "mo",
  mos: "mo",
  month: "mo",
  months: "mo",
};

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** "1-3", "day 4–6", "1 to 3 weeks": a range of the order, days first. */
function parseTypedRange(text: string): TimingBounds[] {
  const match = text.match(
    /^(?:([a-z]+) ?)?(\d+) ?(?:-|–|—|to) ?(\d+) ?([a-z]+)?$/,
  );
  if (!match) return [];
  const [, before, lowText, highText, after] = match;
  if (before && after) return [];
  const word = before ?? after;
  // Its own words only: not "constructor" and the like.
  const unit =
    word && Object.hasOwn(RANGE_UNIT_WORDS, word)
      ? RANGE_UNIT_WORDS[word]
      : undefined;
  if (word && !unit) return [];
  const low = Number(lowText);
  const high = Number(highText);
  if (!Number.isSafeInteger(high) || low < 1 || high < low) return [];
  const units: RangeUnit[] = unit ? [unit] : ["d", "h", "wk", "mo"];
  return units
    .map((u) => orderRange(low, high, u))
    .filter((bounds) => validateTimingBounds(bounds) === null);
}

interface TypedDate {
  day: number;
  /** 0 for January; none for a bare day ("9" in "9–11 Dec"). */
  month?: number;
  year?: number;
}

/** "12/12", "12-12-2026", "12 dec", "dec 12, 2026": a day of a date, in the
 *  app's day-first order. */
function parseTypedDate(text: string): TypedDate | undefined {
  const year = (y?: string) =>
    y ? (y.length === 2 ? 2000 + Number(y) : Number(y)) : undefined;
  const month = (word: string) => {
    if (word.length < 3) return undefined;
    const index = MONTH_NAMES.findIndex((name) => name.startsWith(word));
    return index < 0 ? undefined : index;
  };
  let match = text.match(/^(\d{1,2})(?:[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?)?$/);
  if (match) {
    return {
      day: Number(match[1]),
      month: match[2] ? Number(match[2]) - 1 : undefined,
      year: year(match[3]),
    };
  }
  match = text.match(/^(\d{1,2}) ?([a-z]+),? ?(\d{4}|\d{2})?$/);
  if (match) {
    const m = month(match[2]);
    if (m === undefined) return undefined;
    return { day: Number(match[1]), month: m, year: year(match[3]) };
  }
  match = text.match(/^([a-z]+) ?(\d{1,2}),? ?(\d{4})?$/);
  if (match) {
    const m = month(match[1]);
    if (m === undefined) return undefined;
    return { day: Number(match[2]), month: m, year: year(match[3]) };
  }
  return undefined;
}

/** The date, if the day exists in its month. */
function realDate(year: number, month: number, day: number) {
  const date = new Date(year, month, day);
  return date.getMonth() === month && date.getDate() === day ? date : undefined;
}

/**
 * "12/12 - 20/12", "12 dec to 20 dec", "9–11 Dec": fixed dates. Without a
 * year, dates fall in the year that puts the start nearest today, so in
 * December "5/1 - 10/1" is next January; an end before its start runs into
 * the next year.
 */
function parseTypedPeriod(text: string, today: Date): TimingBounds | undefined {
  // "to", a dash, or a hyphen with spaces; a bare hyphen only between dates
  // that say their month ("12/12-20/12"), as "1-3" is a range.
  let parts = text.split(/ ?(?:–|—|\bto\b) ?| - /);
  if (parts.length === 1) parts = text.split("-");
  // One date that says its month ("12 dec", "12/12") is that day alone, as
  // formatTimingBounds writes it; a bare "12" stays a duration.
  if (parts.length === 1) parts = [text, text];
  if (parts.length !== 2) return undefined;
  const from = parseTypedDate(parts[0].trim());
  const to = parseTypedDate(parts[1].trim());
  if (!from || !to || to.month === undefined) return undefined;
  const fromMonth = from.month ?? to.month;

  const startIn = (y: number) => realDate(y, fromMonth, from.day);
  let start: Date | undefined;
  if (from.year !== undefined) {
    start = startIn(from.year);
  } else if (to.year !== undefined) {
    // In the end's year, or the year before when it would come after the end.
    start = startIn(to.year);
    const end = realDate(to.year, to.month, to.day);
    if (start && end && start > end) start = startIn(to.year - 1);
  } else {
    const y = today.getFullYear();
    start = [y - 1, y, y + 1]
      .map(startIn)
      .filter((d): d is Date => !!d)
      .sort(
        (a, b) =>
          Math.abs(a.getTime() - today.getTime()) -
          Math.abs(b.getTime() - today.getTime()),
      )[0];
  }
  if (!start) return undefined;

  let end: Date | undefined;
  if (to.year !== undefined) {
    end = realDate(to.year, to.month, to.day);
  } else {
    end = realDate(start.getFullYear(), to.month, to.day);
    if (end && end < start) {
      end = realDate(start.getFullYear() + 1, to.month, to.day);
    }
  }
  if (!end || end < start) return undefined;
  return periodBounds(start, end);
}

/**
 * The ranges or fixed dates a duration field's text names: "1-3" is days
 * (or hours, weeks, months) 1 to 3 of the order, "12/12 - 20/12" those dates.
 * Reads what {@link formatTimingBounds} writes, too. Empty for anything else.
 */
export function parseTypedBounds(
  input: string,
  today = new Date(),
): TimingBounds[] {
  const text = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!text) return [];
  const period = parseTypedPeriod(text, today);
  return period ? [period] : parseTypedRange(text);
}

/**
 * {@link formatTimingBounds}, as a duration field shows it to edit: with the
 * years when the short label would read back as other dates ("5 Jan – 10
 * Jan" of this year, read in December, is next January's).
 */
export function editableTimingBoundsLabel(
  bounds: TimingBounds,
  today = new Date(),
): string {
  const label = formatTimingBounds(bounds);
  if (bounds.type !== "period") return label;
  const { start, end } = bounds.value;
  if (!start || !end) return label;
  const from = periodBoundToLocalDate(start);
  const to = periodBoundToLocalDate(end);
  const [read] = parseTypedBounds(label, today);
  if (
    read?.type === "period" &&
    read.value.start &&
    read.value.end &&
    isSameDay(periodBoundToLocalDate(read.value.start), from) &&
    isSameDay(periodBoundToLocalDate(read.value.end), to)
  ) {
    return label;
  }
  const day = (date: Date) => format(date, "d MMM yyyy");
  return isSameDay(from, to) ? day(from) : `${day(from)} – ${day(to)}`;
}

export interface Timing {
  repeat: {
    frequency: number;
    period: string;
    period_unit: (typeof UCUM_TIME_UNITS)[number];
    // Exactly one of bounds_duration / bounds_range / bounds_period is set.
    // ponytail: not encoded as a discriminated union — backend enforces the
    // one-of constraint; switch to a union if the form needs to enforce it too.
    bounds_duration?: BoundsDuration;
    bounds_range?: TimingRange;
    bounds_period?: PeriodSpec;
  };
  /** Optional in FHIR (0..1). Omitted for text-only dosage patterns. */
  code?: Code;
}

export interface MedicationRequestDosageInstruction {
  sequence?: number;
  /**
   * Form only, never saved: the start and end dose of an old taper ("40 →
   * 10 mg", a dose range before ranges meant a dose each time) copied into a
   * new order. Its dose is left to enter again; this says what it was.
   */
  legacy_taper_dose?: DoseRange;
  text?: string;
  additional_instruction?: Code[];
  patient_instruction?: string;
  timing?: Timing;
  /**
   * True if it is a PRN medication
   */
  as_needed_boolean: boolean;
  /**
   * If it is a PRN medication (as_needed_boolean is true), the indicator.
   */
  // Todo: Implement a selector for PRN as needed reason, Backend value set: system-as-needed-reason
  as_needed_for?: Code;
  site?: Code;
  route?: Code;
  method?: Code;
  /**
   * One of `dose_quantity` or `dose_range` must be present.
   * `type` is optional and defaults to `ordered`.
   *
   * - If `type` is `ordered`, the dose specified is as ordered by the prescriber.
   * - If `type` is `calculated`, the dose specified is calculated by the prescriber or the system.
   */
  dose_and_rate?: {
    type: "ordered" | "calculated";
    dose_quantity?: DosageQuantity;
    dose_range?: DoseRange;
  };
  max_dose_per_period?: DoseRange;
}

export enum MedicationRequestDispenseStatus {
  complete = "complete",
  partial = "partial",
  incomplete = "incomplete",
}

export interface MedicationRequest {
  readonly id?: string;
  status?: MedicationRequestStatus;
  status_reason?: MedicationRequestStatusReason;
  intent?: MedicationRequestIntent;
  category?: MedicationCategory;
  priority?: "stat" | "urgent" | "asap" | "routine";
  do_not_perform: boolean;
  medication?: Code;
  encounter?: string; // UUID
  dosage_instruction: MedicationRequestDosageInstruction[];
  note?: string;
  authored_on: string;
  created_by?: UserReadMinimal;
  requested_product?: string;
  requested_product_internal?: ProductKnowledgeBase;
  dispense_status?: MedicationRequestDispenseStatus;
  requester: UserReadMinimal;
}

export type MedicationRequestTemplateSpec = Omit<
  MedicationRequest,
  | "id"
  | "created_by"
  | "authored_on"
  | "requested_product_internal"
  | "encounter"
  | "authored_on"
  | "requester"
  | "dispense_status"
>;

export interface MedicationRequestCreate extends MedicationRequest {
  create_prescription?: PrescriptionCreate;
  dirty?: boolean;
  /**
   * Client-only. Indexes of dosage instructions whose fixed start/end dates
   * (`bounds_period`) were copied from a past order or a template. Those dates
   * override `authored_on`, so the prescriber must pick them again before
   * saving.
   */
  unconfirmed_period_indexes?: number[];
  /**
   * Client-only. Tells this row apart from any other, even one for the same
   * medicine (a template can add it twice), across edits and removals.
   */
  row_key?: string;
}

export interface MedicationRequestRequest extends Omit<
  MedicationRequest,
  "requester"
> {
  requester?: string;
}

export enum MedicationPriority {
  STAT = "stat",
  URGENT = "urgent",
  ASAP = "asap",
  ROUTINE = "routine",
}

export enum MedicationCategory {
  inpatient = "inpatient",
  outpatient = "outpatient",
  community = "community",
  discharge = "discharge",
}

export interface MedicationRequestRead {
  id: string;
  status: MedicationRequestStatus;
  status_reason?: MedicationRequestStatusReason;
  intent: MedicationRequestIntent;
  category: MedicationCategory;
  priority: MedicationPriority;
  do_not_perform: boolean;
  medication: Code;
  encounter: string;
  dosage_instruction: MedicationRequestDosageInstruction[];
  note?: string;
  created_date: string;
  modified_date: string;
  created_by: UserReadMinimal;
  updated_by: UserReadMinimal;
  authored_on: string;
  requested_product?: ProductKnowledgeBase;
  inventory_items_internal?: InventoryRead[];
  dispense_status?: MedicationRequestDispenseStatus;
  requester?: UserReadMinimal;
  prescription?: PrescriptionList;
}

export const MEDICATION_REQUEST_TIMING_OPTIONS: Record<
  string,
  {
    display: string;
    timing: Timing;
  }
> = {
  BID: {
    display: "BID (1-0-1)",
    timing: {
      repeat: {
        frequency: 2,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "BID",
        display: "Two times a day",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  TID: {
    display: "TID (1-1-1)",
    timing: {
      repeat: {
        frequency: 3,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "TID",
        display: "Three times a day",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  QID: {
    display: "QID (1-1-1-1)",
    timing: {
      repeat: {
        frequency: 4,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "QID",
        display: "Four times a day",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  AM: {
    display: "AM (1-0-0)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "AM",
        display: "Every morning",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  NOON: {
    display: "NOON (0-1-0)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "NOON",
        display: "At noon",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  PM: {
    display: "PM (0-0-1)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "PM",
        display: "Every afternoon",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  BID_MORNING_NOON: {
    display: "BID (1-1-0)",
    timing: {
      repeat: {
        frequency: 2,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "BID",
        display: "Morning and noon",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  BID_NOON_NIGHT: {
    display: "BID (0-1-1)",
    timing: {
      repeat: {
        frequency: 2,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "BID",
        display: "Noon and night",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  TID_MORNING_NOON_NIGHT: {
    display: "TID (1-1-1)",
    timing: {
      repeat: {
        frequency: 3,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "TID",
        display: "Morning, noon and night",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  QD: {
    display: "QD (Once a day)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "QD",
        display: "Once a day",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  QOD: {
    display: "QOD (Alternate days)",
    timing: {
      repeat: {
        frequency: 1,
        period: "2",
        period_unit: "d",
        bounds_duration: {
          value: "2",
          unit: "d",
        },
      },
      code: {
        code: "QOD",
        display: "Alternate days",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  Q1H: {
    display: "Q1H (Every 1 hour)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "h",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "Q1H",
        display: "Every 1 hour",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  Q2H: {
    display: "Q2H (Every 2 hours)",
    timing: {
      repeat: {
        frequency: 1,
        period: "2",
        period_unit: "h",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "Q2H",
        display: "Every 2 hours",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  Q3H: {
    display: "Q3H (Every 3 hours)",
    timing: {
      repeat: {
        frequency: 1,
        period: "3",
        period_unit: "h",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "Q3H",
        display: "Every 3 hours",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  Q4H: {
    display: "Q4H (Every 4 hours)",
    timing: {
      repeat: {
        frequency: 1,
        period: "4",
        period_unit: "h",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "Q4H",
        display: "Every 4 hours",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  Q6H: {
    display: "Q6H (Every 6 hours)",
    timing: {
      repeat: {
        frequency: 1,
        period: "6",
        period_unit: "h",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "Q6H",
        display: "Every 6 hours",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  Q8H: {
    display: "Q8H (Every 8 hours)",
    timing: {
      repeat: {
        frequency: 1,
        period: "8",
        period_unit: "h",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "Q8H",
        display: "Every 8 hours",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  Q12H: {
    display: "Q12H (Every 12 hours)",
    timing: {
      repeat: {
        frequency: 1,
        period: "12",
        period_unit: "h",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "Q12H",
        display: "Every 12 hours",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  BED: {
    display: "BED (0-0-1)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "BED",
        display: "Bedtime",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  WK: {
    display: "WK (Weekly)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "wk",
        bounds_duration: {
          value: "1",
          unit: "wk",
        },
      },
      code: {
        code: "WK",
        display: "Weekly",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  MO: {
    display: "MO (Monthly)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "mo",
        bounds_duration: {
          value: "1",
          unit: "mo",
        },
      },
      code: {
        code: "MO",
        display: "Monthly",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  HS: {
    display: "HS (At bedtime)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "HS",
        display: "At bedtime",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  AC: {
    display: "AC (Before meals)",
    timing: {
      repeat: {
        frequency: 3,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "AC",
        display: "Before meals",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  PC: {
    display: "PC (After meals)",
    timing: {
      repeat: {
        frequency: 3,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "PC",
        display: "After meals",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
  STAT: {
    display: "STAT (Immediately)",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: {
          value: "1",
          unit: "d",
        },
      },
      code: {
        code: "STAT",
        display: "Immediately",
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
      },
    },
  },
} as const;

/**
 * Attempt to parse a medication string into a single MedicationRequest object.
 *
 * - Handles parentheses in the name (e.g., "Indinavir (as indinavir sulfate) ...")
 * - Handles numeric doses for mg, g, mcg, unit/mL, etc.
 * - Detects route: "oral", "injection", etc.
 * - Detects form: "tablet", "capsule", "solution for injection", "granules sachet", etc.
 *
 * You can extend the dictionaries & regex to cover more cases (IV, subcutaneous, brand names, etc.).
 */
export function parseMedicationStringToRequest(
  requester: UserReadMinimal,
  medication?: Code,
  productKnowledge?: ProductKnowledgeBase,
): MedicationRequest {
  const dosageInstruction: MedicationRequestDosageInstruction = {
    as_needed_boolean: false,
  };

  if (productKnowledge?.base_unit) {
    dosageInstruction.dose_and_rate = {
      type: "ordered",
      dose_quantity: {
        value: "1",
        unit: productKnowledge.base_unit,
      },
    };
  }

  const medicationRequest: MedicationRequest = {
    do_not_perform: false,
    dosage_instruction: [dosageInstruction],
    ...(medication ? { medication } : {}),
    ...(productKnowledge
      ? {
          requested_product: productKnowledge.id,
          requested_product_internal: productKnowledge,
        }
      : {}),
    status: "active",
    intent: "order",
    priority: "routine",
    category: MedicationCategory.inpatient,
    authored_on: new Date().toISOString(),
    requester: requester,
  };

  return medicationRequest;
}

export function displayMedicationName(
  medication?:
    MedicationRequest | MedicationRequestRead | MedicationRequestCreate,
): string {
  if (!medication) {
    return "";
  }
  if ("requested_product_internal" in medication) {
    // This is a MedicationRequest
    return (
      medication.medication?.display ||
      medication.requested_product_internal?.name ||
      ""
    );
  }
  // This is a MedicationRequestRead
  return (
    medication.medication?.display ||
    (typeof medication.requested_product !== "string"
      ? medication.requested_product?.name
      : "") ||
    ""
  );
}

// ---------------------------------------------------------------------------
// M-A-N (Morning-Afternoon-Night) Frequency Helpers
// ---------------------------------------------------------------------------

/**
 * Maps common M-A-N shorthand strings to their FHIR timing option keys.
 * Each entry has: the M-A-N string, a human-readable label, and the key
 * into MEDICATION_REQUEST_TIMING_OPTIONS for the FHIR mapping.
 */
export const MAN_FREQUENCY_PRESETS: {
  man: string;
  label: string;
  timingKey: string;
}[] = [
  { man: "1-0-1", label: "Twice a day", timingKey: "BID" },
  { man: "1-1-1", label: "Thrice a day", timingKey: "TID" },
  { man: "1-0-0", label: "Morning only", timingKey: "AM" },
  { man: "0-0-1", label: "Night only", timingKey: "PM" },
  { man: "0-1-0", label: "Noon only", timingKey: "NOON" },
  { man: "1-1-0", label: "Morning & Noon", timingKey: "BID_MORNING_NOON" },
  { man: "0-1-1", label: "Noon & Night", timingKey: "BID_NOON_NIGHT" },
  { man: "1-1-1-1", label: "Four times a day", timingKey: "QID" },
];

/**
 * Regex that matches a valid (possibly partial) M-A-N pattern.
 * Each slot is a number or fraction (e.g. 1, 1/2, 1/4).
 * Full pattern: slot(-slot){1,3}  (2 to 4 slots separated by dashes)
 */
const MAN_SLOT_RE = /[\d]+(?:\/[\d]+)?/;
const MAN_FULL_RE = /^[\d]+(?:\/[\d]+)?(-[\d]+(?:\/[\d]+)?){1,3}$/;

/** Common dose values used when generating M-A-N completions. */
const COMMON_SLOT_VALUES = ["0", "1/4", "1/3", "1/2", "1", "2"];

/**
 * Evaluate a single M-A-N slot string to a number (handles fractions).
 * e.g. "1/2" → 0.5, "2" → 2, "0" → 0
 */
export function evalSlot(slot: string): number {
  if (slot.includes("/")) {
    const [num, den] = slot.split("/").map(Number);
    return den ? num / den : 0;
  }
  return Number(slot) || 0;
}

/**
 * Given what the user has typed so far, generate dynamic M-A-N completion
 * suggestions. This is the brain of the smart autocomplete.
 *
 * Examples:
 *   ""       → popular presets (1-0-1, 1-1-1, 0-0-1, ...)
 *   "1"      → 1-0-0, 1-0-1, 1-1-0, 1-1-1
 *   "1-"     → 1-0-0, 1-0-1, 1-1-0, 1-1-1
 *   "1-0"    → 1-0-0, 1-0-1
 *   "1-0-"   → 1-0-0, 1-0-1
 *   "1/2-"   → 1/2-0-0, 1/2-0-1, 1/2-0-1/2, 1/2-1/2-1/2, ...
 *   "1-0-1"  → exact match + 4-slot extensions
 */
export function generateManSuggestions(
  input: string,
): { value: string; label: string }[] {
  const trimmed = input.trim();

  // Empty input: show popular presets
  if (!trimmed) {
    return MAN_FREQUENCY_PRESETS.slice(0, 8).map((p) => ({
      value: p.man,
      label: `${p.man} (${p.label})`,
    }));
  }

  // Check if input looks like a M-A-N pattern (numbers, fractions, dashes)
  const isManLike = /^[\d/]+(-[\d/]*)*-?$/.test(trimmed);
  if (!isManLike) return [];

  const endsWithDash = trimmed.endsWith("-");
  const parts = trimmed.split("-").filter((p) => p !== "");
  const partialLast = endsWithDash ? "" : parts[parts.length - 1];

  // Determine the typed slots (complete ones)
  const completedSlots = endsWithDash ? parts : parts.slice(0, -1);
  const prefix = completedSlots.join("-");

  // Build the set of slot values to use for completions.
  // Always include 0 and 1. Also include any unique fractional value
  // the user has typed, so "1/2-" generates "1/2-0-...", "1/2-1/2-..." etc.
  const slotValues = [...COMMON_SLOT_VALUES];
  for (const slot of completedSlots) {
    if (!slotValues.includes(slot) && MAN_SLOT_RE.test(slot)) {
      slotValues.push(slot);
    }
  }
  // Deduplicate, and order by likelihood: what was typed in full first
  // ("1" before "1/4" for "1-1"), then whole amounts, then fractions, so
  // Enter (which takes the first) gives the common dose.
  const slotRank = (slot: string) =>
    slot === partialLast ? 0 : slot.includes("/") ? 2 : 1;
  const uniqueSlotValues = [...new Set(slotValues)].sort(
    (a, b) => slotRank(a) - slotRank(b),
  );

  const suggestions: { value: string; label: string }[] = [];
  const seen = new Set<string>();

  const addSuggestion = (man: string) => {
    if (seen.has(man)) return;
    seen.add(man);
    // Find if this matches a known preset
    const preset = MAN_FREQUENCY_PRESETS.find((p) => p.man === man);
    suggestions.push({
      value: man,
      label: preset ? `${man} (${preset.label})` : man,
    });
  };

  // If user typed a complete or partial first slot only (no dash yet)
  if (parts.length === 1 && !endsWithDash) {
    const firstSlot = parts[0];
    // Generate 3-part completions
    for (const mid of ["0", "1", firstSlot]) {
      for (const last of ["0", "1", firstSlot]) {
        const candidate = `${firstSlot}-${mid}-${last}`;
        if (MAN_FULL_RE.test(candidate)) {
          addSuggestion(candidate);
        }
      }
    }
    // Also show 4-part if common
    addSuggestion(`${firstSlot}-${firstSlot}-${firstSlot}-${firstSlot}`);
    return suggestions;
  }

  // If we have 1 completed slot and are starting second slot
  if (completedSlots.length === 1) {
    const first = completedSlots[0];
    const filteredSlotValues = partialLast
      ? uniqueSlotValues.filter((v) => v.startsWith(partialLast))
      : uniqueSlotValues;
    for (const mid of filteredSlotValues) {
      for (const last of ["0", "1", first]) {
        const candidate = `${first}-${mid}-${last}`;
        if (MAN_FULL_RE.test(candidate)) {
          addSuggestion(candidate);
        }
      }
    }
    return suggestions;
  }

  // If we have 2 completed slots and are starting third
  if (completedSlots.length === 2) {
    const filteredSlotValues = partialLast
      ? uniqueSlotValues.filter((v) => v.startsWith(partialLast))
      : uniqueSlotValues;
    for (const last of filteredSlotValues) {
      const candidate = `${prefix}-${last}`;
      if (MAN_FULL_RE.test(candidate)) {
        addSuggestion(candidate);
      }
    }
    // Also offer 4-part extensions
    for (const last of filteredSlotValues) {
      for (const fourth of ["0", "1"]) {
        const candidate = `${prefix}-${last}-${fourth}`;
        if (MAN_FULL_RE.test(candidate)) {
          addSuggestion(candidate);
        }
      }
    }
    return suggestions;
  }

  // If we have 3 completed slots — it's a complete 3-part M-A-N
  if (completedSlots.length === 3 && !endsWithDash && !partialLast) {
    const threePartMan = completedSlots.join("-");
    addSuggestion(threePartMan);
    // Also offer 4-part extensions
    for (const fourth of uniqueSlotValues) {
      const candidate = `${threePartMan}-${fourth}`;
      if (MAN_FULL_RE.test(candidate)) {
        addSuggestion(candidate);
      }
    }
    return suggestions;
  }

  // If we have 3 completed slots and starting 4th
  if (completedSlots.length === 3 && (endsWithDash || partialLast)) {
    const filteredSlotValues = partialLast
      ? uniqueSlotValues.filter((v) => v.startsWith(partialLast))
      : uniqueSlotValues;
    for (const fourth of filteredSlotValues) {
      const candidate = `${prefix}-${fourth}`;
      if (MAN_FULL_RE.test(candidate)) {
        addSuggestion(candidate);
      }
    }
    return suggestions;
  }

  // 4-part complete
  if (completedSlots.length === 4) {
    addSuggestion(completedSlots.join("-"));
    return suggestions;
  }

  return suggestions;
}

/**
 * Count the number of non-zero dose slots in a M-A-N string.
 * This is used to infer the FHIR frequency (doses per day) for
 * non-standard patterns stored as text.
 *
 * "1-1/2-0" → 2 (morning + noon)
 * "1-0-1"   → 2
 * "1-1-1"   → 3
 * "0-0-1"   → 1
 */
export function countManDosesPerDay(manString: string): number {
  if (!MAN_FULL_RE.test(manString)) return 1; // fallback
  const slots = manString.split("-");
  const nonZero = slots.filter((s) => evalSlot(s) > 0).length;
  return Math.max(nonZero, 1); // at least 1
}

/**
 * Sum the actual slot values from a M-A-N string.
 * E.g. "1/2-1-1/2" → 0.5 + 1 + 0.5 = 2
 *      "1-2-3"     → 1 + 2 + 3 = 6
 *      "1-0-1"     → 1 + 0 + 1 = 2
 * Returns null if the string isn't a valid M-A-N pattern.
 */
export function sumManSlots(manString: string): number | null {
  if (!MAN_FULL_RE.test(manString)) return null;
  const slots = manString.split("-");
  let total = 0;
  for (const slot of slots) {
    total += evalSlot(slot);
  }
  return total > 0 ? total : null;
}

/**
 * Build a minimal Timing object for a text-only dosage pattern.
 * No `code` is set (since the pattern doesn't map to a standard code).
 * The frequency is inferred from the number of non-zero M-A-N slots.
 */
export function buildTimingForTextDosage(
  manText: string,
  boundsDuration: BoundsDuration,
): Timing {
  const freq = countManDosesPerDay(manText);
  return {
    repeat: {
      frequency: freq,
      period: "1",
      period_unit: "d",
      bounds_duration: boundsDuration,
    },
    // No `code` -- intentionally omitted for text-only patterns
  };
}

/**
 * Given a M-A-N string, find the best FHIR Timing match.
 * For standard uniform patterns, returns the exact timing from
 * MEDICATION_REQUEST_TIMING_OPTIONS. For non-standard patterns, returns
 * undefined (caller should store as dosageInstruction.text instead).
 */
export function manToFhirTiming(
  manString: string,
):
  | { timing: Timing; asNeeded: false }
  | { timing: undefined; asNeeded: true }
  | undefined {
  // Check SOS / PRN
  if (manString.toUpperCase() === "SOS") {
    return { timing: undefined, asNeeded: true };
  }

  // Check exact preset match
  const preset = MAN_FREQUENCY_PRESETS.find((p) => p.man === manString);
  if (preset) {
    const timingOption = MEDICATION_REQUEST_TIMING_OPTIONS[preset.timingKey];
    if (timingOption) {
      return {
        timing: structuredClone(timingOption.timing),
        asNeeded: false,
      };
    }
  }

  // Check if it's a FHIR timing key directly (e.g. user typed "Q6H")
  const directKey = manString.toUpperCase();
  if (directKey in MEDICATION_REQUEST_TIMING_OPTIONS) {
    const timingOption = MEDICATION_REQUEST_TIMING_OPTIONS[directKey];
    return {
      timing: structuredClone(timingOption.timing),
      asNeeded: false,
    };
  }

  // Non-standard pattern — no FHIR timing match
  return undefined;
}

/**
 * Reverse map: convert existing FHIR dosageInstruction back to a M-A-N
 * display string for the frequency input field.
 *
 * Priority:
 * 1. If dosageInstruction.text exists, return it
 * 2. If timing matches a known preset, return the M-A-N string
 * 3. If as_needed, return "SOS"
 * 4. If timing code matches a FHIR option, return the option key
 * 5. Empty string
 */
export function fhirDosageToFrequencyValue(
  dosageInstruction?: MedicationRequestDosageInstruction,
): string {
  if (!dosageInstruction) return "";

  // 1. PRN/SOS takes highest priority
  if (dosageInstruction.as_needed_boolean) return "SOS";

  // 2. Explicit text
  if (dosageInstruction.text) return dosageInstruction.text;

  // 3. Check timing code against M-A-N presets
  if (dosageInstruction.timing?.code?.code) {
    const code = dosageInstruction.timing.code.code;
    // Find preset with matching timing key
    const preset = MAN_FREQUENCY_PRESETS.find((p) => {
      const opt = MEDICATION_REQUEST_TIMING_OPTIONS[p.timingKey];
      return opt?.timing.code?.code === code;
    });
    if (preset) return preset.man;

    // Fallback to FHIR code key
    const timingKey = Object.keys(MEDICATION_REQUEST_TIMING_OPTIONS).find(
      (key) =>
        MEDICATION_REQUEST_TIMING_OPTIONS[key].timing.code?.code === code,
    );
    if (timingKey) return timingKey;
  }

  return "";
}

/**
 * Get display label for a frequency value (for showing in tables/summaries).
 */
export function getFrequencyDisplayLabel(
  dosageInstruction?: MedicationRequestDosageInstruction,
): string {
  if (!dosageInstruction) return "";

  // Text field takes priority
  if (dosageInstruction.text) {
    const preset = MAN_FREQUENCY_PRESETS.find(
      (p) => p.man === dosageInstruction.text,
    );
    return preset
      ? `${dosageInstruction.text} (${preset.label})`
      : dosageInstruction.text;
  }

  if (dosageInstruction.as_needed_boolean) return "SOS";

  if (dosageInstruction.timing?.code?.code) {
    const code = dosageInstruction.timing.code.code;
    const preset = MAN_FREQUENCY_PRESETS.find((p) => {
      const opt = MEDICATION_REQUEST_TIMING_OPTIONS[p.timingKey];
      return opt?.timing.code?.code === code;
    });
    if (preset) return `${preset.man} (${preset.label})`;

    const opt = Object.values(MEDICATION_REQUEST_TIMING_OPTIONS).find(
      (o) => o.timing.code?.code === code,
    );
    if (opt) return opt.display;
  }

  return "";
}

// ---------------------------------------------------------------------------
// Duration Helpers
// ---------------------------------------------------------------------------

export const DURATION_UNIT_LABELS: Record<
  (typeof UCUM_TIME_UNITS)[number],
  { singular: string; plural: string; shorthand: string }
> = {
  d: { singular: "day", plural: "days", shorthand: "d" },
  h: { singular: "hour", plural: "hours", shorthand: "h" },
  wk: { singular: "week", plural: "weeks", shorthand: "w" },
  mo: { singular: "month", plural: "months", shorthand: "m" },
  a: { singular: "year", plural: "years", shorthand: "y" },
};

/**
 * Parse a duration string like "5 days", "2w", "3 months" into BoundsDuration.
 */
export function parseDurationString(input: string): BoundsDuration | undefined {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return undefined;

  // Try patterns: "5 days", "5d", "5days", "2 weeks", "2w"
  const match = trimmed.match(/^(\d+\.?\d*)\s*([a-z]*)/);
  if (!match) return undefined;

  const numStr = match[1];
  const unitStr = match[2] || "";

  // Map common strings to UCUM units
  const unitMap: Record<string, (typeof UCUM_TIME_UNITS)[number]> = {
    d: "d",
    day: "d",
    days: "d",
    h: "h",
    hr: "h",
    hrs: "h",
    hour: "h",
    hours: "h",
    w: "wk",
    wk: "wk",
    wks: "wk",
    week: "wk",
    weeks: "wk",
    mo: "mo",
    mos: "mo",
    month: "mo",
    months: "mo",
    y: "a",
    yr: "a",
    yrs: "a",
    year: "a",
    years: "a",
  };

  const unit = unitMap[unitStr];
  if (!unit && unitStr) return undefined;

  return { value: numStr, unit: unit || "d" };
}

/**
 * Generate duration suggestions from what the user has typed.
 */
export function generateDurationSuggestions(
  input: string,
): { value: string; label: string }[] {
  const trimmed = input.trim();

  // Default popular durations when empty
  if (!trimmed) {
    return [
      { value: "3-d", label: "3 days" },
      { value: "5-d", label: "5 days" },
      { value: "7-d", label: "7 days" },
      { value: "10-d", label: "10 days" },
      { value: "14-d", label: "14 days" },
      { value: "1-mo", label: "1 month" },
    ];
  }

  // Extract numeric part
  const numMatch = trimmed.match(/^(\d+\.?\d*)\s*(.*)/);
  if (!numMatch) return [];

  const num = numMatch[1];
  const unitHint = numMatch[2]?.toLowerCase() || "";
  const numVal = parseFloat(num);
  if (isNaN(numVal) || numVal <= 0) return [];

  const suggestions: { value: string; label: string }[] = [];

  // Units to suggest, ordered by likelihood: days first (Enter takes the
  // first), then hours, for small numbers only.
  const units: (typeof UCUM_TIME_UNITS)[number][] = ["d", "wk", "mo", "a"];
  if (numVal <= 72) units.splice(1, 0, "h");

  for (const unit of units) {
    const info = DURATION_UNIT_LABELS[unit];
    const label = `${num} ${numVal === 1 ? info.singular : info.plural}`;
    const encodedValue = `${num}-${unit}`;

    // If user typed a unit hint, filter to matching units
    if (unitHint) {
      if (
        info.shorthand.startsWith(unitHint) ||
        info.singular.startsWith(unitHint) ||
        info.plural.startsWith(unitHint) ||
        unit.startsWith(unitHint)
      ) {
        suggestions.push({ value: encodedValue, label });
      }
    } else {
      suggestions.push({ value: encodedValue, label });
    }
  }

  // Smart equivalent: if typing "14", also suggest "2 weeks"
  if (!unitHint) {
    if (numVal % 7 === 0 && numVal >= 7) {
      const weeks = numVal / 7;
      const key = `${weeks}-wk`;
      if (!suggestions.find((s) => s.value === key)) {
        suggestions.push({
          value: key,
          label: `${weeks} ${weeks === 1 ? "week" : "weeks"}`,
        });
      }
    }
    if (numVal % 30 === 0 && numVal >= 30) {
      const months = numVal / 30;
      const key = `${months}-mo`;
      if (!suggestions.find((s) => s.value === key)) {
        suggestions.push({
          value: key,
          label: `${months} ${months === 1 ? "month" : "months"}`,
        });
      }
    }
  }

  return suggestions;
}

/**
 * Decode a duration autocomplete value ("5-d") to BoundsDuration.
 */
export function decodeDurationValue(
  encoded: string,
): BoundsDuration | undefined {
  const [value, unit] = encoded.split("-");
  if (!value || !unit) return undefined;
  if (!UCUM_TIME_UNITS.includes(unit as (typeof UCUM_TIME_UNITS)[number])) {
    return undefined;
  }
  return { value, unit: unit as (typeof UCUM_TIME_UNITS)[number] };
}

/**
 * Format a BoundsDuration as a human-readable label.
 */
export function formatDurationLabel(duration?: BoundsDuration): string {
  if (!duration?.value || duration.value === "0") return "";
  const info = DURATION_UNIT_LABELS[duration.unit];
  if (!info) return `${duration.value} ${duration.unit}`;
  const numVal = parseFloat(duration.value);
  return `${duration.value} ${numVal === 1 ? info.singular : info.plural}`;
}

/** i18n key describing why a {@link TimingBounds} is invalid. */
export type TimingBoundsError =
  | "invalid_duration"
  | "invalid_day_range"
  | "range_too_long"
  | "invalid_period_dates";

/**
 * False for a range so long its end, counted from now, is past the last date
 * there is ("Day 1–99999999"): it has no dates to show or save.
 */
function rangeEndsOnADate(high: BoundsDuration): boolean {
  const hours = convertToHours(high.value, high.unit).toNumber();
  return isValidDate(new Date(Date.now() + hours * 3_600_000));
}

/**
 * Validate the *contents* of a {@link TimingBounds} — not just its presence:
 * duration is a positive whole number with a known unit; a range is positive
 * with `low <= high`; a period has both dates with `start <= end`. Returns an
 * i18n key for the problem, or null when valid. Shared by the duration picker
 * and the questionnaire submit gate so both agree on what "valid" means.
 */
export function validateTimingBounds(
  bounds: TimingBounds,
): TimingBoundsError | null {
  switch (bounds.type) {
    case "duration": {
      const n = Number(bounds.value.value);
      const validUnit = UCUM_TIME_UNITS.includes(bounds.value.unit);
      return Number.isInteger(n) && n > 0 && validUnit
        ? null
        : "invalid_duration";
    }
    case "range": {
      const low = Number(bounds.value.low.value);
      const high = Number(bounds.value.high.value);
      const ok =
        Number.isInteger(low) &&
        Number.isInteger(high) &&
        low > 0 &&
        high > 0 &&
        low <= high;
      if (!ok) return "invalid_day_range";
      return rangeEndsOnADate(bounds.value.high) ? null : "range_too_long";
    }
    case "period": {
      const { start, end } = bounds.value;
      if (!start || !end) return "invalid_period_dates";
      return new Date(start).getTime() <= new Date(end).getTime()
        ? null
        : "invalid_period_dates";
    }
  }
}

// ─── Date-only <-> ISO helpers (timezone-stable) ────────────────────
//
// Period bounds are calendar dates, not instants. We anchor them at UTC so a
// "YYYY-MM-DD" round-trips to the same calendar day regardless of the user's
// timezone (a naive `new Date("YYYY-MM-DDT00:00:00")` would shift the day for
// UTC+ users — e.g. clinicians on care.ohc.network at +5:30).

/** "YYYY-MM-DD" from a stored ISO timestamp (UTC calendar date). */
export function dateOnly(iso?: string): string {
  return iso ? iso.slice(0, 10) : "";
}

/** A "YYYY-MM-DD" value to a UTC ISO timestamp at the day's start or end. */
export function dateOnlyToIso(
  date: string,
  endOfDay = false,
): string | undefined {
  if (!date) return undefined;
  return `${date}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`;
}

// ─── Shared dose-quantity computation helpers ───────────────────────

export function convertToHours(value: string, unit: string): Decimal {
  switch (unit) {
    case "h":
      return new Decimal(value);
    case "d":
      return multiply(value, 24) as Decimal;
    case "wk":
      return multiply(value, 24 * 7) as Decimal;
    case "mo":
      return multiply(value, 24 * 30) as Decimal;
    case "a":
      return multiply(value, 24 * 365) as Decimal;
    default:
      return new Decimal(0);
  }
}

/**
 * The course length in hours from whichever scheduling bound is set: a
 * duration directly, a range by its inclusive span (day 4 → day 7 is 4 days),
 * or a period by `end - start`. In hours, so an hour range stays exact ("Hour
 * 1–4" is 4 hours, not 4/24 of a day rounded). Null when no usable bound is
 * set.
 */
function effectiveDurationHours(repeat: Timing["repeat"]): Decimal | null {
  if (repeat.bounds_duration && repeat.bounds_duration.value !== "0") {
    return convertToHours(
      repeat.bounds_duration.value,
      repeat.bounds_duration.unit,
    );
  }
  if (repeat.bounds_range) {
    const { low, high } = repeat.bounds_range;
    // Inclusive of both ends: day 4 → day 7 is 4 days, week 1 → 2 is 14.
    // Each end in its own unit: from the end of unit `low - 1` to the end
    // of `high` (week 2 → day 15 is 8 days).
    return convertToHours(high.value, high.unit).minus(
      convertToHours(String(Number(low.value) - 1), low.unit),
    );
  }
  if (repeat.bounds_period?.start && repeat.bounds_period.end) {
    const ms =
      new Date(repeat.bounds_period.end).getTime() -
      new Date(repeat.bounds_period.start).getTime();
    if (ms <= 0) return null;
    return divide(ms, 3_600_000) as Decimal;
  }
  return null;
}

export function computeTotalDoseQuantity(
  instruction: MedicationRequestDosageInstruction,
): Decimal | null {
  const doseValue = instruction.dose_and_rate?.dose_quantity?.value;
  if (!doseValue) return null;

  const repeat = instruction.timing?.repeat;
  if (!repeat?.period_unit) return null;

  // Course length from duration / range / period (not just bounds_duration).
  const totalDurationInHours = effectiveDurationHours(repeat);
  if (totalDurationInHours === null || !totalDurationInHours.greaterThan(0)) {
    return null;
  }

  const { frequency = 1, period = "1", period_unit } = repeat;

  // M-A-N text patterns: compute from actual slot values
  if (instruction.text) {
    const slotSum = sumManSlots(instruction.text);
    if (slotSum !== null) {
      // Slots are per day.
      const durationDays = divide(totalDurationInHours, 24);
      return multiply(multiply(doseValue, slotSum), durationDays) as Decimal;
    }
    // Not a valid M-A-N pattern -- fall through to standard FHIR computation
  }

  // Standard FHIR: dose × numberOfDoses
  const periodInHours = convertToHours(period, period_unit);

  if (isZero(periodInHours)) return null;

  const doseIntervalInHours = divide(periodInHours, frequency);
  if (isZero(doseIntervalInHours)) return null;

  const numberOfDoses = divide(
    totalDurationInHours,
    doseIntervalInHours,
  ).ceil();

  if (instruction.dose_and_rate?.dose_range) {
    const lowDose = instruction.dose_and_rate.dose_range.low.value || "0";
    const highDose = instruction.dose_and_rate.dose_range.high.value || "0";
    const avgDose = divide(add(lowDose, highDose), 2);
    return multiply(avgDose, numberOfDoses) as Decimal;
  }

  return multiply(doseValue, numberOfDoses) as Decimal;
}
