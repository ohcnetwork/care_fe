import {
  differenceInCalendarDays,
  differenceInMonths,
  differenceInYears,
  startOfDay,
  subDays,
  subMonths,
  subWeeks,
  subYears,
} from "date-fns";

/** The earliest date the date pickers accept or show. */
export const EARLIEST_DATE = new Date(1900, 0, 1);

export type DateInputError =
  /** Nothing typed. */
  | "empty"
  /** The start of something that could still become valid ("14/11/", "3 we"). */
  | "incomplete"
  | "unrecognised"
  /** The right shape, but no such day (31/02/2026). */
  | "nonexistent"
  | "future"
  | "past"
  | "before_min"
  | "after_max";

export type DateInputResult = { date: Date } | { error: DateInputError };

export interface DateInputOptions {
  /** Durations counted back from today: "3d", "2 weeks ago", "1y". Default true. */
  relative?: boolean;
  /**
   * Month names ("12 Mar 2025") and dates without a year ("14/11"). Default
   * true. Without these, only the DateRangePicker's numeric forms parse.
   */
  loose?: boolean;
  /**
   * Dates after today are an error. Two-digit years also resolve to the
   * latest year that is not in the future ("14/11/40" is 1940).
   */
  disableFuture?: boolean;
  disablePast?: boolean;
  minDate?: Date;
  maxDate?: Date;
}

const MONTHS = [
  ["jan", "january"],
  ["feb", "february"],
  ["mar", "march"],
  ["apr", "april"],
  ["may"],
  ["jun", "june"],
  ["jul", "july"],
  ["aug", "august"],
  ["sep", "sept", "september"],
  ["oct", "october"],
  ["nov", "november"],
  ["dec", "december"],
];

const UNITS: Record<string, "day" | "week" | "month" | "year"> = {
  d: "day",
  day: "day",
  days: "day",
  w: "week",
  wk: "week",
  wks: "week",
  week: "week",
  weeks: "week",
  m: "month",
  mo: "month",
  mos: "month",
  mon: "month",
  mons: "month",
  month: "month",
  months: "month",
  y: "year",
  yr: "year",
  yrs: "year",
  year: "year",
  years: "year",
};
const UNIT_WORDS = Object.keys(UNITS);
/** Only UNITS' own words: "constructor" or "toString" are not units. */
const unitOf = (word: string) =>
  Object.hasOwn(UNITS, word) ? UNITS[word] : undefined;
const SUBTRACT = {
  day: subDays,
  week: subWeeks,
  month: subMonths,
  year: subYears,
};

/** date-fns' two-digit year rule: the year within 50 years either side of today's. */
function nearestCentury(twoDigitYear: number, currentYear: number) {
  const rangeEnd = currentYear + 50;
  const century = Math.trunc(rangeEnd / 100) * 100;
  return twoDigitYear + century - (twoDigitYear >= rangeEnd % 100 ? 100 : 0);
}

function fullYear(text: string, today: Date, pastOnly: boolean) {
  const value = Number(text);
  if (text.length === 4) return value;
  const currentYear = today.getFullYear();
  if (!pastOnly) return nearestCentury(value, currentYear);
  const year = Math.trunc(currentYear / 100) * 100 + value;
  return year > currentYear ? year - 100 : year;
}

/** The day, or undefined when the day, month and year don't make one. */
function calendarDate(year: number, month: number, day: number) {
  const date = new Date(year, month - 1, day);
  date.setFullYear(year);
  return date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
    ? date
    : undefined;
}

function monthNumber(word: string) {
  const index = MONTHS.findIndex((names) => names.includes(word));
  return index === -1 ? undefined : index + 1;
}

type Parsed = Date | "nonexistent" | undefined;

function parseShape(
  value: string,
  today: Date,
  { relative = true, loose = true, disableFuture = false }: DateInputOptions,
): Parsed {
  if (value === "t" || value === "today") return today;
  if (value === "y" || value === "yesterday") return subDays(today, 1);

  const build = (day: string, month: number, year?: string) =>
    calendarDate(
      year ? fullYear(year, today, disableFuture) : today.getFullYear(),
      month,
      Number(day),
    ) ?? "nonexistent";

  // 14/11/2026, 14-11-26, 14.11.2026, and with `loose`, 14/11.
  const numeric = value.match(
    /^(\d{1,2})([/.-])(\d{1,2})(?:\2(\d{4}|\d{2}))?$/,
  );
  if (numeric && (numeric[4] || loose)) {
    return build(numeric[1], Number(numeric[3]), numeric[4]);
  }
  // 14112026 and 141126, as the DateRangePicker accepts.
  const compact = value.match(/^(\d{2})(\d{2})(\d{4}|\d{2})$/);
  if (compact) return build(compact[1], Number(compact[2]), compact[3]);

  if (loose) {
    // 12 mar 2025, 12 March 25, 12th Mar, 2025, 12 mar.
    const named = value.match(
      /^(\d{1,2})(?:st|nd|rd|th)?\s*([a-z]+)\.?(?:,?\s+(\d{4}|\d{2}))?$/,
    );
    const month = named && monthNumber(named[2]);
    if (named && month) return build(named[1], month, named[3]);
  }

  if (relative) {
    const duration = value.match(/^(\d{1,4})\s*([a-z]+)(?:\s+ago)?$/);
    const unit = duration && unitOf(duration[2]);
    if (duration && unit) return SUBTRACT[unit](today, Number(duration[1]));
  }
  return undefined;
}

/** Whether more typing could still make `value` parse. */
function isIncomplete(value: string, { relative = true, loose = true }) {
  // A numeric date part way through: 1, 14/, 14/11/, 14/11/202, 141120.
  if (/^\d{1,2}(?:([/.-])(?:\d{1,2}(?:\1\d{0,3})?)?)?$/.test(value))
    return true;
  if (/^\d{1,7}$/.test(value)) return true;
  if (!loose && !relative) return false;
  if ("today".startsWith(value) || "yesterday".startsWith(value)) return true;
  const startsMonth = (word: string) =>
    MONTHS.some((names) => names.some((n) => n.startsWith(word)));
  // A day with its ordinal part way through (12t, 1s), or then the start of
  // a month (12th, 12th ma): only dates take one.
  if (/^\d{1,2}[snrt]$/.test(value)) return loose;
  const ordinal = value.match(/^\d{1,2}(?:st|nd|rd|th)\s*([a-z]*)$/);
  if (ordinal) return loose && startsMonth(ordinal[1]);
  const words = value.match(/^\d{1,4}\s*([a-z]*)(?:\s+([a-z]*))?$/);
  if (words) {
    const [, word, ago] = words;
    if (ago === undefined) {
      return (
        (relative && UNIT_WORDS.some((unit) => unit.startsWith(word))) ||
        (loose && startsMonth(word))
      );
    }
    return relative && !!unitOf(word) && "ago".startsWith(ago);
  }
  // A month name with the year part way through: 12 mar 2, 12 march 202.
  const named = value.match(
    /^\d{1,2}(?:st|nd|rd|th)?\s*([a-z]+)\.?,?\s+\d{1,3}$/,
  );
  return loose && !!named && !!monthNumber(named[1]);
}

/**
 * Reads a typed date. Day comes before month. Accepts:
 * - 14/11/2026, 14-11-26, 14.11.2026, 14112026 and, unless `loose` is false,
 *   14/11 (this year), 12 mar 2025 and 12 march 25;
 * - unless `relative` is false, durations back from `today`: 3d, 3 days,
 *   2w, 2 weeks ago, 6m, 6 mo, 6 months, 1y, 1 yr, 1 year ago. Months and
 *   years clamp to the month's last day (31 Mar less 1 month is 28 or 29 Feb);
 * - today / t and yesterday / y.
 *
 * Returns the local start of that day, or why there is none.
 */
export function parseDateInput(
  text: string,
  today: Date,
  options: DateInputOptions = {},
): DateInputResult {
  const value = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (!value) return { error: "empty" };
  const now = startOfDay(today);
  const parsed = parseShape(value, now, options);
  if (parsed === "nonexistent") return { error: "nonexistent" };
  if (!parsed) {
    return {
      error: isIncomplete(value, options) ? "incomplete" : "unrecognised",
    };
  }
  const date = startOfDay(parsed);
  const { disableFuture, disablePast, minDate, maxDate } = options;
  if (date < EARLIEST_DATE) return { error: "before_min" };
  if (disableFuture && date > now) return { error: "future" };
  if (disablePast && date < now) return { error: "past" };
  if (minDate && date < startOfDay(minDate)) return { error: "before_min" };
  if (maxDate && date > startOfDay(maxDate)) return { error: "after_max" };
  return { date };
}

/**
 * How far `date` is from `today`, in the largest whole unit that fits:
 * days under a week, weeks under a month, months under a year, then years.
 * Negative for the past, as Intl.RelativeTimeFormat expects.
 */
export function relativeDistance(
  date: Date,
  today: Date,
): { value: number; unit: "day" | "week" | "month" | "year" } {
  const from = startOfDay(today);
  const to = startOfDay(date);
  const days = differenceInCalendarDays(to, from);
  const sign = days < 0 ? -1 : 1;
  const [earlier, later] = days < 0 ? [to, from] : [from, to];
  const years = differenceInYears(later, earlier);
  if (years > 0) return { value: sign * years, unit: "year" };
  const months = differenceInMonths(later, earlier);
  if (months > 0) return { value: sign * months, unit: "month" };
  if (Math.abs(days) >= 7) {
    return { value: sign * Math.floor(Math.abs(days) / 7), unit: "week" };
  }
  return { value: days, unit: "day" };
}
