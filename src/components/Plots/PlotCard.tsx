import { ArrowDown, ArrowUp, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { ObservationDetailSheet } from "@/components/Common/Charts/ObservationDetailSheet";

import { cn } from "@/lib/utils";
import {
  type PlotGroup,
  plotGroupCodes,
} from "@/types/emr/observation/plotConfig";
import dayjs from "@/Utils/dayjs";
import { formatName, relativeTime } from "@/Utils/utils";

import { type Domain, formatValue } from "./plotAxis";
import { latestReference, PlotChart, SERIES_SWATCH } from "./PlotChart";
import type { PlotPoint, PlotSeriesData } from "./plotData";
import { usePlotHover, usePlotHoverStore } from "./plotHover";
import {
  normalBand,
  type ReadingFlag,
  type ReferenceBand,
} from "./referenceRange";

const FLAG_CHIP = {
  abnormal:
    "bg-warning-100 text-warning-900 dark:bg-warning-900/40 dark:text-warning-200",
  critical:
    "bg-danger-100 text-danger-900 dark:bg-danger-900/40 dark:text-danger-200",
} as const;

const SEVERITY_RANK = { normal: 0, abnormal: 1, critical: 2 } as const;

function flagKey(flag: ReadingFlag) {
  if (flag.severity === "critical") {
    if (flag.direction === "high") return "plot_flag_critical_high";
    if (flag.direction === "low") return "plot_flag_critical_low";
    return "plot_flag_critical";
  }
  if (flag.direction === "high") return "plot_flag_high";
  if (flag.direction === "low") return "plot_flag_low";
  return "plot_flag_abnormal";
}

interface Reading {
  label: string;
  point?: PlotPoint;
  previous?: PlotPoint;
}

/** The reading of each series at a time, with the reading before it. */
function readingsAt(data: PlotSeriesData[], time?: number): Reading[] {
  return data.map(({ series, points }) => {
    const index = points.findIndex((point) => point.time === time);
    return {
      label: series.label,
      point: points[index],
      previous: index > 0 ? points[index - 1] : undefined,
    };
  });
}

function rangeText(band: ReferenceBand, precision?: number) {
  const format = (value: number) => formatValue(value, precision);
  if (band.min !== undefined && band.max !== undefined) {
    return `${format(band.min)}–${format(band.max)}`;
  }
  return band.max !== undefined
    ? `≤ ${format(band.max)}`
    : `≥ ${format(band.min!)}`;
}

const signed = (value: number, precision?: number) =>
  `${value > 0 ? "+" : value < 0 ? "−" : "±"}${formatValue(Math.abs(value), precision)}`;

interface PlotCardProps {
  group: PlotGroup;
  data: PlotSeriesData[];
  timeDomain: Domain;
  timeTicks: number[];
  patientId: string;
  encounterId?: string;
  height?: number;
}

/**
 * One chart with a header that shows the latest reading, or the reading under
 * the shared cursor while any chart of the plot is hovered.
 */
export function PlotCard({
  group,
  data,
  timeDomain,
  timeTicks,
  patientId,
  encounterId,
  height = 220,
}: PlotCardProps) {
  const { t } = useTranslation();
  const hover = usePlotHover();
  const hoverStore = usePlotHoverStore();

  const times = [
    ...new Set(data.flatMap((series) => series.points.map((p) => p.time))),
  ].sort((a, b) => a - b);
  const hovered = hover !== undefined && times.includes(hover.time);
  const focusTime = hovered ? hover.time : times.at(-1);
  const readings = readingsAt(data, focusTime);
  const shown = readings.filter((reading) => reading.point);
  const firstPoint = shown[0]?.point;

  const unit =
    group.unit?.display ||
    firstPoint?.unit?.display ||
    firstPoint?.unit?.code ||
    "";

  const value =
    group.type === "range"
      ? readings
          .map((reading) =>
            reading.point
              ? formatValue(reading.point.value, group.precision)
              : "–",
          )
          .join("/")
      : firstPoint
        ? formatValue(firstPoint.value, group.precision)
        : "–";

  const flag = shown
    .map((reading) => reading.point?.flag)
    .reduce<ReadingFlag | undefined>(
      (worst, next) =>
        next &&
        next.severity !== "normal" &&
        SEVERITY_RANK[next.severity] >
          SEVERITY_RANK[worst?.severity ?? "normal"]
          ? next
          : worst,
      undefined,
    );
  const flagLabel = flag
    ? flag.interpretation?.display || t(flagKey(flag))
    : undefined;
  const FlagIcon =
    flag?.direction === "high"
      ? ArrowUp
      : flag?.direction === "low"
        ? ArrowDown
        : TriangleAlert;

  const deltas = (group.type === "range" ? readings : readings.slice(0, 1)).map(
    (reading) =>
      reading.point && reading.previous
        ? signed(reading.point.value - reading.previous.value, group.precision)
        : undefined,
  );
  const delta = deltas.some(Boolean)
    ? deltas.map((part) => part ?? "–").join("/")
    : undefined;

  // The ranges and unit note come from the series that has ranges.
  const rangeSeries = data.find((series) =>
    series.points.some(
      (point) => point.reference.bands.length || point.reference.unitMismatch,
    ),
  );
  const normal = normalBand(latestReference(rangeSeries)?.bands ?? []);
  const lastRangePoint = rangeSeries?.points.at(-1);
  const referenceText = lastRangePoint?.reference.unitMismatch
    ? t("plot_range_hidden_unit", {
        unit: lastRangePoint.unit?.display || lastRangePoint.unit?.code,
      })
    : normal
      ? data.length > 1
        ? t("plot_series_normal_range", {
            series: rangeSeries?.series.label,
            range: rangeText(normal, group.precision),
            unit,
          })
        : t("plot_normal_range", {
            range: rangeText(normal, group.precision),
            unit,
          })
      : unit;

  const enteredBy = firstPoint?.observation.data_entered_by;
  const timeText =
    focusTime === undefined
      ? undefined
      : hovered
        ? [
            dayjs(focusTime).format("D MMM, HH:mm"),
            enteredBy ? formatName(enteredBy) : undefined,
          ]
            .filter(Boolean)
            .join(" · ")
        : relativeTime(focusTime);

  const primary = data[0]?.points ?? [];
  const summary = t("plot_chart_summary", {
    title: group.title,
    count: primary.length,
    value: `${value} ${unit}`.trim(),
    outOfRange: primary.filter(
      (point) => point.flag && point.flag.severity !== "normal",
    ).length,
  });

  const step = (offset: number) => {
    if (!times.length) return;
    // Without a cursor yet, start from the latest reading.
    const index = hovered ? times.indexOf(hover.time) : times.length - 1;
    const next = Math.min(times.length - 1, Math.max(0, index + offset));
    hoverStore.set({ time: times[next], groupId: group.id });
  };

  return (
    <Card className="min-w-0 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">
            <ObservationDetailSheet
              codes={plotGroupCodes(group)}
              title={group.title}
              patientId={patientId}
              encounterId={encounterId}
              trigger={
                <Button
                  variant="link"
                  className="h-auto p-0 text-sm font-semibold text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
                >
                  {group.title}
                </Button>
              }
            />
          </h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {referenceText}
          </p>
        </div>
        <div className="shrink-0 text-right" aria-live="polite">
          <div className="flex items-baseline justify-end gap-1">
            <span className="text-xl leading-tight font-semibold tabular-nums">
              {value}
            </span>
            {unit && (
              <span className="text-xs text-muted-foreground">{unit}</span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
            {flag && flagLabel && flag.severity !== "normal" && (
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 rounded px-1.5 py-px font-medium",
                  FLAG_CHIP[flag.severity],
                )}
              >
                <FlagIcon className="size-3" aria-hidden="true" />
                {flagLabel}
              </span>
            )}
            {delta && (
              <span
                className="tabular-nums"
                title={t("plot_change_since_previous")}
              >
                {delta}
              </span>
            )}
            {timeText && <span>{timeText}</span>}
          </div>
        </div>
      </div>

      {data.length > 1 && group.type !== "range" && (
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {readings.map((reading, index) => (
            <li key={data[index].series.id} className="flex items-center gap-1">
              <span
                className={cn(
                  "size-2 rounded-full",
                  SERIES_SWATCH[index % SERIES_SWATCH.length],
                )}
                aria-hidden="true"
              />
              {reading.label}
              {reading.point && (
                <span className="font-medium text-foreground tabular-nums">
                  {formatValue(reading.point.value, group.precision)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <div
        role="group"
        tabIndex={0}
        aria-label={summary}
        className="mt-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onKeyDown={(event) => {
          const keys: Record<string, () => void> = {
            ArrowLeft: () => step(-1),
            ArrowRight: () => step(1),
            Home: () => step(-times.length),
            End: () => step(times.length),
            Escape: () => hoverStore.set(undefined),
          };
          if (keys[event.key]) {
            event.preventDefault();
            keys[event.key]();
          }
        }}
        onBlur={() => hoverStore.set(undefined)}
      >
        <PlotChart
          group={group}
          data={data}
          timeDomain={timeDomain}
          timeTicks={timeTicks}
          height={height}
        />
      </div>
    </Card>
  );
}
