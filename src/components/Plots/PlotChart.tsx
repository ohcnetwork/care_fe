import type { TFunction } from "i18next";
import {
  memo,
  type ReactElement,
  type RefObject,
  useEffect,
  useId,
  useMemo,
} from "react";
import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  usePlotArea,
  useXAxisScale,
  useYAxisScale,
  XAxis,
  YAxis,
} from "recharts";

import { cn } from "@/lib/utils";
import type { PlotGroup } from "@/types/emr/observation/plotConfig";
import dayjs from "@/Utils/dayjs";

import {
  type BandSegment,
  bandSegments,
  dayBoundaries,
  type Domain,
  formatValue,
  gapThreshold,
  labelledIndices,
  splitAtGaps,
  valueAxis,
} from "./plotAxis";
import { type BalanceBucket, buildBalance } from "./plotBalance";
import {
  drawnSeries,
  type PlotPoint,
  type PlotSeriesData,
  rangePairs,
} from "./plotData";
import { markPath } from "./PlotFlagGlyph";
import { usePlotHover, usePlotHoverStore } from "./plotHover";
import {
  limitLines,
  type RangeSeverity,
  type ReadingFlag,
} from "./referenceRange";

const HOUR = 60 * 60 * 1000;

/**
 * Series colours, in order, with a dash pattern from the second on. They
 * stay apart for every type of colour blindness (blue and violet do not)
 * and keep clear of the amber and red that flag readings. Each entry is a
 * complete class so Tailwind keeps it.
 */
export const SERIES_STROKE = [
  "stroke-blue-700 dark:stroke-blue-400",
  "stroke-cyan-600 dark:stroke-indigo-500",
  "stroke-fuchsia-900 dark:stroke-violet-200",
  "stroke-slate-900 dark:stroke-slate-400",
] as const;
const SERIES_FILL = [
  "fill-blue-700 dark:fill-blue-400",
  "fill-cyan-600 dark:fill-indigo-500",
  "fill-fuchsia-900 dark:fill-violet-200",
  "fill-slate-900 dark:fill-slate-400",
] as const;
export const SERIES_SWATCH = [
  "bg-blue-700 dark:bg-blue-400",
  "bg-cyan-600 dark:bg-indigo-500",
  "bg-fuchsia-900 dark:bg-violet-200",
  "bg-slate-900 dark:bg-slate-400",
] as const;
// Long dashes, so none looks like the dots across a gap.
export const SERIES_DASH = [undefined, "6 3", "10 3 2 3", "14 4"] as const;

/** Balance chart shades: intake in blue, output in amber, by series order. */
const INTAKE_FILL = [
  "fill-sky-700 dark:fill-sky-400",
  "fill-sky-500 dark:fill-sky-300",
  "fill-sky-300 dark:fill-sky-200",
] as const;
const OUTPUT_FILL = [
  "fill-amber-700 dark:fill-amber-400",
  "fill-amber-500 dark:fill-amber-300",
  "fill-amber-300 dark:fill-amber-200",
] as const;
export const INTAKE_SWATCH = [
  "bg-sky-700 dark:bg-sky-400",
  "bg-sky-500 dark:bg-sky-300",
  "bg-sky-300 dark:bg-sky-200",
] as const;
export const OUTPUT_SWATCH = [
  "bg-amber-700 dark:bg-amber-400",
  "bg-amber-500 dark:bg-amber-300",
  "bg-amber-300 dark:bg-amber-200",
] as const;

/**
 * Beyond the limits only: the normal zone stays blank, as on national
 * observation charts, and the critical zone is darker, not only redder. The
 * limit lines carry the meaning, so the fills stay faint: a chart washed in
 * red would hide the readings it is there to show.
 */
const ZONE_FILL: Record<Exclude<RangeSeverity, "normal">, string> = {
  abnormal: "fill-plot-zone-abnormal/10 dark:fill-plot-zone-abnormal/7",
  critical: "fill-plot-zone-critical/12 dark:fill-plot-zone-critical/9",
};
const MARK_FILL: Record<Exclude<RangeSeverity, "normal">, string> = {
  abnormal: "fill-plot-abnormal stroke-plot-abnormal-edge",
  critical: "fill-plot-critical stroke-card",
};

const TICK = { fontSize: 11, fill: "var(--color-placeholder-foreground)" };
const Y_AXIS_WIDTH = 44;

const colorIndex = (index: number) => index % SERIES_STROKE.length;

/** The reference of the latest reading that has ranges. */
export function latestReference(series?: PlotSeriesData) {
  const points = series?.points ?? [];
  for (let index = points.length - 1; index >= 0; index--) {
    if (points[index].reference.bands.length) return points[index].reference;
  }
  return undefined;
}

export function formatTimeTick(time: number, span: number) {
  const date = dayjs(time);
  if (span > 120 * 24 * 60 * 60 * 1000) return date.format("MMM YY");
  return date.hour() === 0 && date.minute() === 0
    ? date.format("D MMM")
    : date.format("HH:mm");
}

/** Positions of a time and a value in the chart, in pixels from its top left. */
export interface PlotScales {
  x: (time: number) => number;
  y: (value: number) => number;
}

/** A reading picked in the chart, with where to anchor its details. */
export interface PlotSelection {
  time: number;
  left: number;
  top: number;
}

interface PlotChartProps {
  group: PlotGroup;
  data: PlotSeriesData[];
  timeDomain: Domain;
  timeTicks: number[];
  height: number;
  /** Called when a reading is clicked. */
  onSelect?: (selection: PlotSelection) => void;
  /** Filled with the chart's scales, to place details for keyboard selection. */
  scalesRef?: RefObject<PlotScales | null>;
  /** Labelled moments drawn as vertical lines, such as the encounter start. */
  markers?: PlotMarker[];
  /** When the readings were loaded: a period that ends after it is under way. */
  now?: number;
}

export interface PlotMarker {
  time: number;
  label: string;
}

/** Draws a chart group: its reference bands, its readings and the shared cursor. */
export const PlotChart = memo(function PlotChart({
  group,
  data,
  timeDomain,
  timeTicks,
  height,
  onSelect,
  scalesRef,
  markers = [],
  now,
}: PlotChartProps) {
  const layout = useMemo(() => {
    if (group.type === "balance") {
      const buckets = buildBalance(data, group.bucketHours, group.unit);
      return {
        segments: [],
        buckets,
        yAxis: valueAxis({
          values: [
            0,
            ...buckets.flatMap((bucket) => [
              bucket.totalIn,
              -bucket.totalOut,
              bucket.cumulative,
            ]),
          ],
          bands: [],
          hint: group.yAxis,
        }),
        times: buckets.map((bucket) => bucket.time),
      };
    }
    const bandSource = data.find((series) =>
      series.points.some((point) => point.reference.bands.length),
    );
    const latestBands = latestReference(bandSource)?.bands ?? [];
    const values = data.flatMap((series) =>
      series.points.map((point) => point.value),
    );
    // Bars grow from zero, so a bar chart's axis starts at zero.
    const hint =
      group.type === "bar"
        ? { min: Math.min(0, group.yAxis?.min ?? 0), max: group.yAxis?.max }
        : group.yAxis;
    return {
      segments: bandSource ? bandSegments(bandSource.points, timeDomain) : [],
      buckets: undefined,
      yAxis: valueAxis({ values, bands: latestBands, hint }),
      // The cursor stops where the chart has something drawn.
      times: [
        ...new Set(
          drawnSeries(group.type, data).flatMap((series) =>
            series.points.map((p) => p.time),
          ),
        ),
      ].sort((a, b) => a - b),
    };
  }, [
    data,
    group.type,
    group.yAxis,
    group.bucketHours,
    group.unit,
    timeDomain,
  ]);

  const span = timeDomain[1] - timeDomain[0];

  return (
    <div style={{ height }} className="w-full select-none">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={[{ time: timeDomain[0] }, { time: timeDomain[1] }]}
          // Room on the right for the values of the limit lines.
          margin={{
            top: 20,
            right: layout.segments.length ? 34 : 24,
            bottom: 0,
            left: 0,
          }}
        >
          <CartesianGrid vertical={false} stroke="var(--color-soft-border)" />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={timeDomain}
            ticks={timeTicks}
            allowDataOverflow
            tickFormatter={(time: number) => formatTimeTick(time, span)}
            tick={TICK}
            tickLine={false}
            axisLine={{ stroke: "var(--color-border)" }}
            height={24}
          />
          <YAxis
            type="number"
            domain={layout.yAxis.domain}
            ticks={layout.yAxis.ticks}
            allowDataOverflow
            tickFormatter={(value: number) => String(value)}
            tick={TICK}
            tickLine={false}
            axisLine={false}
            width={Y_AXIS_WIDTH}
          />
          <PlotLayers
            group={group}
            data={data}
            timeDomain={timeDomain}
            yDomain={layout.yAxis.domain}
            segments={layout.segments}
            times={layout.times}
            onSelect={onSelect}
            scalesRef={scalesRef}
            buckets={layout.buckets}
            markers={markers}
            now={now}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
});

interface PlotLayersProps {
  group: PlotGroup;
  data: PlotSeriesData[];
  timeDomain: Domain;
  yDomain: Domain;
  segments: ReturnType<typeof bandSegments>;
  times: number[];
  onSelect?: (selection: PlotSelection) => void;
  scalesRef?: RefObject<PlotScales | null>;
  buckets?: BalanceBucket[];
  markers: PlotMarker[];
  now?: number;
}

/** The SVG drawn inside the chart, positioned with the chart's own scales. */
function PlotLayers({
  group,
  data,
  timeDomain,
  yDomain,
  segments,
  times,
  onSelect,
  scalesRef,
  buckets,
  markers,
  now,
}: PlotLayersProps) {
  const xScale = useXAxisScale();
  const yScale = useYAxisScale();
  const area = usePlotArea();
  const hover = usePlotHover();
  const hoverStore = usePlotHoverStore();

  const scales = useMemo<PlotScales | null>(() => {
    if (!xScale || !yScale || !area) return null;
    return {
      x: (time) => xScale(time) ?? area.x,
      y: (value) =>
        yScale(Math.min(yDomain[1], Math.max(yDomain[0], value))) ??
        area.y + area.height,
    };
  }, [xScale, yScale, area, yDomain]);

  useEffect(() => {
    if (scalesRef && scales) scalesRef.current = scales;
  }, [scalesRef, scales]);

  if (!scales || !area) return null;

  const left = area.x;
  const right = area.x + area.width;
  const top = area.y;
  const bottom = area.y + area.height;
  const clampX = (px: number) => Math.min(right, Math.max(left, px));
  const { x, y } = scales;

  const hoverTime = hover?.time;
  const showDays = timeDomain[1] - timeDomain[0] <= 14 * 24 * 60 * 60 * 1000;

  // The reading time nearest to the pointer, along the time axis.
  const nearestTime = (event: React.MouseEvent<SVGRectElement>) => {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg || !times.length) return undefined;
    const px = event.clientX - svg.getBoundingClientRect().left;
    let nearest = times[0];
    for (const time of times) {
      if (Math.abs(x(time) - px) < Math.abs(x(nearest) - px)) nearest = time;
    }
    return nearest;
  };

  const onPointer = (event: React.PointerEvent<SVGRectElement>) => {
    const time = nearestTime(event);
    if (time !== undefined) hoverStore.set({ time, groupId: group.id });
  };

  const onClick = (event: React.MouseEvent<SVGRectElement>) => {
    const time = nearestTime(event);
    if (time === undefined || !onSelect) return;
    const bucket = buckets?.find((candidate) => candidate.time === time);
    const values = bucket
      ? [bucket.totalIn, bucket.cumulative, 0]
      : data.flatMap(({ points }) =>
          points
            .filter((point) => point.time === time)
            .map((point) => point.value),
        );
    onSelect({ time, left: x(time), top: y(Math.max(...values)) });
  };

  return (
    <g>
      {segments.flatMap((segment, segmentIndex) => {
        const x1 = clampX(x(segment.from));
        const x2 = clampX(x(segment.to));
        if (x2 - x1 <= 0) return [];
        // On a range chart the ranges belong to one end of the bar only
        // (systolic), so zones would also sit behind the other end: it
        // draws the limits alone, and the marks flag each end.
        const zones =
          group.type === "range"
            ? []
            : segment.bands.flatMap((band, bandIndex) => {
                if (band.severity === "normal") return [];
                const y1 = y(band.max ?? yDomain[1]);
                const y2 = y(band.min ?? yDomain[0]);
                if (y2 - y1 <= 0) return [];
                return (
                  <rect
                    key={`zone-${segmentIndex}-${bandIndex}`}
                    x={x1}
                    y={y1}
                    width={x2 - x1}
                    height={y2 - y1}
                    className={ZONE_FILL[band.severity]}
                  />
                );
              });
        const lines = limitLines(segment.bands).flatMap(
          ({ value, critical }) => {
            // A limit on the edge of the axis would only redraw the edge.
            if (value <= yDomain[0] || value >= yDomain[1]) return [];
            return (
              <line
                key={`limit-${segmentIndex}-${value}`}
                x1={x1}
                x2={x2}
                y1={y(value)}
                y2={y(value)}
                strokeWidth={1}
                strokeDasharray="4 3"
                className={
                  critical ? "stroke-plot-critical-limit" : "stroke-plot-limit"
                }
              />
            );
          },
        );
        return [...zones, ...lines];
      })}

      <LimitLabels
        segment={segments.at(-1)}
        yDomain={yDomain}
        x={right + 4}
        y={y}
        precision={group.precision}
      />

      {showDays &&
        dayBoundaries(timeDomain).map((day) => (
          <line
            key={day}
            x1={x(day)}
            x2={x(day)}
            y1={top}
            y2={bottom}
            className="stroke-soft-border"
          />
        ))}

      {markers
        .filter(
          (marker) =>
            marker.time >= timeDomain[0] && marker.time <= timeDomain[1],
        )
        .map((marker) => (
          <g key={`${marker.label}-${marker.time}`}>
            {/* Solid, unlike the dashed limits; the cursor is darker. */}
            <line
              x1={x(marker.time)}
              x2={x(marker.time)}
              y1={top}
              y2={bottom}
              className="stroke-muted-foreground/60"
            />
            <text
              // Near the right edge the label sits left of its line.
              x={x(marker.time) + (right - x(marker.time) < 90 ? -4 : 4)}
              textAnchor={right - x(marker.time) < 90 ? "end" : "start"}
              // At the foot of the chart, clear of the latest values' labels.
              y={bottom - 5}
              className="fill-muted-foreground stroke-card text-[10px] font-medium [paint-order:stroke] [stroke-width:3px]"
            >
              {marker.label}
            </text>
          </g>
        ))}

      {hoverTime !== undefined &&
        hoverTime >= timeDomain[0] &&
        hoverTime <= timeDomain[1] && (
          <line
            x1={x(hoverTime)}
            x2={x(hoverTime)}
            y1={top}
            y2={bottom}
            className="stroke-foreground"
          />
        )}

      {group.type === "balance" && buckets ? (
        <BalanceSeries
          group={group}
          buckets={buckets}
          x={x}
          y={y}
          left={left}
          right={right}
          hoverTime={hoverTime}
          now={now}
        />
      ) : group.type === "range" ? (
        <RangeSeries
          data={data}
          x={x}
          y={y}
          hoverTime={hoverTime}
          group={group}
        />
      ) : group.type === "bar" ? (
        <BarSeries
          data={data}
          x={x}
          y={y}
          baseline={y(Math.max(0, yDomain[0]))}
          hoverTime={hoverTime}
          group={group}
        />
      ) : (
        <LineSeries data={data} x={x} y={y} group={group} />
      )}

      <rect
        x={left}
        y={top}
        width={area.width}
        height={area.height}
        fill="transparent"
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => hoverStore.set(undefined)}
        // A click, so only the primary button opens a reading's details.
        onClick={onClick}
        className={onSelect ? "cursor-pointer" : undefined}
      />
    </g>
  );
}

interface SeriesProps {
  group: PlotGroup;
  data: PlotSeriesData[];
  x: (time: number) => number;
  y: (value: number) => number;
  hoverTime?: number;
}

const pathOf = (points: { x: number; y: number }[]) =>
  points.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join("");

function ValueLabel({
  x,
  y,
  children,
  below = false,
  ringed = false,
}: {
  x: number;
  y: number;
  children: string;
  below?: boolean;
  /** Clears the ring of a critical reading. */
  ringed?: boolean;
}) {
  const clearance = ringed ? 5 : 0;
  return (
    <text
      x={x}
      y={below ? y + 16 + clearance : y - 9 - clearance}
      textAnchor="middle"
      className="fill-foreground stroke-card text-[11px] font-medium tabular-nums [paint-order:stroke] [stroke-linejoin:round] [stroke-width:3px]"
    >
      {children}
    </text>
  );
}

/**
 * A reading's mark. Readings in range are hollow circles; readings out of
 * range are filled and point the way they are out (▲ high, ▼ low, ◆ either),
 * so the meaning does not depend on colour. Critical readings are darker and
 * ringed, so they stand apart from other readings out of range in greyscale
 * and for every type of colour blindness, not by hue alone.
 */
function Marker({
  cx,
  cy,
  flag,
  colour,
  emphasized,
}: {
  cx: number;
  cy: number;
  flag?: ReadingFlag;
  colour: number;
  emphasized: boolean;
}) {
  const halo = emphasized && (
    <circle
      cx={cx}
      cy={cy}
      r={9}
      className={cn(SERIES_FILL[colour], "opacity-15")}
    />
  );
  if (!flag || flag.severity === "normal") {
    return (
      <g>
        {halo}
        <circle
          cx={cx}
          cy={cy}
          r={emphasized ? 4.5 : 3.5}
          strokeWidth={1.75}
          className={cn("fill-card", SERIES_STROKE[colour])}
        />
      </g>
    );
  }
  const critical = flag.severity === "critical";
  const size = (critical ? 7 : 6) + (emphasized ? 1 : 0);
  return (
    <g>
      {halo}
      {critical && (
        <circle
          cx={cx}
          cy={cy}
          r={size + 3}
          fill="none"
          strokeWidth={1.5}
          className="stroke-plot-critical"
        />
      )}
      <path
        d={markPath(cx, cy, size, flag.direction)}
        strokeWidth={1}
        strokeLinejoin="round"
        className={MARK_FILL[flag.severity]}
      />
    </g>
  );
}

/** The values of the latest limit lines, beside the chart's right edge. */
function LimitLabels({
  segment,
  yDomain,
  x,
  y,
  precision,
}: {
  segment?: BandSegment;
  yDomain: Domain;
  x: number;
  y: (value: number) => number;
  precision?: number;
}) {
  if (!segment) return null;
  // A label too close to the one above it is left out.
  const labels = limitLines(segment.bands, precision)
    .filter(({ value }) => value > yDomain[0] && value < yDomain[1])
    .sort((a, b) => b.value - a.value)
    .reduce<{ value: number; label: number; critical: boolean; py: number }[]>(
      (kept, line) => {
        const py = y(line.value);
        const previous = kept.at(-1);
        return previous && py - previous.py < 11
          ? kept
          : [...kept, { ...line, py }];
      },
      [],
    );
  return (
    <g>
      {labels.map(({ value, label, critical, py }) => (
        <text
          key={value}
          x={x}
          y={py + 3.5}
          className={cn(
            "text-[10px] tabular-nums",
            critical
              ? "fill-plot-critical-limit font-semibold"
              : "fill-plot-limit",
          )}
        >
          {formatValue(label, precision)}
        </text>
      ))}
    </g>
  );
}

/**
 * The readings to label: those given, and every critical reading whose label
 * does not crowd another, so a critical value is read without a hover.
 */
function withCriticalLabels(
  points: { time: number; flag?: ReadingFlag }[],
  labelled: Set<number>,
  x: (time: number) => number,
) {
  const indices = new Set(labelled);
  const taken = [...labelled].map((index) => x(points[index].time));
  points.forEach((point, index) => {
    if (point.flag?.severity !== "critical" || indices.has(index)) return;
    const px = x(point.time);
    if (taken.some((other) => Math.abs(other - px) < 28)) return;
    indices.add(index);
    taken.push(px);
  });
  return indices;
}

/** "14 h gap", "3 d gap". */
function gapLabel(t: TFunction, duration: number) {
  const hours = Math.round(duration / HOUR);
  return hours < 48
    ? t("plot_gap_hours", { count: hours })
    : t("plot_gap_days", { count: Math.round(hours / 24) });
}

/**
 * Readings missing between two readings: a dotted line across the gap, so
 * the trend stays readable without passing the gap off as measured, and
 * how long it is where there is room.
 */
function GapBridges<T extends { time: number; value: number }>({
  runs,
  x,
  y,
  className,
  labelled,
}: {
  runs: T[][];
  x: (time: number) => number;
  y: (value: number) => number;
  className: string;
  labelled: boolean;
}) {
  const { t } = useTranslation();
  return (
    <g>
      {runs.slice(1).map((run, index) => {
        const from = runs[index].at(-1)!;
        const to = run[0];
        const x1 = x(from.time);
        const x2 = x(to.time);
        const y1 = y(from.value);
        const y2 = y(to.value);
        return (
          <g key={to.time}>
            <path
              d={`M${x1},${y1}L${x2},${y2}`}
              fill="none"
              strokeWidth={1.5}
              strokeDasharray="1 5"
              strokeLinecap="round"
              className={className}
            />
            {labelled && x2 - x1 >= 72 && (
              <text
                x={(x1 + x2) / 2}
                y={(y1 + y2) / 2 - 6}
                textAnchor="middle"
                className="fill-muted-foreground stroke-card text-[10px] [paint-order:stroke] [stroke-linejoin:round] [stroke-width:3px]"
              >
                {gapLabel(t, to.time - from.time)}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

// Reuse the unhighlighted marks while the cursor moves. Replace just the
// selected mark in its original drawing order, so nearby marks still overlap
// the same way.
function LineMarkers({
  points,
  render,
}: {
  points: PlotPoint[];
  render: (
    point: PlotPoint,
    index: number,
    emphasized: boolean,
  ) => ReactElement;
}) {
  const hover = usePlotHover();
  const marks = useMemo(
    () => points.map((point, index) => render(point, index, false)),
    [points, render],
  );
  if (!hover) return marks;
  const index = points.findIndex((point) => point.time === hover.time);
  if (index === -1) return marks;
  const highlighted = marks.slice();
  highlighted[index] = render(points[index], index, true);
  return highlighted;
}

const LineSeries = memo(function LineSeries({
  group,
  data,
  x,
  y,
}: SeriesProps) {
  return (
    <g>
      {data.map(({ series, points }, index) => {
        const colour = colorIndex(index);
        const runs = splitAtGaps(
          points,
          gapThreshold(points.map((point) => point.time)),
        );
        const labels = withCriticalLabels(
          points,
          data.length === 1
            ? labelledIndices(points.map((point) => point.value))
            : new Set<number>(),
          x,
        );
        return (
          <g key={series.id}>
            {runs.map((run) =>
              run.length > 1 ? (
                <path
                  key={run[0].time}
                  d={pathOf(run.map((p) => ({ x: x(p.time), y: y(p.value) })))}
                  fill="none"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={SERIES_DASH[colour]}
                  className={SERIES_STROKE[colour]}
                />
              ) : null,
            )}
            <GapBridges
              runs={runs}
              x={x}
              y={y}
              className={SERIES_STROKE[colour]}
              labelled={data.length === 1}
            />
            <LineMarkers
              points={points}
              render={(point, pointIndex, emphasized) => (
                <g key={`${point.observation.id}-${point.time}`}>
                  <Marker
                    flag={point.flag}
                    emphasized={emphasized}
                    cx={x(point.time)}
                    cy={y(point.value)}
                    colour={colour}
                  />
                  {labels.has(pointIndex) && (
                    <ValueLabel
                      x={x(point.time)}
                      y={y(point.value)}
                      ringed={point.flag?.severity === "critical"}
                    >
                      {formatValue(point.value, group.precision)}
                    </ValueLabel>
                  )}
                </g>
              )}
            />
          </g>
        );
      })}
    </g>
  );
});

/**
 * Systolic and diastolic as one bar per reading, from low to high, as on
 * paper observation charts. Faint lines join the ends to show the trend.
 */
function RangeSeries({ group, data, x, y, hoverTime }: SeriesProps) {
  const { high, low, pairs } = rangePairs(data);
  const labelled = labelledIndices(
    pairs.map((pair) => pair.high?.value ?? pair.low?.value ?? 0),
    6,
  );
  // A reading with a critical end is labelled too.
  const labels = withCriticalLabels(
    pairs.map((pair) => ({
      time: pair.time,
      flag: [pair.high?.flag, pair.low?.flag].find(
        (flag) => flag?.severity === "critical",
      ),
    })),
    labelled,
    x,
  );
  const trend = (points: PlotPoint[] = [], labelGaps = false) => {
    const runs = splitAtGaps(points, gapThreshold(points.map((p) => p.time)));
    return (
      <g>
        {runs.map((run) =>
          run.length > 1 ? (
            <path
              key={run[0].time}
              d={pathOf(run.map((p) => ({ x: x(p.time), y: y(p.value) })))}
              fill="none"
              strokeWidth={1.5}
              className={cn(SERIES_STROKE[0], "opacity-30")}
            />
          ) : null,
        )}
        <GapBridges
          runs={runs}
          x={x}
          y={y}
          className={SERIES_STROKE[0]}
          labelled={labelGaps}
        />
      </g>
    );
  };
  return (
    <g>
      {trend(high?.points, true)}
      {trend(low?.points)}
      {pairs.map((pair, index) => {
        const cx = x(pair.time);
        const emphasized = pair.time === hoverTime;
        return (
          <g key={pair.time}>
            {pair.high && pair.low && (
              <line
                x1={cx}
                x2={cx}
                y1={y(pair.high.value)}
                y2={y(pair.low.value)}
                strokeWidth={emphasized ? 4 : 3}
                strokeLinecap="round"
                className={SERIES_STROKE[0]}
              />
            )}
            {[pair.high, pair.low].map(
              (point, end) =>
                point && (
                  <Marker
                    key={end}
                    cx={cx}
                    cy={y(point.value)}
                    flag={point.flag}
                    colour={0}
                    emphasized={emphasized}
                  />
                ),
            )}
            {labels.has(index) && pair.high && (
              <ValueLabel
                x={cx}
                y={y(pair.high.value)}
                ringed={pair.high.flag?.severity === "critical"}
              >
                {formatValue(pair.high.value, group.precision)}
              </ValueLabel>
            )}
            {labels.has(index) && pair.low && (
              <ValueLabel
                x={cx}
                y={y(pair.low.value)}
                below
                ringed={pair.low.flag?.severity === "critical"}
              >
                {formatValue(pair.low.value, group.precision)}
              </ValueLabel>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Volumes as bars from zero, one per reading. */
function BarSeries({
  group,
  data,
  x,
  y,
  baseline,
  hoverTime,
}: SeriesProps & { baseline: number }) {
  const times = data
    .flatMap((series) => series.points.map((point) => x(point.time)))
    .sort((a, b) => a - b);
  const closest = times
    .slice(1)
    .map((px, index) => px - times[index])
    .filter((gap) => gap > 0)
    .reduce((min, gap) => Math.min(min, gap), Infinity);
  const width = Math.max(3, Math.min(14, closest * 0.6));
  const offset = (index: number) => (index - (data.length - 1) / 2) * width;
  return (
    <g>
      {data.map(({ series, points }, index) => {
        const labelled = labelledIndices(points.map((point) => point.value));
        return points.map((point, pointIndex) => {
          const cx = x(point.time) + offset(index);
          const top = y(point.value);
          const flagged = point.flag && point.flag.severity !== "normal";
          return (
            <g key={`${series.id}-${point.observation.id}-${point.time}`}>
              <rect
                x={cx - width / 2}
                y={Math.min(top, baseline)}
                width={width}
                height={Math.max(1, Math.abs(baseline - top))}
                rx={Math.min(2, width / 3)}
                className={cn(
                  flagged
                    ? MARK_FILL[point.flag!.severity as "abnormal" | "critical"]
                    : SERIES_FILL[colorIndex(index)],
                  point.time === hoverTime ? "opacity-100" : "opacity-85",
                )}
              />
              {/* Out-of-range bars carry the same marks as lines, so the
                  flag does not depend on colour alone. */}
              {flagged && (
                <Marker
                  cx={cx}
                  cy={top}
                  flag={point.flag}
                  colour={colorIndex(index)}
                  emphasized={point.time === hoverTime}
                />
              )}
              {data.length === 1 && labelled.has(pointIndex) && (
                <ValueLabel x={cx} y={flagged ? top - 6 : top}>
                  {formatValue(point.value, group.precision)}
                </ValueLabel>
              )}
            </g>
          );
        });
      })}
    </g>
  );
}

/** The colour of each part of a balance, by its series' place among its kind. */
export function balanceShades(group: PlotGroup) {
  const shades = new Map<string, number>();
  for (const role of ["intake", "output"] as const) {
    group.series
      .filter((series) => series.role === role)
      .forEach((series, index) => shades.set(series.id, index % 3));
  }
  return shades;
}

/**
 * Fluid in as bars above zero and fluid out below, per period, stacked by
 * source, with a line for the running balance.
 */
function BalanceSeries({
  group,
  buckets,
  x,
  y,
  left,
  right,
  hoverTime,
  now,
}: {
  group: PlotGroup;
  buckets: BalanceBucket[];
  x: (time: number) => number;
  y: (value: number) => number;
  left: number;
  right: number;
  hoverTime?: number;
  now?: number;
}) {
  const zero = y(0);
  const shades = balanceShades(group);
  // An id that url() can name as it is.
  const hatch = `plot-hatch-${useId().replace(/[^\w-]/g, "")}`;
  const records = (role: "intake" | "output") =>
    group.series.some((series) => series.role === role);
  const labelled = labelledIndices(buckets.map((bucket) => bucket.cumulative));
  const format = (value: number) =>
    `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatValue(Math.abs(value), group.precision)}`;
  return (
    <g>
      <defs>
        <pattern
          id={hatch}
          width={4}
          height={4}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line
            x1={0}
            x2={0}
            y1={0}
            y2={4}
            strokeWidth={1.25}
            className="stroke-muted-foreground/70"
          />
        </pattern>
      </defs>
      <line
        x1={left}
        x2={right}
        y1={zero}
        y2={zero}
        className="stroke-muted-foreground/60"
      />
      {buckets.map((bucket) => {
        const cx = x(bucket.time);
        const width = Math.max(
          4,
          Math.min(28, (x(bucket.end) - x(bucket.start)) * 0.6),
        );
        const emphasized = bucket.time === hoverTime;
        let above = 0;
        let below = 0;
        // A side with no entries is marked as not recorded, not drawn as
        // nothing: fluid charts are often incomplete, and a missing output
        // would otherwise read as a balance gained.
        const missing = (["intake", "output"] as const).filter(
          (role) => records(role) && !bucket[role].length,
        );
        return (
          <g
            key={bucket.start}
            // The period still under way is lighter: its totals are so far.
            className={
              now !== undefined && bucket.end > now
                ? "opacity-50"
                : emphasized
                  ? "opacity-100"
                  : "opacity-85"
            }
          >
            {missing.map((role) => (
              <rect
                key={role}
                x={cx - width / 2}
                y={role === "intake" ? zero - 12 : zero}
                width={width}
                height={12}
                fill={`url(#${hatch})`}
                strokeWidth={0.75}
                className="stroke-muted-foreground/60"
              />
            ))}
            {bucket.intake.map((part) => {
              const y1 = y(above + part.value);
              const y2 = y(above);
              above += part.value;
              return (
                <rect
                  key={part.series.id}
                  x={cx - width / 2}
                  y={y1}
                  width={width}
                  height={Math.max(0.5, y2 - y1)}
                  className={INTAKE_FILL[shades.get(part.series.id) ?? 0]}
                />
              );
            })}
            {bucket.output.map((part) => {
              const y1 = y(-below);
              const y2 = y(-(below + part.value));
              below += part.value;
              return (
                <rect
                  key={part.series.id}
                  x={cx - width / 2}
                  y={y1}
                  width={width}
                  height={Math.max(0.5, y2 - y1)}
                  className={OUTPUT_FILL[shades.get(part.series.id) ?? 0]}
                />
              );
            })}
          </g>
        );
      })}
      {/* Dotted from the first period with a side not recorded: the
          running balance from there on counts what is missing as nothing. */}
      {buckets.slice(1).map((bucket, index) => (
        <path
          key={`running-${bucket.start}`}
          d={pathOf([
            { x: x(buckets[index].time), y: y(buckets[index].cumulative) },
            { x: x(bucket.time), y: y(bucket.cumulative) },
          ])}
          fill="none"
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={bucket.cumulativeIncomplete ? "1 5" : undefined}
          className="stroke-foreground"
        />
      ))}
      {buckets.map((bucket, index) => (
        <g key={`cumulative-${bucket.start}`}>
          <circle
            cx={x(bucket.time)}
            cy={y(bucket.cumulative)}
            r={bucket.time === hoverTime ? 4.5 : 3.5}
            strokeWidth={1.75}
            className="fill-card stroke-foreground"
          />
          {labelled.has(index) && (
            <ValueLabel x={x(bucket.time)} y={y(bucket.cumulative)}>
              {format(bucket.cumulative)}
            </ValueLabel>
          )}
        </g>
      ))}
    </g>
  );
}
