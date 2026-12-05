import type { Code } from "@/types/base/code/code";
import type { PlotSeries } from "@/types/emr/observation/plotConfig";

import type { PlotSeriesData } from "./plotData";
import { unitsMatch } from "./referenceRange";

export interface BalancePart {
  series: PlotSeries;
  value: number;
}

/** One period of a fluid balance: what went in, what came out, and the totals. */
export interface BalanceBucket {
  start: number;
  end: number;
  /** The middle of the period, where its bars are drawn. */
  time: number;
  intake: BalancePart[];
  output: BalancePart[];
  totalIn: number;
  totalOut: number;
  /** Intake less output in this period. */
  net: number;
  /** Intake less output from the first period up to the end of this one. */
  cumulative: number;
  /** A side the balance records (intake or output) has no entries in it. */
  incomplete: boolean;
  /** The running balance counts a period that is incomplete. */
  cumulativeIncomplete: boolean;
}

/** The start of the period that holds `time`, counted from local midnight. */
export function bucketStart(time: number, bucketHours: number) {
  const date = new Date(time);
  date.setHours(
    Math.floor(date.getHours() / bucketHours) * bucketHours,
    0,
    0,
    0,
  );
  return date.getTime();
}

/**
 * Adds up the intake and output series of a balance chart per period, oldest
 * first, with the running balance. Series without an intake or output role
 * are left out, so totals recorded beside their parts are not counted twice.
 * Volumes add up only in one unit: readings in another unit than `unit` are
 * left out too (readings without a unit are taken to be in it).
 */
export function buildBalance(
  data: PlotSeriesData[],
  bucketHours = 24,
  unit?: Code,
): BalanceBucket[] {
  const buckets = new Map<
    number,
    { intake: Map<string, BalancePart>; output: Map<string, BalancePart> }
  >();
  for (const { series, points } of data) {
    if (series.role !== "intake" && series.role !== "output") continue;
    for (const point of points) {
      if (!unitsMatch(point.unit, unit)) continue;
      const start = bucketStart(point.time, bucketHours);
      const bucket = buckets.get(start) ?? {
        intake: new Map(),
        output: new Map(),
      };
      buckets.set(start, bucket);
      const parts = bucket[series.role];
      const part = parts.get(series.id) ?? { series, value: 0 };
      part.value += point.value;
      parts.set(series.id, part);
    }
  }

  // A side is recorded when the chart has a series for it.
  const roles = new Set(data.map(({ series }) => series.role));
  let cumulative = 0;
  let cumulativeIncomplete = false;
  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, bucket]) => {
      const end = new Date(start);
      end.setHours(end.getHours() + bucketHours);
      const intake = [...bucket.intake.values()];
      const output = [...bucket.output.values()];
      const totalIn = intake.reduce((sum, part) => sum + part.value, 0);
      const totalOut = output.reduce((sum, part) => sum + part.value, 0);
      cumulative += totalIn - totalOut;
      const incomplete =
        (roles.has("intake") && !intake.length) ||
        (roles.has("output") && !output.length);
      cumulativeIncomplete ||= incomplete;
      return {
        start,
        end: end.getTime(),
        time: start + (end.getTime() - start) / 2,
        intake,
        output,
        totalIn,
        totalOut,
        net: totalIn - totalOut,
        cumulative,
        incomplete,
        cumulativeIncomplete,
      };
    });
}
