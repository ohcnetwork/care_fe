import { format, isToday } from "date-fns";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useInView } from "react-intersection-observer";
import {
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatDateTime } from "@/Utils/utils";

import { EmptyState } from "@/components/Common/EmptyState";
import { Button } from "@/components/ui/button";
import { FileExclamationPointIcon } from "lucide-react";
import {
  ResolvedObservationEntry,
  toNumericValue,
  unitLabel,
} from "./observationDetailUtils";

// Wide enough for a year-boundary tick ("27 Sep 2026") so labels never collide.
const POINT_WIDTH = 72;

interface ObservationDetailContentProps {
  entries: ResolvedObservationEntry[];
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  fetchNextPage?: () => void;
}

const RenderXAxisTick = ({
  x,
  y,
  payload,
  timeByKey,
  yearBoundaryKeys,
}: {
  x?: number | string;
  y?: number | string;
  payload?: { value: number | string };
  timeByKey: Map<string, number>;
  yearBoundaryKeys: Set<string>;
}): React.ReactElement => {
  const { t } = useTranslation();
  const key = String(payload?.value);
  const time = timeByKey.get(key);
  if (time === undefined) return <g />;
  const showYear = yearBoundaryKeys.has(key);
  const dateLabel = isToday(new Date(time))
    ? t("today")
    : format(new Date(time), showYear ? "d MMM yyyy" : "d MMM");
  const timeLabel = format(new Date(time), "h:mma");
  return (
    <text
      x={x}
      y={Number(y) + 14}
      textAnchor="middle"
      fontSize={11}
      fill="#6b7280"
    >
      <tspan x={x}>{dateLabel}</tspan>
      <tspan x={x} dy={16}>
        {timeLabel}
      </tspan>
    </text>
  );
};

const RenderValueLabel = ({
  x,
  y,
  value,
  index,
  lastIndex,
}: {
  x?: number | string;
  y?: number | string;
  value?: number | string | (number | string)[] | boolean | null;
  index?: number;
  lastIndex: number;
}): React.ReactElement => {
  const { t } = useTranslation();
  const xNum = Number(x);
  const yNum = Number(y);
  if (isNaN(xNum) || isNaN(yNum)) return <g />;

  if (index === lastIndex) {
    return (
      <g>
        <text
          x={xNum + 14}
          y={yNum - 4}
          textAnchor="start"
          fontSize={11}
          fill="#6b7280"
        >
          {t("latest")}
        </text>
        <text
          x={xNum + 14}
          y={yNum + 13}
          textAnchor="start"
          fontSize={15}
          fontWeight={600}
          fill="#111827"
        >
          {value}
        </text>
      </g>
    );
  }

  return (
    <text
      x={xNum}
      y={yNum - 12}
      textAnchor="start"
      fontSize={12}
      fill="#374151"
    >
      {value}
    </text>
  );
};

export function ObservationDetailContent({
  entries,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
}: ObservationDetailContentProps) {
  const { t } = useTranslation();

  const { ref: loadMoreRef, inView } = useInView();

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const distanceFromRight = useRef(0);

  const loadMore = useEffectEvent(() => {
    if (hasNextPage && !isFetchingNextPage) fetchNextPage?.();
  });

  useEffect(() => {
    if (inView) loadMore();
  }, [inView, isFetchingNextPage]);

  const unit = unitLabel(entries[0]?.unit);

  const chartData = entries
    .map((entry) => {
      const value = toNumericValue(entry.value);
      if (value === null) return null;
      return {
        key: entry.key,
        time: entry.time,
        value,
        enteredBy: entry.enteredBy,
        note: entry.note,
      };
    })
    .filter(
      (
        entry,
      ): entry is {
        key: string;
        time: number;
        value: number;
        enteredBy: string;
        note: string | null | undefined;
      } => entry !== null,
    )
    .sort((firstEntry, secondEntry) => firstEntry.time - secondEntry.time);

  // History pages arrive in modified order, not effective time, so the newest
  // reading may still be unloaded until every page is fetched.
  const lastIndex = hasNextPage ? -1 : chartData.length - 1;
  const latestLabelWidth = Math.max(
    String(chartData[lastIndex]?.value ?? "").length * 10,
    t("latest").length * 11,
  );
  const chartRightMargin = Math.max(72, latestLabelWidth + 30);

  const timeByKey = new Map(chartData.map((entry) => [entry.key, entry.time]));

  // Mark the first and last reading of each calendar year so the x-axis can show the year only there.
  const yearBoundaryKeys = new Set<string>();
  chartData.forEach((entry, index) => {
    const year = new Date(entry.time).getFullYear();
    const prevYear =
      index > 0 ? new Date(chartData[index - 1].time).getFullYear() : null;
    const nextYear =
      index < chartData.length - 1
        ? new Date(chartData[index + 1].time).getFullYear()
        : null;
    if (year !== prevYear || year !== nextYear) {
      yearBoundaryKeys.add(entry.key);
    }
  });

  const isDense = chartData.length > 12;
  const chartMinWidth = chartData.length * POINT_WIDTH;

  // Older pages prepend points on the left; keep the view anchored to the right edge.
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || chartData.length === 0) return;
    el.scrollLeft = el.scrollWidth - el.clientWidth - distanceFromRight.current;
  }, [chartData.length]);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {chartData.length > 0 ? (
        <div className="mt-2 min-w-0">
          <div className="flex justify-end">
            <Button
              variant="link"
              onClick={() => {
                const el = scrollContainerRef.current;
                if (el) {
                  el.scrollTo({
                    left: el.scrollWidth,
                    behavior: "smooth",
                  });
                }
              }}
              className="text-xs text-placeholder-foreground hover:text-muted-foreground"
            >
              {t("newest")} →
            </Button>
          </div>

          <div
            className="h-64 w-full min-w-0 overflow-x-auto"
            ref={scrollContainerRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              distanceFromRight.current =
                el.scrollWidth - el.clientWidth - el.scrollLeft;
            }}
          >
            <div
              className="relative h-full"
              style={{ minWidth: chartMinWidth }}
            >
              {hasNextPage && (
                <div
                  ref={loadMoreRef}
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-2"
                />
              )}
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={chartData}
                  margin={{
                    top: 32,
                    right: chartRightMargin,
                    left: 20,
                    bottom: 8,
                  }}
                >
                  <Tooltip
                    cursor={{ stroke: "#9ca3af", strokeDasharray: "3 3" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const point = payload[0].payload as {
                        time: number;
                        value: number;
                        enteredBy: string;
                        note?: string | null;
                      };
                      return (
                        <div className="rounded-md border border-border bg-card px-3 py-2 text-xs shadow-sm">
                          <div className="font-medium text-foreground">
                            {point.value}
                            {unit ? ` ${unit}` : ""}
                          </div>
                          <div className="text-placeholder-foreground">
                            {formatDateTime(point.time)}
                          </div>
                          <div className="text-placeholder-foreground">
                            {point.enteredBy}
                          </div>
                          {point.note && (
                            <div className="mt-1 max-w-48 text-placeholder-foreground">
                              {point.note}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />
                  <XAxis
                    dataKey="key"
                    type="category"
                    scale="point"
                    interval={0}
                    tickLine={{ stroke: "#374151" }}
                    axisLine={{ stroke: "#6b7280" }}
                    tick={
                      <RenderXAxisTick
                        timeByKey={timeByKey}
                        yearBoundaryKeys={yearBoundaryKeys}
                      />
                    }
                  />
                  <YAxis
                    tick={{ fontSize: 12 }}
                    tickLine={true}
                    axisLine={{ stroke: "#6b7280" }}
                    width="auto"
                    label={{
                      value: unit,
                      angle: -90,
                      position: "insideLeft",
                      dx: -4,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke="#9ca3af"
                    strokeWidth={1.5}
                    dot={{
                      r: isDense ? 2.5 : 4,
                      fill: "#16a34a",
                      stroke: "#16a34a",
                    }}
                    activeDot={{ r: 5, fill: "#16a34a" }}
                    isAnimationActive={chartData.length <= 50}
                    animationDuration={1000}
                    animationEasing="ease-in-out"
                  >
                    <LabelList
                      dataKey="value"
                      content={<RenderValueLabel lastIndex={lastIndex} />}
                    />
                  </Line>
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : (
        <EmptyState
          title={t("no_plottable_values")}
          className="m-3"
          icon={
            <FileExclamationPointIcon className="size-6 text-placeholder-foreground" />
          }
        />
      )}
    </div>
  );
}
