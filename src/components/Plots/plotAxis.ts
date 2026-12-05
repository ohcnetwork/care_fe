import type { PlotPoint } from "./plotData";
import {
  effectiveBounds,
  normalBand,
  type ReferenceBand,
} from "./referenceRange";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export type Domain = [number, number];

/**
 * The time axis shared by every chart of a plot: from the window start (or
 * the first reading) to `end`, with a little room so edge readings stay clear
 * of the axes. It reaches back to anything plotted before the start, such as
 * the bar of the period that the window or the encounter starts in, which
 * stands at the middle of that period. A single reading gets half a day on
 * either side.
 */
export function timeDomain({
  times,
  start,
  end,
}: {
  times: number[];
  start?: number;
  end: number;
}): Domain {
  const last = times.length ? Math.max(...times) : end;
  const first = times.length ? Math.min(...times) : undefined;
  let lo =
    start === undefined
      ? (first ?? end - DAY)
      : Math.min(start, first ?? start);
  let hi = Math.max(end, last);
  if (hi - lo < HOUR) {
    const middle = (lo + hi) / 2;
    lo = middle - 12 * HOUR;
    hi = middle + 12 * HOUR;
  }
  const room = (hi - lo) * 0.03;
  return [lo - room, hi + room];
}

const HOUR_STEPS = [1, 2, 3, 6, 12, 24, 48, 24 * 7];

/** Tick times on local hour, day or month boundaries, at most about `maxTicks`. */
export function timeTicks([lo, hi]: Domain, maxTicks = 6): number[] {
  const span = hi - lo;
  const stepHours = HOUR_STEPS.find(
    (hours) => span / (hours * HOUR) <= maxTicks,
  );
  const ticks: number[] = [];
  const date = new Date(lo);
  date.setMinutes(0, 0, 0);
  if (stepHours === undefined) {
    // Months: the first of each month, every n months.
    const months = Math.ceil(span / (30 * DAY) / maxTicks);
    date.setHours(0);
    date.setDate(1);
    while (date.getTime() < lo) date.setMonth(date.getMonth() + 1);
    for (; date.getTime() <= hi; date.setMonth(date.getMonth() + months)) {
      ticks.push(date.getTime());
    }
    return ticks;
  }
  if (stepHours >= 24) date.setHours(0);
  else date.setHours(Math.floor(date.getHours() / stepHours) * stepHours);
  while (date.getTime() < lo) date.setHours(date.getHours() + stepHours);
  // Local midnight anchors day steps, so daylight saving changes cannot drift them.
  for (; date.getTime() <= hi; date.setHours(date.getHours() + stepHours)) {
    ticks.push(date.getTime());
  }
  return ticks;
}

/** Local midnights inside the domain, where the day changes. */
export function dayBoundaries([lo, hi]: Domain): number[] {
  const date = new Date(lo);
  date.setHours(24, 0, 0, 0);
  const days: number[] = [];
  for (; date.getTime() < hi; date.setDate(date.getDate() + 1)) {
    days.push(date.getTime());
  }
  return days;
}

function niceStep(rough: number) {
  const power = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / power;
  const nice =
    fraction <= 1
      ? 1
      : fraction <= 2
        ? 2
        : fraction <= 2.5
          ? 2.5
          : fraction <= 5
            ? 5
            : 10;
  return nice * power;
}

/**
 * The value axis: wide enough for every reading, the configured axis hint and
 * the normal band (so readings are always seen against it), rounded out to
 * even ticks.
 */
export function valueAxis({
  values,
  bands,
  hint,
}: {
  values: number[];
  bands: ReferenceBand[];
  hint?: { min?: number; max?: number };
}): { domain: Domain; ticks: number[] } {
  const normal = normalBand(bands);
  const candidates = [
    ...values,
    hint?.min,
    hint?.max,
    normal?.min,
    normal?.max,
  ].filter((value): value is number => Number.isFinite(value));
  if (!candidates.length) return { domain: [0, 1], ticks: [0, 1] };
  let lo = Math.min(...candidates);
  let hi = Math.max(...candidates);
  if (lo === hi) {
    const room = Math.abs(lo) * 0.1 || 1;
    lo -= room;
    hi += room;
  }
  const step = niceStep((hi - lo) / 5);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  // Round each tick, so float steps (0.1, 2.5) do not print 7.300000000000001.
  for (let tick = lo; tick <= hi + step / 2; tick += step) {
    ticks.push(Number(tick.toPrecision(12)));
  }
  return { domain: [lo, hi], ticks };
}

/**
 * Readings further apart than this have readings missing between them: twice
 * the usual interval, as e-observation systems count an observation missed
 * at twice its interval, and at least an hour, so frequent device readings
 * do not count every pause.
 */
export function gapThreshold(times: number[]) {
  const intervals = times
    .slice(1)
    .map((time, index) => time - times[index])
    .filter((interval) => interval > 0)
    .sort((a, b) => a - b);
  const median = intervals[Math.floor(intervals.length / 2)] ?? 0;
  return Math.max(HOUR, median * 2);
}

/** Splits time-ordered readings into runs that a line may join. */
export function splitAtGaps<T extends { time: number }>(
  points: T[],
  threshold: number,
): T[][] {
  const runs: T[][] = [];
  for (const point of points) {
    const run = runs.at(-1);
    const previous = run?.at(-1);
    if (run && previous && point.time - previous.time <= threshold) {
      run.push(point);
    } else {
      runs.push([point]);
    }
  }
  return runs;
}

export interface BandSegment {
  from: number;
  to: number;
  bands: ReferenceBand[];
}

const bandsKey = (bands: ReferenceBand[]) =>
  bands.map((band) => `${band.min}:${band.max}:${band.severity}`).join("|");

/**
 * Reference ranges can change over time (they can depend on the patient's
 * age), so each run of readings with the same ranges gets its own stretch of
 * the time axis, from its first reading to the next run's first reading.
 */
export function bandSegments(points: PlotPoint[], [lo, hi]: Domain) {
  const segments: BandSegment[] = [];
  for (const point of points) {
    const { bands } = point.reference;
    const current = segments.at(-1);
    if (current && bandsKey(current.bands) === bandsKey(bands)) continue;
    if (current) current.to = point.time;
    segments.push({ from: current ? point.time : lo, to: hi, bands });
  }
  return segments.filter((segment) => segment.bands.length);
}

/** Readings to label: all of a few, else the latest, highest and lowest. */
export function labelledIndices(values: number[], max = 8) {
  if (values.length <= max) return new Set(values.keys());
  const indices = new Set([values.length - 1]);
  indices.add(values.indexOf(Math.max(...values)));
  indices.add(values.indexOf(Math.min(...values)));
  return indices;
}

/**
 * A value at the chart's precision, else with up to two decimals. Values too
 * small for two decimals keep two significant digits, so 0.004 is not "0".
 */
export function formatValue(value: number, precision?: number) {
  if (precision !== undefined) return value.toFixed(precision);
  const size = Math.abs(value);
  return String(
    Number(size > 0 && size < 0.1 ? value.toPrecision(2) : value.toFixed(2)),
  );
}

/**
 * A band's bounds for a label: "50–90", "≤ 2" or "≥ 95". With a precision, a
 * bound that belongs to the band next to it (see effectiveBounds) moves one
 * step inside, so NEWS2's pulse of 51 to 90 reads 51–90, not 50–90.
 */
export function formatRange(
  band: {
    min?: number;
    max?: number;
    minExclusive?: boolean;
    maxExclusive?: boolean;
  },
  precision?: number,
) {
  const format = (value: number) => formatValue(value, precision);
  const step = precision === undefined ? 0 : 10 ** -precision;
  const min =
    band.min === undefined
      ? undefined
      : format(band.minExclusive ? band.min + step : band.min);
  const max =
    band.max === undefined
      ? undefined
      : format(band.maxExclusive ? band.max - step : band.max);
  if (min !== undefined && max !== undefined) return `${min}–${max}`;
  if (max !== undefined) return `≤ ${max}`;
  return min !== undefined ? `≥ ${min}` : "";
}

/**
 * The normal band of some ranges as readings meet it, for a label: its name
 * ("Normal", or "NEWS2 0" for the NEWS2 defaults) and its bounds ("51–90").
 */
export function normalRangeText(bands: ReferenceBand[], precision?: number) {
  const normal = normalBand(bands);
  if (!normal) return undefined;
  return {
    label: normal.interpretation.display.trim(),
    range: formatRange(effectiveBounds(normal, bands), precision),
  };
}
