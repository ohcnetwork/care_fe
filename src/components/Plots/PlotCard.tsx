import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";

import { ObservationDetailSheet } from "@/components/Common/Charts/ObservationDetailSheet";

import { cn } from "@/lib/utils";
import type { Code } from "@/types/base/code/code";
import {
  type PlotGroup,
  plotGroupCodes,
} from "@/types/emr/observation/plotConfig";
import dayjs from "@/Utils/dayjs";
import { formatName, relativeTime } from "@/Utils/utils";

import { type Domain, formatValue, normalRangeText } from "./plotAxis";
import { type BalanceBucket, buildBalance } from "./plotBalance";
import {
  balanceShades,
  INTAKE_SWATCH,
  latestReference,
  OUTPUT_SWATCH,
  PlotChart,
  type PlotMarker,
  type PlotScales,
  type PlotSelection,
  SERIES_SWATCH,
} from "./PlotChart";
import { drawnSeries, type PlotPoint, type PlotSeriesData } from "./plotData";
import { PlotFlagChip } from "./PlotFlagChip";
import { usePlotHover, usePlotHoverStore } from "./plotHover";
import { PlotReadingDetails } from "./PlotReadingDetails";
import { type ReadingFlag, unitsMatch } from "./referenceRange";

const SEVERITY_RANK = { normal: 0, abnormal: 1, critical: 2 } as const;

/** The most severe flag out of the normal range, if any. */
const worstFlag = (flags: (ReadingFlag | undefined)[]) =>
  flags.reduce<ReadingFlag | undefined>(
    (worst, next) =>
      next &&
      next.severity !== "normal" &&
      SEVERITY_RANK[next.severity] > SEVERITY_RANK[worst?.severity ?? "normal"]
        ? next
        : worst,
    undefined,
  );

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

const signed = (value: number, precision?: number) =>
  `${value > 0 ? "+" : value < 0 ? "−" : "±"}${formatValue(Math.abs(value), precision)}`;

interface PlotCardProps {
  group: PlotGroup;
  /** The readings drawn, all in {@link unit}. */
  data: PlotSeriesData[];
  /** The unit the chart draws in. */
  unit?: Code;
  /** Readings in other units, which the chart leaves out. */
  left?: PlotPoint[];
  timeDomain: Domain;
  timeTicks: number[];
  patientId: string;
  encounterId?: string;
  /** Keeps the readings' history to the encounter too. */
  encounterOnly?: boolean;
  height?: number;
  markers?: PlotMarker[];
  /** When the readings were loaded: a period that ends after it is under way. */
  now?: number;
}

/** "3 Dec" for a day, "3 Dec, 08:00–16:00" for a shift. */
function bucketLabel(bucket: BalanceBucket, bucketHours = 24) {
  return bucketHours === 24
    ? dayjs(bucket.start).format("D MMM")
    : `${dayjs(bucket.start).format("D MMM, HH:mm")}–${dayjs(bucket.end).format("HH:mm")}`;
}

/**
 * One chart with a header that shows the latest reading, or the reading under
 * the shared cursor while any chart of the plot is hovered.
 */
export function PlotCard({
  group,
  data,
  unit: chartUnit = group.unit,
  left = [],
  timeDomain,
  timeTicks,
  patientId,
  encounterId,
  encounterOnly,
  height = 220,
  markers,
  now,
}: PlotCardProps) {
  const { t } = useTranslation();
  const hover = usePlotHover();
  const hoverStore = usePlotHoverStore();
  const [selection, setSelection] = useState<PlotSelection>();
  const scalesRef = useRef<PlotScales | null>(null);

  // A balance chart moves between periods; other charts between readings.
  const buckets =
    group.type === "balance"
      ? buildBalance(data, group.bucketHours, group.unit)
      : undefined;
  // A range chart's header shows the ends its bars join: high, then low.
  const drawn = drawnSeries(group.type, data);
  const times = buckets
    ? buckets.map((bucket) => bucket.time)
    : [
        ...new Set(drawn.flatMap((series) => series.points.map((p) => p.time))),
      ].sort((a, b) => a - b);
  const hovered = hover !== undefined && times.includes(hover.time);
  const focusTime = hovered ? hover.time : times.at(-1);
  const focusBucket = buckets?.find((bucket) => bucket.time === focusTime);
  const readings = readingsAt(drawn, focusTime);
  const shown = readings.filter((reading) => reading.point);
  const firstPoint = shown[0]?.point;

  // Every reading drawn, or added up by a balance, is in the chart's unit.
  const unit =
    chartUnit?.display ||
    chartUnit?.code ||
    firstPoint?.unit?.display ||
    firstPoint?.unit?.code ||
    "";

  const value = buckets
    ? focusBucket
      ? signed(focusBucket.net, group.precision)
      : "–"
    : group.type === "range"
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

  // The flag of the reading the headline shows. A range headline shows both
  // ends, so it takes the worse of their flags.
  const flag = worstFlag(
    group.type === "range"
      ? shown.map((reading) => reading.point?.flag)
      : [firstPoint?.flag],
  );

  const deltas = (group.type === "range" ? readings : readings.slice(0, 1)).map(
    (reading) =>
      // Readings in different units cannot be subtracted.
      reading.point &&
      reading.previous &&
      unitsMatch(reading.point.unit, reading.previous.unit)
        ? signed(reading.point.value - reading.previous.value, group.precision)
        : undefined,
  );
  const delta = deltas.some(Boolean)
    ? deltas.map((part) => part ?? "–").join("/")
    : undefined;

  // The ranges and unit note come from the series that has ranges.
  const hasNote = (point: PlotPoint) =>
    !!point.reference.bands.length ||
    !!point.reference.unitMismatch ||
    !!point.reference.notForPatient;
  const rangeSeries = data.find((series) => series.points.some(hasNote));
  // The focused reading's ranges, as they can differ from reading to reading.
  const rangePoint =
    rangeSeries?.points.find((point) => point.time === focusTime) ??
    rangeSeries?.points.at(-1);
  const reference =
    rangePoint && hasNote(rangePoint)
      ? rangePoint.reference
      : latestReference(rangeSeries);
  const normal = normalRangeText(reference?.bands ?? [], group.precision);
  const lastRangePoint = rangePoint;
  const leftUnits = [
    ...new Set(left.map((point) => point.unit?.display || point.unit?.code)),
  ].join(", ");
  const referenceText = buckets
    ? focusBucket
      ? t(
          focusBucket.cumulativeIncomplete
            ? "plot_balance_running_since_incomplete"
            : "plot_balance_running_since",
          {
            start: dayjs(buckets[0].start).format("D MMM HH:mm"),
            value: signed(focusBucket.cumulative, group.precision),
            unit,
          },
        )
      : unit
    : lastRangePoint?.reference.unitMismatch
      ? t("plot_range_hidden_unit", {
          unit: lastRangePoint.unit?.display || lastRangePoint.unit?.code,
        })
      : lastRangePoint?.reference.notForPatient
        ? t("plot_range_not_for_patient")
        : normal
          ? data.length > 1
            ? t("plot_series_range_labelled", {
                series: rangeSeries?.series.label,
                label: normal.label || t("plot_legend_normal"),
                range: normal.range,
                unit,
              })
            : t("plot_range_labelled_unit", {
                label: normal.label || t("plot_legend_normal"),
                range: normal.range,
                unit,
              })
          : unit;

  const enteredBy = firstPoint?.observation.data_entered_by;
  const timeText = focusBucket
    ? [
        // A side without entries was not recorded, which is not nothing.
        t("plot_balance_in_out", {
          intake: focusBucket.intake.length
            ? formatValue(focusBucket.totalIn, group.precision)
            : t("plot_balance_not_recorded"),
          output: focusBucket.output.length
            ? formatValue(focusBucket.totalOut, group.precision)
            : t("plot_balance_not_recorded"),
        }),
        bucketLabel(focusBucket, group.bucketHours),
        now !== undefined && focusBucket.end > now
          ? t("plot_balance_so_far")
          : undefined,
      ]
        .filter(Boolean)
        .join(" · ")
    : focusTime === undefined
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
  const summary = buckets
    ? t("plot_balance_summary", {
        title: group.title,
        count: buckets.length,
        value: `${value} ${unit}`.trim(),
      })
    : t("plot_chart_summary", {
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

  // Opens the details of the reading under the cursor (else the latest one)
  // from the keyboard.
  const selectHovered = () => {
    const scales = scalesRef.current;
    if (focusTime === undefined || !scales) return;
    if (!shown.length && !focusBucket) return;
    const values = focusBucket
      ? [focusBucket.totalIn, focusBucket.cumulative, 0]
      : shown.map((reading) => reading.point!.value);
    setSelection({
      time: focusTime,
      left: scales.x(focusTime),
      top: scales.y(Math.max(...values)),
    });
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
              encounterOnly={encounterOnly}
              trigger={
                <Button
                  variant="tertiary"
                  className="h-auto p-0 text-sm font-semibold text-foreground"
                >
                  {group.title}
                </Button>
              }
            />
          </h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {referenceText}
          </p>
          {left.length > 0 && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(
                buckets
                  ? "plot_balance_other_unit"
                  : "plot_readings_other_unit",
                { count: left.length, unit: leftUnits },
              )}
            </p>
          )}
        </div>
        <div className="shrink-0 text-right" role="status">
          <div className="flex items-baseline justify-end gap-1">
            <span className="text-xl leading-tight font-semibold tabular-nums">
              {value}
            </span>
            {unit && (
              <span className="text-xs text-muted-foreground">{unit}</span>
            )}
          </div>
          {/* A fixed height, so the flag appearing does not move the chart. */}
          <div className="mt-0.5 flex h-5 items-center justify-end gap-x-1.5 text-xs whitespace-nowrap text-muted-foreground">
            <PlotFlagChip flag={flag} />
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

      {buckets && (
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {group.series
            .filter(
              (series) => series.role === "intake" || series.role === "output",
            )
            .map((series) => {
              const shade = balanceShades(group).get(series.id) ?? 0;
              const part = focusBucket?.[
                series.role as "intake" | "output"
              ].find((candidate) => candidate.series.id === series.id);
              return (
                <li key={series.id} className="flex items-center gap-1">
                  <span
                    className={cn(
                      "size-2 rounded-sm",
                      series.role === "intake"
                        ? INTAKE_SWATCH[shade]
                        : OUTPUT_SWATCH[shade],
                    )}
                    aria-hidden="true"
                  />
                  {series.label}
                  {part && (
                    <span className="font-medium text-foreground tabular-nums">
                      {formatValue(part.value, group.precision)}
                    </span>
                  )}
                </li>
              );
            })}
        </ul>
      )}

      {!buckets && data.length > 1 && group.type !== "range" && (
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {readings.map((reading, index) => (
            <li
              key={data[index].series.id}
              className="flex h-[18px] items-center gap-1"
            >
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
              {/* Each series' own flag; the header flags the reading it shows. */}
              {reading.point !== firstPoint && (
                <PlotFlagChip flag={reading.point?.flag} />
              )}
            </li>
          ))}
        </ul>
      )}

      <div
        role="group"
        tabIndex={0}
        aria-label={summary}
        className="relative mt-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onKeyDown={(event) => {
          // Keys pressed in the details popover, which React bubbles up to
          // here, belong to the popover.
          if (event.target !== event.currentTarget) return;
          const keys: Record<string, () => void> = {
            ArrowLeft: () => step(-1),
            ArrowRight: () => step(1),
            Home: () => step(-times.length),
            End: () => step(times.length),
            Escape: () => hoverStore.set(undefined),
            Enter: selectHovered,
            " ": selectHovered,
          };
          if (keys[event.key]) {
            event.preventDefault();
            keys[event.key]();
          }
        }}
        onBlur={(event) => {
          // Focus moving into the details popover keeps the cursor.
          if (!event.currentTarget.contains(event.relatedTarget)) {
            hoverStore.set(undefined);
          }
        }}
      >
        <PlotChart
          group={group}
          data={data}
          timeDomain={timeDomain}
          timeTicks={timeTicks}
          height={height}
          onSelect={setSelection}
          scalesRef={scalesRef}
          markers={markers}
          now={now}
        />
        <Popover
          open={!!selection}
          onOpenChange={(open) => {
            if (!open) setSelection(undefined);
          }}
        >
          {selection && (
            <PopoverAnchor
              className="pointer-events-none absolute size-px"
              style={{ left: selection.left, top: selection.top }}
            />
          )}
          <PopoverContent side="top" sideOffset={10} className="w-72 p-3">
            {selection && (
              <PlotReadingDetails
                group={group}
                data={data}
                time={selection.time}
                bucket={buckets?.find(
                  (bucket) => bucket.time === selection.time,
                )}
                bucketLabel={(bucket) => bucketLabel(bucket, group.bucketHours)}
              />
            )}
          </PopoverContent>
        </Popover>
      </div>
    </Card>
  );
}
