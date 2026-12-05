import { ArrowDown, ArrowUp, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import type { PlotGroup } from "@/types/emr/observation/plotConfig";
import dayjs from "@/Utils/dayjs";

import { formatRange, formatValue } from "./plotAxis";
import { latestReference } from "./PlotChart";
import {
  balanceReadings,
  drawableReadings,
  type PlotPoint,
  type PlotSeriesData,
  rangePairs,
} from "./plotData";
import {
  flagLabelKey,
  normalBand,
  type ReadingFlag,
  unitsMatch,
} from "./referenceRange";

/** Older times are left out past this many columns. */
const MAX_COLUMNS = 200;
const MINUTE = 60 * 1000;

const CELL_FLAG = {
  abnormal:
    "bg-warning-50 font-semibold text-warning-900 dark:bg-warning-900/30 dark:text-warning-200",
  critical:
    "bg-danger-50 font-semibold text-danger-900 dark:bg-danger-900/30 dark:text-danger-200",
} as const;

interface Cell {
  text: string;
  flag?: ReadingFlag;
  interpretation?: string;
  /** Set when the reading is in another unit than the row. */
  unit?: string;
}

interface Row {
  key: string;
  label: string;
  unit: string;
  range?: string;
  cells: Map<number, Cell>;
}

const worst = (flags: (ReadingFlag | undefined)[]) =>
  flags.find((flag) => flag?.severity === "critical") ??
  flags.find((flag) => flag?.severity === "abnormal");

/** Readings in the same minute share a column, as when vitals are entered together. */
const minuteOf = (time: number) => Math.floor(time / MINUTE) * MINUTE;

function byMinute(points: PlotPoint[]) {
  const cells = new Map<number, PlotPoint>();
  // Points are oldest first, so a later reading in the same minute wins.
  for (const point of points) cells.set(minuteOf(point.time), point);
  return cells;
}

/** What the entries of each minute add up to, in the unit of its latest entry. */
function sumByMinute(points: PlotPoint[]) {
  const latest = byMinute(points);
  const sums = new Map<number, number>();
  for (const point of points) {
    const minute = minuteOf(point.time);
    if (unitsMatch(point.unit, latest.get(minute)?.unit)) {
      sums.set(minute, (sums.get(minute) ?? 0) + point.value);
    }
  }
  return sums;
}

function toRows(group: PlotGroup, data: PlotSeriesData[]): Row[] {
  // The unit the chart draws or adds up in, so the table and the chart agree
  // on which readings are in another unit.
  const rowUnit = (
    group.type === "balance" ? balanceReadings : drawableReadings
  )(group, data).unit;
  const unit = rowUnit?.display || rowUnit?.code || "";
  const rangeOf = (series?: PlotSeriesData) => {
    const normal = normalBand(latestReference(series)?.bands ?? []);
    return normal ? formatRange(normal, group.precision) : undefined;
  };
  const format = (point: PlotPoint) =>
    formatValue(point.value, group.precision);
  // A reading in another unit keeps it, as values are not converted.
  const otherUnit = (point?: PlotPoint) =>
    point?.unit && !unitsMatch(point.unit, rowUnit)
      ? point.unit.display || point.unit.code
      : undefined;

  if (group.type === "range") {
    // One row for both ends: "120/80". The ends pair by reading time, as on
    // the chart, so ends of different readings in one minute never combine.
    const { high, pairs } = rangePairs(data);
    const cells = new Map<number, Cell>();
    // Pairs are oldest first, so a later reading in the same minute wins.
    for (const pair of pairs) {
      const ends = [pair.high, pair.low];
      const flag = worst(ends.map((point) => point?.flag));
      cells.set(minuteOf(pair.time), {
        text: ends.map((point) => (point ? format(point) : "–")).join("/"),
        flag,
        interpretation: flag?.interpretation?.display,
        unit: otherUnit(ends[0]) ?? otherUnit(ends[1]),
      });
    }
    return [
      { key: group.id, label: group.title, unit, range: rangeOf(high), cells },
    ];
  }

  return data.map((series) => {
    const cells = new Map<number, Cell>();
    // A balance counts every entry, so its cells show what each minute adds
    // up to, as its totals do.
    const sums =
      group.type === "balance" ? sumByMinute(series.points) : undefined;
    for (const [minute, point] of byMinute(series.points)) {
      const sum = sums?.get(minute);
      cells.set(minute, {
        text:
          sum === undefined ? format(point) : formatValue(sum, group.precision),
        flag: point.flag,
        interpretation: point.flag?.interpretation?.display,
        unit: otherUnit(point),
      });
    }
    return {
      key: `${group.id}-${series.series.id}`,
      label:
        data.length > 1
          ? `${group.title} · ${series.series.label}`
          : group.title,
      unit,
      range: rangeOf(series),
      cells,
    };
  });
}

interface PlotsTableProps {
  charts: { group: PlotGroup; data: PlotSeriesData[] }[];
}

/**
 * A flowsheet of the plot: one row per measurement, one column per time,
 * newest first, with readings out of range highlighted.
 */
export function PlotsTable({ charts }: PlotsTableProps) {
  const { t } = useTranslation();
  const rows = charts.flatMap(({ group, data }) => toRows(group, data));
  const allColumns = [
    ...new Set(rows.flatMap((row) => [...row.cells.keys()])),
  ].sort((a, b) => b - a);
  const columns = allColumns.slice(0, MAX_COLUMNS);

  return (
    <div className="space-y-2">
      {allColumns.length > columns.length && (
        <p className="text-xs text-muted-foreground" role="status">
          {t("plot_table_truncated", { count: columns.length })}
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 min-w-44 border-b border-border bg-card px-3 py-2 text-left text-xs font-medium text-muted-foreground"
              >
                {t("plot_table_measurement")}
              </th>
              {columns.map((time, index) => {
                const date = dayjs(time);
                const newDay =
                  index === 0 || !date.isSame(columns[index - 1], "day");
                return (
                  <th
                    key={time}
                    scope="col"
                    className={cn(
                      "border-b border-border px-3 py-2 text-right text-xs font-medium whitespace-nowrap text-muted-foreground tabular-nums",
                      newDay && index > 0 && "border-l border-l-border",
                    )}
                  >
                    <span className="block text-[11px] text-placeholder-foreground">
                      {newDay ? date.format("D MMM") : " "}
                    </span>
                    {date.format("HH:mm")}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b border-soft-border bg-card px-3 py-2 text-left font-normal"
                >
                  <span className="block font-medium text-foreground">
                    {row.label}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {[
                      row.unit,
                      row.range && t("plot_normal_short", { range: row.range }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </th>
                {columns.map((time, index) => {
                  const cell = row.cells.get(time);
                  const newDay =
                    index > 0 && !dayjs(time).isSame(columns[index - 1], "day");
                  const flagged = cell?.flag && cell.flag.severity !== "normal";
                  const Icon =
                    cell?.flag?.direction === "high"
                      ? ArrowUp
                      : cell?.flag?.direction === "low"
                        ? ArrowDown
                        : TriangleAlert;
                  return (
                    <td
                      key={time}
                      title={cell?.interpretation}
                      className={cn(
                        "border-b border-soft-border px-3 py-2 text-right whitespace-nowrap tabular-nums",
                        newDay && "border-l border-l-border",
                        flagged
                          ? CELL_FLAG[
                              cell.flag!.severity as "abnormal" | "critical"
                            ]
                          : cell
                            ? "text-foreground"
                            : "text-placeholder-foreground",
                      )}
                    >
                      {cell ? (
                        <span className="inline-flex items-center gap-1">
                          {cell.text}
                          {cell.unit && (
                            <span className="text-xs font-normal text-placeholder-foreground">
                              {cell.unit}
                            </span>
                          )}
                          {flagged && (
                            <>
                              <Icon className="size-3.5" aria-hidden="true" />
                              <span className="sr-only">
                                {cell.interpretation ??
                                  t(flagLabelKey(cell.flag!))}
                              </span>
                            </>
                          )}
                        </span>
                      ) : (
                        "–"
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
