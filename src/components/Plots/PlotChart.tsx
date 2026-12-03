import { type RefObject, useEffect, useMemo } from "react";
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
  bandSegments,
  dayBoundaries,
  type Domain,
  formatValue,
  gapThreshold,
  labelledIndices,
  splitAtGaps,
  valueAxis,
} from "./plotAxis";
import type { PlotPoint, PlotSeriesData } from "./plotData";
import { usePlotHover, usePlotHoverStore } from "./plotHover";
import type { RangeSeverity, ReadingFlag } from "./referenceRange";

/** Series colours, in order. Each entry is a complete class so Tailwind keeps it. */
export const SERIES_STROKE = [
  "stroke-blue-600 dark:stroke-blue-400",
  "stroke-violet-600 dark:stroke-violet-400",
  "stroke-cyan-700 dark:stroke-cyan-400",
  "stroke-fuchsia-600 dark:stroke-fuchsia-400",
  "stroke-slate-600 dark:stroke-slate-300",
] as const;
const SERIES_FILL = [
  "fill-blue-600 dark:fill-blue-400",
  "fill-violet-600 dark:fill-violet-400",
  "fill-cyan-700 dark:fill-cyan-400",
  "fill-fuchsia-600 dark:fill-fuchsia-400",
  "fill-slate-600 dark:fill-slate-300",
] as const;
export const SERIES_SWATCH = [
  "bg-blue-600 dark:bg-blue-400",
  "bg-violet-600 dark:bg-violet-400",
  "bg-cyan-700 dark:bg-cyan-400",
  "bg-fuchsia-600 dark:bg-fuchsia-400",
  "bg-slate-600 dark:bg-slate-300",
] as const;

const BAND_FILL: Record<RangeSeverity, string> = {
  normal: "fill-emerald-500/10 dark:fill-emerald-400/10",
  abnormal: "fill-warning-500/10 dark:fill-warning-400/10",
  critical: "fill-danger-500/10 dark:fill-danger-400/10",
};
const MARK_FILL: Record<Exclude<RangeSeverity, "normal">, string> = {
  abnormal: "fill-warning-600 dark:fill-warning-400",
  critical: "fill-danger-600 dark:fill-danger-400",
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
}

/** Draws a chart group: its reference bands, its readings and the shared cursor. */
export function PlotChart({
  group,
  data,
  timeDomain,
  timeTicks,
  height,
  onSelect,
  scalesRef,
}: PlotChartProps) {
  const layout = useMemo(() => {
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
      segments: (bandSource
        ? bandSegments(bandSource.points, timeDomain)
        : []
      ).map((segment) =>
        // On a range chart the ranges belong to one end of the bar only
        // (systolic), so out-of-range shading would also sit behind the other
        // end. Only the normal band is shaded; marks still flag each end.
        group.type === "range"
          ? {
              ...segment,
              bands: segment.bands.filter((band) => band.severity === "normal"),
            }
          : segment,
      ),
      yAxis: valueAxis({ values, bands: latestBands, hint }),
      times: [
        ...new Set(data.flatMap((series) => series.points.map((p) => p.time))),
      ].sort((a, b) => a - b),
    };
  }, [data, group.type, group.yAxis, timeDomain]);

  const span = timeDomain[1] - timeDomain[0];

  return (
    <div style={{ height }} className="w-full select-none">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={[{ time: timeDomain[0] }, { time: timeDomain[1] }]}
          margin={{ top: 20, right: 24, bottom: 0, left: 0 }}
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
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

interface PlotLayersProps {
  group: PlotGroup;
  data: PlotSeriesData[];
  timeDomain: Domain;
  yDomain: Domain;
  segments: ReturnType<typeof bandSegments>;
  times: number[];
  onSelect?: (selection: PlotSelection) => void;
  scalesRef?: RefObject<PlotScales | null>;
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
}: PlotLayersProps) {
  const xScale = useXAxisScale();
  const yScale = useYAxisScale();
  const area = usePlotArea();
  const hover = usePlotHover();
  const hoverStore = usePlotHoverStore();

  useEffect(() => {
    if (!scalesRef || !xScale || !yScale || !area) return;
    scalesRef.current = {
      x: (time) => xScale(time) ?? area.x,
      y: (value) =>
        yScale(Math.min(yDomain[1], Math.max(yDomain[0], value))) ??
        area.y + area.height,
    };
  });

  if (!xScale || !yScale || !area) return null;

  const left = area.x;
  const right = area.x + area.width;
  const top = area.y;
  const bottom = area.y + area.height;
  const clampX = (px: number) => Math.min(right, Math.max(left, px));
  const x = (time: number) => xScale(time) ?? left;
  const y = (value: number) =>
    yScale(Math.min(yDomain[1], Math.max(yDomain[0], value))) ?? bottom;

  const hoverTime = hover?.time;
  const showDays = timeDomain[1] - timeDomain[0] <= 14 * 24 * 60 * 60 * 1000;

  // The reading time nearest to the pointer, along the time axis.
  const nearestTime = (event: React.PointerEvent<SVGRectElement>) => {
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

  const onClick = (event: React.PointerEvent<SVGRectElement>) => {
    const time = nearestTime(event);
    if (time === undefined || !onSelect) return;
    const values = data.flatMap(({ points }) =>
      points.filter((point) => point.time === time).map((point) => point.value),
    );
    onSelect({ time, left: x(time), top: y(Math.max(...values)) });
  };

  return (
    <g>
      {segments.flatMap((segment, segmentIndex) => {
        const x1 = clampX(x(segment.from));
        const x2 = clampX(x(segment.to));
        if (x2 - x1 <= 0) return [];
        return segment.bands.map((band, bandIndex) => {
          const y1 = y(band.max ?? yDomain[1]);
          const y2 = y(band.min ?? yDomain[0]);
          if (y2 - y1 <= 0) return null;
          return (
            <rect
              key={`${segmentIndex}-${bandIndex}`}
              x={x1}
              y={y1}
              width={x2 - x1}
              height={y2 - y1}
              className={BAND_FILL[band.severity]}
            />
          );
        });
      })}

      {showDays &&
        dayBoundaries(timeDomain).map((day) => (
          <line
            key={day}
            x1={x(day)}
            x2={x(day)}
            y1={top}
            y2={bottom}
            className="stroke-border"
            strokeDasharray="2 3"
          />
        ))}

      {hoverTime !== undefined &&
        hoverTime >= timeDomain[0] &&
        hoverTime <= timeDomain[1] && (
          <line
            x1={x(hoverTime)}
            x2={x(hoverTime)}
            y1={top}
            y2={bottom}
            className="stroke-muted-foreground/60"
            strokeDasharray="3 3"
          />
        )}

      {group.type === "range" ? (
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
        <LineSeries
          data={data}
          x={x}
          y={y}
          hoverTime={hoverTime}
          group={group}
        />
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
        onPointerUp={onClick}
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
}: {
  x: number;
  y: number;
  children: string;
  below?: boolean;
}) {
  return (
    <text
      x={x}
      y={below ? y + 16 : y - 9}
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
 * so the meaning does not depend on colour.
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
  const size = (flag.severity === "critical" ? 6 : 5) + (emphasized ? 1 : 0);
  const d =
    flag.direction === "high"
      ? `M${cx},${cy - size}L${cx + size},${cy + size * 0.8}L${cx - size},${cy + size * 0.8}Z`
      : flag.direction === "low"
        ? `M${cx},${cy + size}L${cx + size},${cy - size * 0.8}L${cx - size},${cy - size * 0.8}Z`
        : `M${cx},${cy - size}L${cx + size},${cy}L${cx},${cy + size}L${cx - size},${cy}Z`;
  return (
    <g>
      {halo}
      <path
        d={d}
        strokeWidth={1}
        strokeLinejoin="round"
        className={cn(MARK_FILL[flag.severity], "stroke-card")}
      />
    </g>
  );
}

function LineSeries({ group, data, x, y, hoverTime }: SeriesProps) {
  return (
    <g>
      {data.map(({ series, points }, index) => {
        const colour = colorIndex(index);
        const threshold = gapThreshold(points.map((point) => point.time));
        const labelled = labelledIndices(points.map((point) => point.value));
        return (
          <g key={series.id}>
            {splitAtGaps(points, threshold).map((run) =>
              run.length > 1 ? (
                <path
                  key={run[0].time}
                  d={pathOf(run.map((p) => ({ x: x(p.time), y: y(p.value) })))}
                  fill="none"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className={SERIES_STROKE[colour]}
                />
              ) : null,
            )}
            {points.map((point, pointIndex) => (
              <g key={`${point.observation.id}-${point.time}`}>
                <Marker
                  cx={x(point.time)}
                  cy={y(point.value)}
                  flag={point.flag}
                  colour={colour}
                  emphasized={point.time === hoverTime}
                />
                {data.length === 1 && labelled.has(pointIndex) && (
                  <ValueLabel x={x(point.time)} y={y(point.value)}>
                    {formatValue(point.value, group.precision)}
                  </ValueLabel>
                )}
              </g>
            ))}
          </g>
        );
      })}
    </g>
  );
}

interface RangePair {
  time: number;
  high?: PlotPoint;
  low?: PlotPoint;
}

/** Pairs the high and low series (systolic and diastolic) by reading time. */
function rangePairs(data: PlotSeriesData[]) {
  const high = data.find((series) => series.series.role === "high") ?? data[0];
  const low =
    data.find((series) => series.series.role === "low") ??
    data.find((series) => series !== high);
  const pairs = new Map<number, RangePair>();
  for (const point of high?.points ?? []) {
    pairs.set(point.time, {
      ...pairs.get(point.time),
      time: point.time,
      high: point,
    });
  }
  for (const point of low?.points ?? []) {
    pairs.set(point.time, {
      ...pairs.get(point.time),
      time: point.time,
      low: point,
    });
  }
  return {
    high,
    low,
    pairs: [...pairs.values()].sort((a, b) => a.time - b.time),
  };
}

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
  const trend = (points: PlotPoint[] = []) =>
    splitAtGaps(points, gapThreshold(points.map((p) => p.time))).map((run) =>
      run.length > 1 ? (
        <path
          key={run[0].time}
          d={pathOf(run.map((p) => ({ x: x(p.time), y: y(p.value) })))}
          fill="none"
          strokeWidth={1.5}
          className={cn(SERIES_STROKE[0], "opacity-30")}
        />
      ) : null,
    );
  return (
    <g>
      {trend(high?.points)}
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
            {labelled.has(index) && pair.high && (
              <ValueLabel x={cx} y={y(pair.high.value)}>
                {formatValue(pair.high.value, group.precision)}
              </ValueLabel>
            )}
            {labelled.has(index) && pair.low && (
              <ValueLabel x={cx} y={y(pair.low.value)} below>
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
              {data.length === 1 && labelled.has(pointIndex) && (
                <ValueLabel x={cx} y={top}>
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
