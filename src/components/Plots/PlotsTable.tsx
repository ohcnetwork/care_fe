import { ArrowDown, ArrowUp, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import type { PlotGroup } from "@/types/emr/observation/plotConfig";
import dayjs from "@/Utils/dayjs";

import { formatRange, formatValue } from "./plotAxis";
import { latestReference } from "./PlotChart";
import type { PlotPoint, PlotSeriesData } from "./plotData";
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

function toRows(group: PlotGroup, data: PlotSeriesData[]): Row[] {
  const unit =
    group.unit?.display ||
    data.flatMap((series) => series.points)[0]?.unit?.display ||
    "";
  const rangeOf = (series?: PlotSeriesData) => {
    const normal = normalBand(latestReference(series)?.bands ?? []);
    return normal ? formatRange(normal, group.precision) : undefined;
  };
  const format = (point: PlotPoint) =>
    formatValue(point.value, group.precision);
  // A reading in another unit keeps it, as values are not converted.
  const otherUnit = (point?: PlotPoint) =>
    point?.unit && !unitsMatch(point.unit, group.unit)
      ? point.unit.display || point.unit.code
      : undefined;

  if (group.type === "range") {
    // One row for both ends: "120/80".
    const high =
      data.find((series) => series.series.role === "high") ?? data[0];
    const low = data.find((series) => series !== high);
    const highs = byMinute(high?.points ?? []);
    const lows = byMinute(low?.points ?? []);
    const cells = new Map<number, Cell>();
    for (const minute of new Set([...highs.keys(), ...lows.keys()])) {
      const ends = [highs.get(minute), lows.get(minute)];
      const flag = worst(ends.map((point) => point?.flag));
      cells.set(minute, {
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
    for (const [minute, point] of byMinute(series.points)) {
      cells.set(minute, {
        text: format(point),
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
