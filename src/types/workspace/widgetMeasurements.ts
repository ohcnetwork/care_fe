import type { Code } from "@/types/base/code/code";
import {
  normalizePlotConfig,
  type ObservationPlotConfig,
  type PlotGroup,
  type PlotQualifiedRange,
  type PlotRange,
  type PlotSeries,
} from "@/types/emr/observation/plotConfig";

import type { VitalRowSpec } from "./standardVitals";
import {
  type ChartConfig,
  chartConfigSchema,
  type VitalsRowConfig,
} from "./widgetConfigSchemas";

/** Leaves out keys whose value is undefined, as JSON would. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}

/** Widget configs need a display on every code; plots.json may leave it blank. */
const withDisplay = (code: Code, fallback?: string): Code => ({
  ...code,
  display: code.display || fallback || code.code,
});

const rangesToConfig = (ranges: PlotRange[]) =>
  ranges.map((range) =>
    compact({
      min: range.min,
      max: range.max,
      interpretation: compact({
        display: range.interpretation.display,
        highlight: range.interpretation.highlight,
        code:
          range.interpretation.code &&
          withDisplay(range.interpretation.code, range.interpretation.display),
      }),
    }),
  );

type QualifiedRangesConfig = NonNullable<VitalsRowConfig["qualified_ranges"]>;

const qualifiedRangesToConfig = (
  sets: PlotQualifiedRange[],
): QualifiedRangesConfig | undefined =>
  sets.length
    ? sets.map((set) =>
        compact({
          title: set.title,
          conditions: set.conditions.length
            ? (set.conditions as QualifiedRangesConfig[number]["conditions"])
            : undefined,
          ranges: rangesToConfig(set.ranges),
        }),
      )
    : undefined;

/** A widget's sets of ranges, ready to read. */
export const qualifiedRangesFromConfig = (
  sets: QualifiedRangesConfig = [],
): PlotQualifiedRange[] =>
  sets.map((set) => ({
    title: set.title,
    conditions: (set.conditions ?? []) as PlotQualifiedRange["conditions"],
    ranges: set.ranges as PlotRange[],
  }));

/** The charts a widget defines, ready to draw. */
export function chartsFromConfig(charts: ChartConfig[]): PlotGroup[] {
  return (
    normalizePlotConfig([{ id: "widget", name: "widget", groups: charts }])[0]
      ?.groups ?? []
  );
}

/** A copy of a chart for a widget to own and edit, such as a plots.json chart. */
export function chartToConfig(group: PlotGroup): ChartConfig {
  return compact({
    title: group.title,
    type: group.type,
    unit: group.unit && withDisplay(group.unit),
    precision: group.precision,
    yAxis: group.yAxis && compact(group.yAxis),
    bucketHours: group.bucketHours,
    series: group.series.map((series) =>
      compact({
        label: series.label,
        role: series.role,
        codes: series.codes.map((code) => withDisplay(code, series.label)),
        qualified_ranges: qualifiedRangesToConfig(series.qualifiedRanges),
      }),
    ),
  });
}

/** The rows a vitals widget defines, ready to read. */
export function vitalRowsFromConfig(rows: VitalsRowConfig[]): VitalRowSpec[] {
  return rows.map((row) => ({
    code: row.codes[0],
    codes: row.codes,
    label: row.label,
    unit: row.unit,
    precision: row.precision,
    qualifiedRanges: qualifiedRangesFromConfig(row.qualified_ranges),
  }));
}

/** A copy of a vitals row for a widget to own and edit. */
export function vitalRowToConfig(row: VitalRowSpec): VitalsRowConfig {
  return compact({
    label: row.label,
    codes: row.codes.map((code) => withDisplay(code, row.label)),
    unit: row.unit && withDisplay(row.unit),
    precision: row.precision,
    qualified_ranges: qualifiedRangesToConfig(row.qualifiedRanges ?? []),
  });
}

/** A series of a chart, such as a plots.json preset, as a vitals row. */
export function seriesToVitalRow(
  series: PlotSeries,
  group: PlotGroup,
): VitalsRowConfig {
  return vitalRowToConfig({
    code: series.codes[0],
    codes: series.codes,
    label: series.label,
    unit: group.unit,
    precision: group.precision,
    qualifiedRanges: series.qualifiedRanges,
  });
}

/**
 * The plots.json charts that an older widget config names by plot and group
 * (by id, or by title for configs saved before groups had ids).
 */
export function presetCharts(
  plots: ObservationPlotConfig | undefined,
  plotId?: string,
  groups?: string[],
): PlotGroup[] {
  const plot = plotId
    ? plots?.find((candidate) => candidate.id === plotId)
    : plots?.[0];
  const all = plot?.groups ?? [];
  if (!groups) return all;
  // A token names a chart by id; only a token that matches no id is a title,
  // so an id cannot also pick a chart whose title happens to equal it.
  const ids = new Set(all.map((group) => group.id));
  const wantedIds = new Set(groups.filter((token) => ids.has(token)));
  const wantedTitles = new Set(groups.filter((token) => !ids.has(token)));
  return all.filter(
    (group) => wantedIds.has(group.id) || wantedTitles.has(group.title),
  );
}

const isPlot = (item: unknown) =>
  typeof item === "object" &&
  item !== null &&
  Array.isArray((item as { groups?: unknown }).groups);

/**
 * Charts from an imported file: a widget's export (`{ charts }`), a list of
 * charts, or a plots.json (a list of plots), whose charts are all copied.
 * Charts that a widget could not save (not valid, no codes, too many) are
 * skipped and counted.
 */
export function chartsFromImport(input: unknown): {
  charts: ChartConfig[];
  skipped: number;
} {
  const items = Array.isArray(input)
    ? input.some(isPlot)
      ? input.flatMap((plot) => (isPlot(plot) ? plot.groups : []))
      : input
    : typeof input === "object" &&
        input !== null &&
        Array.isArray((input as { charts?: unknown }).charts)
      ? (input as { charts: unknown[] }).charts
      : undefined;
  if (!items) {
    throw new Error("Expected a list of charts, a widget export or plots.json");
  }
  const charts = chartsFromConfig(items as ChartConfig[])
    .filter((group) => group.series.length)
    .map(chartToConfig)
    .filter((chart) => chartConfigSchema.safeParse(chart).success);
  return { charts, skipped: items.length - charts.length };
}
