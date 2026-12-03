import type { Code } from "@/types/base/code/code";
import type { Interpretation } from "@/types/base/qualifiedRange/qualifiedRange";
import type { EncounterClass } from "@/types/emr/encounter/encounter";
import type {
  ObservationListRead,
  ObservationReferenceRange,
  QuestionnaireSubmitResultValue,
} from "@/types/emr/observation/observation";
import type {
  PlotGroup,
  PlotSeries,
  PlotWindow,
} from "@/types/emr/observation/plotConfig";

import {
  classifyValue,
  interpretationSeverity,
  type ReadingFlag,
  type ReadingReference,
  resolveReadingReference,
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
  const text = value?.value?.trim();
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

function toPoint(
  observation: ObservationListRead,
  reading: Reading,
  group: PlotGroup,
  series: PlotSeries,
): PlotPoint | undefined {
  const value = toNumber(reading.value);
  if (value === undefined) return undefined;
  const unit = reading.value?.unit;
  const reference = resolveReadingReference({
    recordedRanges: reading.reference_range,
    configuredRanges: series.ranges,
    readingUnit: unit,
    configuredUnit: group.unit,
  });
  const recorded = reading.interpretation;
  const flag = reference.bands.length
    ? classifyValue(value, reference.bands)
    : recorded?.display
      ? { ...interpretationSeverity(recorded), interpretation: recorded }
      : undefined;
  return {
    time: Date.parse(observation.effective_datetime),
    value,
    unit,
    reference,
    flag,
    observation,
  };
}

/** Builds the numeric readings of each series of a chart, oldest first. */
export function buildPlotSeries(
  group: PlotGroup,
  observations: ObservationListRead[],
  windowStart?: number,
): PlotSeriesData[] {
  return group.series.map((series) => {
    const points = observations.flatMap((observation) => {
      if (!observation.effective_datetime) return [];
      const time = Date.parse(observation.effective_datetime);
      if (Number.isNaN(time)) return [];
      if (windowStart !== undefined && time < windowStart) return [];
      const reading = readingFor(observation, series);
      const point = reading && toPoint(observation, reading, group, series);
      return point ? [point] : [];
    });
    points.sort((a, b) => a.time - b.time);
    return { series, points };
  });
}
