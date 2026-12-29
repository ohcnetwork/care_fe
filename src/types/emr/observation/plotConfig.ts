import { z } from "zod";

import type { Code } from "@/types/base/code/code";
import type { Condition } from "@/types/base/condition/condition";
import type { Interpretation } from "@/types/base/qualifiedRange/qualifiedRange";

/** The time spans that the plots can show. */
export const PLOT_WINDOWS = ["24h", "72h", "7d", "encounter", "all"] as const;
export type PlotWindow = (typeof PLOT_WINDOWS)[number];

/** How the plots show readings: charts, or a table of readings by time. */
export const PLOT_VIEWS = ["chart", "table"] as const;
export type PlotView = (typeof PLOT_VIEWS)[number];

/**
 * How a chart group draws its readings: a line, a low-to-high bar (blood
 * pressure), bars from zero (volumes), or a fluid balance of intake and
 * output per period with the running balance.
 */
export const PLOT_CHART_TYPES = ["line", "range", "bar", "balance"] as const;
export type PlotChartType = (typeof PLOT_CHART_TYPES)[number];

export const PLOT_SERIES_ROLES = ["high", "low", "intake", "output"] as const;
export type PlotSeriesRole = (typeof PLOT_SERIES_ROLES)[number];

/**
 * A band of values and what a reading in it means. Both bounds are inclusive,
 * and the first band that holds a value wins, as in observation definitions.
 * Bands that share a bound (≤ 90, then 90–110) leave no gap between them.
 */
export interface PlotRange {
  min?: number;
  max?: number;
  interpretation: Interpretation;
}

/**
 * Ranges for the patients that meet every condition, as in the qualified
 * ranges of observation definitions: patient age, gender or tags (such as
 * pregnancy), encounter class or tags. The first set whose conditions all
 * hold applies; a set without conditions holds for every patient. A set
 * without ranges leaves the readings of its patients unflagged.
 */
export interface PlotQualifiedRange {
  /** What the set is for, as "NEWS2, ages 16 and over". */
  title?: string;
  conditions: Condition[];
  ranges: PlotRange[];
}

/** One measurement on a chart. */
export interface PlotSeries {
  /** The key of the first code. */
  id: string;
  label: string;
  /** Every code that records this measurement. Their readings form one series. */
  codes: Code[];
  /**
   * On a range chart, the end of the bar that this series draws. On a balance
   * chart, whether the series is fluid in or out; other series are left out.
   */
  role?: PlotSeriesRole;
  /** Default reference ranges, in the unit of the group. */
  qualifiedRanges: PlotQualifiedRange[];
}

/** One chart. */
export interface PlotGroup {
  id: string;
  title: string;
  type: PlotChartType;
  /**
   * The unit of the ranges and the axis. Configured ranges apply only to
   * readings in this unit, or to readings that have no unit.
   */
  unit?: Code;
  /** Decimal places shown for values. */
  precision?: number;
  /**
   * On a balance chart, the hours in each period, counted from local
   * midnight: 24 for days, 8 or 12 for shifts. Defaults to 24.
   */
  bucketHours?: number;
  /** Axis bounds to show at least. The axis grows to fit readings outside them. */
  yAxis?: { min?: number; max?: number };
  series: PlotSeries[];
}

/** One tab of charts. */
export interface PlotTab {
  id: string;
  name: string;
  groups: PlotGroup[];
}

export type ObservationPlotConfig = PlotTab[];

const bound = z
  .union([z.number(), z.string().trim().min(1)])
  .transform(Number)
  .pipe(z.number());

const codeSchema = z.object({
  system: z.string().trim().default(""),
  code: z.string().trim(),
  display: z.string().trim().default(""),
});

const rangeSchema = z
  .object({
    min: bound.optional(),
    max: bound.optional(),
    interpretation: z.object({
      display: z.string(),
      highlight: z.boolean().optional(),
      code: codeSchema.optional(),
    }),
  })
  .refine((range) => range.min !== undefined || range.max !== undefined, {
    message: "A range needs a min or a max",
  })
  .refine(
    (range) =>
      range.min === undefined ||
      range.max === undefined ||
      range.min <= range.max,
    { message: "A range's min cannot be above its max" },
  );

const ageUnit = z.enum(["years", "months", "days"]).default("years");

/** The conditions of observation definitions, as their evaluator reads them. */
const conditionSchema = z.union([
  z.object({
    metric: z.literal("patient_age"),
    operation: z.literal("in_range"),
    value: z.object({ min: bound, max: bound, value_type: ageUnit }),
  }),
  z.object({
    metric: z.literal("patient_age"),
    operation: z.literal("equality"),
    value: z.object({ value: bound, value_type: ageUnit }),
  }),
  z.object({
    metric: z.enum(["patient_gender", "encounter_class"]),
    operation: z.literal("equality"),
    value: z.string().trim().min(1),
  }),
  z.object({
    metric: z.enum(["patient_tag", "encounter_tag"]),
    operation: z.literal("has_tag"),
    // Tag ids, comma separated; any one of them holds.
    value: z.object({
      value: z.string().trim().min(1),
      value_type: z.enum(["patient", "encounter"]).optional(),
    }),
  }),
]);

const qualifiedRangeSchema = z.object({
  title: z.string().trim().optional(),
  conditions: z.array(conditionSchema).default([]),
  ranges: z.array(rangeSchema).default([]),
});

const seriesSchema = z.object({
  label: z.string().trim().optional(),
  codes: z.array(codeSchema).min(1),
  role: z.enum(PLOT_SERIES_ROLES).optional(),
  qualified_ranges: z.array(qualifiedRangeSchema).default([]),
});

const groupSchema = z.object({
  id: z.string().trim().min(1).optional(),
  title: z.string().trim().min(1),
  type: z.enum(PLOT_CHART_TYPES).default("line"),
  unit: codeSchema.optional(),
  precision: z.number().int().min(0).max(6).optional(),
  bucketHours: z
    .number()
    .int()
    .refine((hours) => hours > 0 && 24 % hours === 0, {
      message: "Periods must divide a day evenly",
    })
    .optional(),
  yAxis: z.object({ min: bound.optional(), max: bound.optional() }).optional(),
  series: z.array(seriesSchema),
});

/** The first format: a title and a list of codes, each drawn as a line. */
const legacyGroupSchema = z.object({
  title: z.string().trim().min(1),
  codes: z.array(codeSchema),
});

const tabSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  groups: z.array(z.unknown()),
});

const codeKey = (code: Code) => `${code.system}|${code.code}`;

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "group";

function toSeries(
  input: z.infer<typeof seriesSchema>,
  fallbackLabel: string,
): PlotSeries | undefined {
  // Placeholder entries in deployed configs have no code value.
  const codes = input.codes.filter((code) => code.code);
  if (!codes.length) return undefined;
  return {
    id: codeKey(codes[0]),
    label: input.label || codes[0].display || fallbackLabel,
    codes,
    role: input.role,
    qualifiedRanges: input.qualified_ranges.map((set) => ({
      title: set.title || undefined,
      // The schema holds the shapes the evaluator reads; the type names its
      // operations as an enum.
      conditions: set.conditions as Condition[],
      ranges: set.ranges.map((range) => ({
        min: range.min,
        max: range.max,
        interpretation: range.interpretation,
      })),
    })),
  };
}

function toGroup(input: unknown): PlotGroup | z.ZodError {
  const parsed = groupSchema.safeParse(input);
  if (parsed.success) {
    const { id, series, ...group } = parsed.data;
    return {
      ...group,
      id: id ?? slug(group.title),
      series: series.flatMap((item) => toSeries(item, group.title) ?? []),
    };
  }
  const legacy = legacyGroupSchema.safeParse(input);
  if (!legacy.success) return parsed.error;
  const { title, codes } = legacy.data;
  return {
    id: slug(title),
    title,
    type: "line",
    series: codes.flatMap(
      (code) => toSeries({ codes: [code], qualified_ranges: [] }, title) ?? [],
    ),
  };
}

/**
 * Reads a plots configuration in the current or the first format. Plots and
 * charts that are not valid are left out with a console warning, so one
 * mistake in a deployment's configuration does not hide the other charts.
 */
export function normalizePlotConfig(input: unknown): ObservationPlotConfig {
  if (!Array.isArray(input)) {
    throw new Error("The plots configuration must be a list of plots");
  }
  return input.flatMap((rawTab, tabIndex) => {
    const tab = tabSchema.safeParse(rawTab);
    if (!tab.success) {
      console.warn(`Plots config: plot ${tabIndex + 1} is invalid`, tab.error);
      return [];
    }
    const usedIds = new Set<string>();
    const groups = tab.data.groups.flatMap((rawGroup, groupIndex) => {
      const group = toGroup(rawGroup);
      if (group instanceof z.ZodError) {
        console.warn(
          `Plots config: chart ${groupIndex + 1} of "${tab.data.id}" is invalid`,
          group,
        );
        return [];
      }
      let id = group.id;
      for (let n = 2; usedIds.has(id); n++) id = `${group.id}-${n}`;
      usedIds.add(id);
      return [{ ...group, id }];
    });
    return [{ id: tab.data.id, name: tab.data.name, groups }];
  });
}

/** Every code that a chart reads. */
export function plotGroupCodes(group: PlotGroup) {
  return group.series.flatMap((series) => series.codes);
}
