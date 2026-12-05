import type { Code } from "@/types/base/code/code";
import type { Interpretation } from "@/types/base/qualifiedRange/qualifiedRange";
import type { EncounterClass } from "@/types/emr/encounter/encounter";
import type {
  ObservationListRead,
  ObservationReferenceRange,
  QuestionnaireSubmitResultValue,
} from "@/types/emr/observation/observation";
import type {
  PlotChartType,
  PlotGroup,
  PlotSeries,
  PlotWindow,
} from "@/types/emr/observation/plotConfig";

import {
  classifyValue,
  interpretationSeverity,
  type RangeSubject,
  type ReadingFlag,
  type ReadingReference,
  resolveReadingReference,
  unitsMatch,
} from "./referenceRange";

const WINDOW_HOURS: Partial<Record<PlotWindow, number>> = {
  "24h": 24,
  "72h": 72,
  "7d": 24 * 7,
};

/**
 * Inpatient and observation stays chart the whole encounter. Other visits
 * have no fixed window: it is picked from the readings ({@link autoPlotWindow}).
 */
export function defaultPlotWindow(
  encounterClass?: EncounterClass,
): PlotWindow | undefined {
  return encounterClass === "imp" || encounterClass === "obsenc"
    ? "encounter"
    : undefined;
}

/** Windows tried, smallest first, before falling back to all readings. */
const AUTO_WINDOWS = ["72h", "7d"] as const;

/**
 * The smallest window that holds the latest reading: 72 hours, else 7 days,
 * else all, so recent readings are not squeezed into years of history and
 * older ones are not hidden. With no readings, 72 hours. `observations` is the
 * first page of the list, which holds the most recently recorded readings.
 */
export function autoPlotWindow(
  observations: ObservationListRead[],
  now: number,
): PlotWindow {
  const times = observations
    .map((observation) => Date.parse(observation.effective_datetime))
    .filter(Number.isFinite);
  if (!times.length) return "72h";
  const latest = Math.max(...times);
  return (
    AUTO_WINDOWS.find((window) => latest >= plotWindowStart(window, now)!) ??
    "all"
  );
}

/** The earliest time that a window shows, or undefined when it has no start. */
export function plotWindowStart(window: PlotWindow, now: number) {
  const hours = WINDOW_HOURS[window];
  return hours === undefined ? undefined : now - hours * 60 * 60 * 1000;
}

/**
 * The list endpoint returns the most recently modified readings first and
 * cannot filter by time. Readings are recorded after they are taken, so once
 * a whole page is from before the window, later pages are too (unless older
 * readings were edited out of order, which is rare).
 */
export function shouldLoadMore(
  page: ObservationListRead[],
  windowStart?: number,
) {
  if (windowStart === undefined) return true;
  return page.some(
    (observation) =>
      !observation.effective_datetime ||
      Date.parse(observation.effective_datetime) >= windowStart,
  );
}

/** One reading on a chart. */
export interface PlotPoint {
  time: number;
  value: number;
  unit?: Code;
  reference: ReadingReference;
  flag?: ReadingFlag;
  observation: ObservationListRead;
}

export interface PlotSeriesData {
  series: PlotSeries;
  /** Oldest first. */
  points: PlotPoint[];
}

// The list filter matches code values alone, so check the system here.
const matches = (code: Code | null | undefined, wanted: Code) =>
  !!code &&
  code.code === wanted.code &&
  (!wanted.system || !code.system || code.system === wanted.system);

const toNumber = (value?: QuestionnaireSubmitResultValue) => {
  // The value is text, but a number in its place must not stop the charts.
  const text = String(value?.value ?? "").trim();
  if (!text) return undefined;
  const number = Number(text);
  return Number.isFinite(number) ? number : undefined;
};

interface Reading {
  value?: QuestionnaireSubmitResultValue;
  reference_range?: ObservationReferenceRange[];
  interpretation?: Interpretation;
}

/** The reading for a series: the observation itself, or one of its components. */
function readingFor(
  observation: ObservationListRead,
  series: PlotSeries,
): Reading | undefined {
  if (series.codes.some((code) => matches(observation.main_code, code))) {
    return observation;
  }
  return observation.component?.find((component) =>
    series.codes.some((code) => matches(component.code, code)),
  );
}

const SECOND = 1000;

/**
 * The time a reading is charted at: its second. Readings are matched by time
 * (the two ends of a blood pressure, the cursor across charts), but the server
 * stamps each observation of one form as it stores it, a moment apart, so
 * their exact times differ. A reading taken again seconds later stays its own.
 */
const readingTime = (observation: ObservationListRead) =>
  Math.floor(Date.parse(observation.effective_datetime) / SECOND) * SECOND;

function toPoint(
  observation: ObservationListRead,
  reading: Reading,
  group: PlotGroup,
  series: PlotSeries,
  subject: RangeSubject,
): PlotPoint | undefined {
  const value = toNumber(reading.value);
  if (value === undefined) return undefined;
  const unit = reading.value?.unit;
  const time = readingTime(observation);
  const reference = resolveReadingReference({
    recordedRanges: reading.reference_range,
    qualifiedRanges: series.qualifiedRanges,
    readingUnit: unit,
    configuredUnit: group.unit,
    subject,
    time,
    readingEncounter: observation.encounter,
  });
  const recorded = reading.interpretation;
  const recordedFlag: ReadingFlag | undefined = recorded?.display
    ? { ...interpretationSeverity(recorded), interpretation: recorded }
    : undefined;
  // Ranges recorded with a reading come with the server's reading of them (a
  // value outside every range takes its definition's default), so that
  // interpretation stands, and takes its direction from its range when its
  // code has none. Configured ranges are read here; where they do not say
  // what the value means, a recorded interpretation does.
  const flag =
    reference.source === "observation" && recordedFlag
      ? {
          ...recordedFlag,
          direction:
            recordedFlag.direction ??
            reference.bands.find(
              (band) => band.interpretation.display === recorded?.display,
            )?.direction,
        }
      : (classifyValue(value, reference.bands) ?? recordedFlag);
  return {
    time,
    value,
    unit,
    reference,
    flag,
    observation,
  };
}

/**
 * Builds the numeric readings of each series of a chart, oldest first. The
 * subject decides which configured ranges apply to each reading.
 */
export function buildPlotSeries(
  group: PlotGroup,
  observations: ObservationListRead[],
  windowStart?: number,
  subject: RangeSubject = {},
): PlotSeriesData[] {
  return group.series.map((series) => {
    const points = observations.flatMap((observation) => {
      if (!observation.effective_datetime) return [];
      const time = Date.parse(observation.effective_datetime);
      if (Number.isNaN(time)) return [];
      if (windowStart !== undefined && time < windowStart) return [];
      const reading = readingFor(observation, series);
      const point =
        reading && toPoint(observation, reading, group, series, subject);
      return point ? [point] : [];
    });
    points.sort((a, b) => a.time - b.time);
    // A balance adds its entries up, and entries recorded for one time (the
    // rows of one intake and output form) are all part of the total.
    if (group.type === "balance") return { series, points };
    // One reading per time, so the chart, its header, its details and the
    // table all show the same one. The list is most recently modified first
    // and the sort keeps that order, so a reading entered twice keeps its
    // latest edit.
    return {
      series,
      points: points.filter(
        (point, index) => index === 0 || point.time !== points[index - 1].time,
      ),
    };
  });
}

/** The high and low ends of a range chart (systolic and diastolic). */
export function rangeEnds(data: PlotSeriesData[]) {
  const high = data.find((series) => series.series.role === "high") ?? data[0];
  const low =
    data.find((series) => series.series.role === "low") ??
    data.find((series) => series !== high);
  return { high, low };
}

/**
 * The series whose readings a chart draws and reads out. A range chart has
 * only its two ends, so a further series does not give it times without a bar.
 */
export function drawnSeries(type: PlotChartType, data: PlotSeriesData[]) {
  if (type !== "range") return data;
  const { high, low } = rangeEnds(data);
  return [high, low].filter((series) => !!series);
}

export interface RangePair {
  time: number;
  high?: PlotPoint;
  low?: PlotPoint;
}

/** The ends of a range chart paired by reading time, oldest first. */
export function rangePairs(data: PlotSeriesData[]) {
  const { high, low } = rangeEnds(data);
  const pairs = new Map<number, RangePair>();
  for (const [end, series] of [
    ["high", high],
    ["low", low],
  ] as const) {
    for (const point of series?.points ?? []) {
      pairs.set(point.time, {
        ...pairs.get(point.time),
        time: point.time,
        [end]: point,
      });
    }
  }
  return {
    high,
    low,
    pairs: [...pairs.values()].sort((a, b) => a.time - b.time),
  };
}

/**
 * The readings a balance adds up: those in its unit, as volumes add up only
 * in one unit (the unit of its latest entry when none is configured). `left`
 * has the entries of its intake and output series that are left out.
 */
export function balanceReadings(group: PlotGroup, data: PlotSeriesData[]) {
  const counted = data.filter(
    ({ series }) => series.role === "intake" || series.role === "output",
  );
  const unit = group.unit ?? drawableReadings(group, counted).unit;
  const fits = (point: PlotPoint) => unitsMatch(point.unit, unit);
  return {
    unit,
    data: data.map((series) => ({
      ...series,
      points: series.points.filter(fits),
    })),
    left: counted
      .flatMap((series) => series.points)
      .filter((point) => !fits(point)),
  };
}

/**
 * Leaves out the readings that a chart cannot draw on its value axis, as
 * values are not converted between units. A chart draws in its configured
 * unit, or in the latest reading's unit when no reading uses the configured
 * one (or none is configured). Readings without a unit fit any.
 */
export function drawableReadings(group: PlotGroup, data: PlotSeriesData[]) {
  const points = data.flatMap((series) => series.points);
  const latest = points.reduce<PlotPoint | undefined>(
    (last, point) => (!last || point.time > last.time ? point : last),
    undefined,
  );
  const unit =
    group.unit && points.some((point) => unitsMatch(point.unit, group.unit))
      ? group.unit
      : (latest?.unit ?? group.unit);
  const fits = (point: PlotPoint) => unitsMatch(point.unit, unit);
  return {
    unit,
    data: data.map((series) => ({
      ...series,
      points: series.points.filter(fits),
    })),
    left: points.filter((point) => !fits(point)),
  };
}
