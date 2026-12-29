import { ChartLine, Table2 } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { ObservationDetailSheet } from "@/components/Common/Charts/ObservationDetailSheet";
import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";

import { cn } from "@/lib/utils";

import type { Period } from "@/types/emr/encounter/encounter";
import type { ObservationListRead } from "@/types/emr/observation/observation";
import {
  PLOT_WINDOWS,
  type PlotGroup,
  plotGroupCodes,
  type PlotView,
  type PlotWindow,
} from "@/types/emr/observation/plotConfig";

import { timeDomain, timeTicks } from "./plotAxis";
import { bucketStart, buildBalance } from "./plotBalance";
import { PlotCard } from "./PlotCard";
import type { PlotMarker } from "./PlotChart";
import {
  autoPlotWindow,
  balanceReadings,
  buildPlotSeries,
  drawableReadings,
  drawnSeries,
  plotWindowStart,
} from "./plotData";
import { markPath } from "./PlotFlagGlyph";
import { createPlotHoverStore, PlotHoverContext } from "./plotHover";
import { PlotsTable } from "./PlotsTable";
import type { RangeSubject } from "./referenceRange";
import { usePlotObservations } from "./usePlotObservations";

const WINDOW_LABELS: Record<PlotWindow, string> = {
  "24h": "plot_window_24h",
  "72h": "plot_window_72h",
  "7d": "plot_window_7d",
  encounter: "plot_window_encounter",
  all: "plot_window_all",
};

interface PlotsBoardProps {
  patientId: string;
  /** The encounter the plot belongs to. Omit to chart the patient's readings. */
  encounterId?: string;
  encounterPeriod?: Period;
  /** Without access to patient history, every window keeps to the encounter. */
  canReadPatientHistory: boolean;
  groups: PlotGroup[];
  /**
   * The chosen time window. Undefined picks one from the readings: the
   * smallest of 72 hours, 7 days or all that holds the latest reading.
   */
  window: PlotWindow | undefined;
  onWindowChange: (window: PlotWindow) => void;
  view: PlotView;
  onViewChange: (view: PlotView) => void;
  columns?: number;
  /** Chart height in pixels. */
  height?: number;
  /** For narrow places such as workspace widgets: leaves out the legend. */
  compact?: boolean;
  /** Who the readings are of: configured ranges can depend on it. */
  subject?: RangeSubject;
}

/**
 * The charts of one plot on a shared time axis, with a time window, a shared
 * cursor, and the charts without readings in the window listed at the end.
 */
export function PlotsBoard({
  patientId,
  encounterId,
  encounterPeriod,
  canReadPatientHistory,
  groups,
  window,
  onWindowChange,
  view,
  onViewChange,
  columns = 2,
  height,
  compact = false,
  subject,
}: PlotsBoardProps) {
  const { t } = useTranslation();
  const [hoverStore] = useState(createPlotHoverStore);
  // The moment the window was chosen, so its start stays put between renders.
  const [anchor, setAnchor] = useState(() => Date.now());

  const windows = PLOT_WINDOWS.filter(
    (candidate) =>
      (candidate !== "encounter" || !!encounterId) &&
      (candidate !== "all" || canReadPatientHistory || !encounterId),
  );
  // Without patient history there is no All window, but every window keeps to
  // the encounter, so the whole encounter takes its place.
  const pickWindow = (firstPage: ObservationListRead[]) => {
    const picked = autoPlotWindow(firstPage, anchor);
    return picked === "all" && !windows.includes("all") ? "encounter" : picked;
  };
  // A window picked from the patient's readings starts by loading them all,
  // so it is the encounter only without patient history.
  const scopedToEncounter =
    !!encounterId && (window === "encounter" || !canReadPatientHistory);

  // A balance adds up whole periods, so it reads from the start of the
  // period that a window starts in: a day cut at the window's hour would
  // still be shown, and counted on, as that whole day.
  const startFor = (group: PlotGroup, start: number | undefined) =>
    start !== undefined && group.type === "balance"
      ? bucketStart(start, group.bucketHours ?? 24)
      : start;

  const codes = groups.flatMap(plotGroupCodes);
  const {
    observations,
    isLoading,
    isError,
    isFetching,
    refetch,
    isLoadingMore,
    isTruncated,
    dataUpdatedAt,
    firstPage,
  } = usePlotObservations({
    patientId,
    encounterId: scopedToEncounter ? encounterId : undefined,
    codes,
    // The first page decides a picked window, so it is never loaded twice.
    windowStart: (first) => {
      const start = plotWindowStart(window ?? pickWindow(first), anchor);
      return start === undefined
        ? undefined
        : Math.min(start, ...groups.map((group) => startFor(group, start)!));
    },
  });

  const shownWindow = window ?? (firstPage ? pickWindow(firstPage) : undefined);
  const windowStart = shownWindow && plotWindowStart(shownWindow, anchor);
  const widened =
    window === undefined && shownWindow !== "72h" ? shownWindow : undefined;

  const charts = groups.map((group) => {
    const all = buildPlotSeries(
      group,
      observations,
      startFor(group, windowStart),
      subject,
    );
    const drawable =
      group.type === "balance"
        ? balanceReadings(group, all)
        : drawableReadings(group, all);
    return { group, all, ...drawable };
  });
  // Where default ranges are drawn, or left out, say what they are for.
  const references = charts.flatMap(({ all }) =>
    all.flatMap(({ points }) => points.map((point) => point.reference)),
  );
  const titles = [
    ...new Set(
      references.flatMap((reference) =>
        reference.source === "config" && reference.title
          ? [reference.title]
          : [],
      ),
    ),
  ];
  const rangeNote = references.some(
    (reference) => reference.source === "config",
  )
    ? titles.length
      ? t("plot_defaults_note_titled", { titles: titles.join("; ") })
      : t("plot_defaults_note")
    : references.some((reference) => reference.notForPatient)
      ? t("plot_defaults_not_for_patient")
      : undefined;

  // A balance has something to draw once a reading in its unit fills a
  // period; a range chart once one of its two ends has a reading.
  const filled = charts.filter(({ group, data, unit }) =>
    group.type === "balance"
      ? buildBalance(data, group.bucketHours, unit).length > 0
      : drawnSeries(group.type, data).some((series) => series.points.length),
  );
  // The table lists readings in every unit, so it also has the charts whose
  // readings are all in a unit they cannot draw.
  const shown =
    view === "table"
      ? charts.filter(({ all }) => all.some((series) => series.points.length))
      : filled;
  const empty = charts.filter((chart) => !shown.includes(chart));

  const axis = (() => {
    const encounterEnd =
      shownWindow === "encounter" && encounterPeriod?.end
        ? Date.parse(encounterPeriod.end)
        : undefined;
    const encounterStart =
      shownWindow === "encounter" && encounterPeriod?.start
        ? Date.parse(encounterPeriod.start)
        : undefined;
    const domain = timeDomain({
      // Balance bars stand at the middle of their period, which can fall
      // outside the readings' span (a short visit and a daily period).
      times: filled.flatMap(({ group, data, unit }) => [
        ...data.flatMap((series) => series.points.map((point) => point.time)),
        ...(group.type === "balance"
          ? buildBalance(data, group.bucketHours, unit).map(
              (bucket) => bucket.time,
            )
          : []),
      ]),
      start: windowStart ?? encounterStart,
      end: encounterEnd ?? Math.max(anchor, dataUpdatedAt),
    });
    return { domain, ticks: timeTicks(domain) };
  })();

  // Outside the encounter window, mark where the encounter began and ended.
  const markers: PlotMarker[] =
    encounterId && shownWindow !== "encounter"
      ? [
          encounterPeriod?.start && {
            time: Date.parse(encounterPeriod.start),
            label: t("plot_marker_encounter_start"),
          },
          encounterPeriod?.end && {
            time: Date.parse(encounterPeriod.end),
            label: t("plot_marker_encounter_end"),
          },
        ].filter((marker): marker is PlotMarker => !!marker)
      : [];

  // More than one chart per row only where the board is wide enough, so a
  // narrow workspace column keeps one whatever its setting.
  const grid = cn(
    "grid grid-cols-1 gap-4",
    columns > 1 && "@2xl:grid-cols-(--plot-columns)",
  );
  const gridStyle = {
    "--plot-columns": `repeat(${columns}, minmax(0, 1fr))`,
  } as CSSProperties;

  return (
    <PlotHoverContext.Provider value={hoverStore}>
      <div className="@container space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {/* The same tabs as the chart sets above and the files tab. */}
          <Tabs
            value={shownWindow ?? null}
            onValueChange={(value) => {
              const next = value as PlotWindow | null;
              if (!next || next === shownWindow) return;
              setAnchor(Date.now());
              onWindowChange(next);
            }}
            className="max-w-full min-w-0"
          >
            {/* A narrow workspace column scrolls the windows sideways, as the
                chart sets do, so they never reach past the widget. */}
            <div className="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <TabsList aria-label={t("plot_time_window")}>
                {windows.map((candidate) => (
                  <TabsTrigger
                    key={candidate}
                    value={candidate}
                    className={cn(
                      compact &&
                        "text-xs [--tabs-trigger-pl:--spacing(1.5)] [--tabs-trigger-pr:--spacing(1.5)]",
                    )}
                  >
                    {t(WINDOW_LABELS[candidate])}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {view === "chart" && !compact && <PlotLegend />}
            <Tabs
              value={view}
              onValueChange={(value) => {
                const next = value as PlotView;
                if (next !== view) onViewChange(next);
              }}
            >
              <TabsList aria-label={t("plot_view")}>
                <TabsTrigger value="chart" aria-label={t("plot_view_chart")}>
                  <ChartLine className="size-4" aria-hidden="true" />
                  {!compact && t("plot_view_chart")}
                </TabsTrigger>
                <TabsTrigger value="table" aria-label={t("plot_view_table")}>
                  <Table2 className="size-4" aria-hidden="true" />
                  {!compact && t("plot_view_table")}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>

        {widened && (
          <p className="text-xs text-muted-foreground" role="status">
            {t(
              widened === "7d"
                ? "plot_window_auto_7d"
                : widened === "encounter"
                  ? "plot_window_auto_encounter"
                  : "plot_window_auto_all",
            )}
          </p>
        )}

        {!compact && rangeNote && (
          <p className="text-xs text-muted-foreground">{rangeNote}</p>
        )}

        {(isLoadingMore || isTruncated) && (
          <p className="text-xs text-muted-foreground" role="status">
            {isLoadingMore
              ? t("plot_loading_older")
              : t("plot_truncated", { count: observations.length })}
          </p>
        )}

        {isLoading ? (
          <div className={grid} style={gridStyle} role="status">
            {groups.slice(0, 4).map((group) => (
              <Card key={group.id} className="space-y-3 p-4">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-52 w-full" />
              </Card>
            ))}
          </div>
        ) : isError ? (
          <ClinicalListError isFetching={isFetching} onRetry={refetch} />
        ) : (
          <>
            {shown.length > 0 && view === "table" && (
              // The table lists readings in every unit, each with its own.
              <PlotsTable
                charts={shown.map(({ group, all }) => ({ group, data: all }))}
              />
            )}
            {filled.length > 0 && view === "chart" && (
              <div className={grid} style={gridStyle}>
                {filled.map(({ group, data, unit, left }) => (
                  <PlotCard
                    key={group.id}
                    group={group}
                    data={data}
                    unit={unit}
                    left={left}
                    timeDomain={axis.domain}
                    timeTicks={axis.ticks}
                    patientId={patientId}
                    encounterId={encounterId}
                    encounterOnly={!canReadPatientHistory}
                    height={height}
                    markers={markers}
                    now={Math.max(anchor, dataUpdatedAt)}
                  />
                ))}
              </div>
            )}
            {empty.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-1 gap-y-1 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                <span className="mr-1">
                  {shown.length
                    ? t("plot_no_readings_in_window")
                    : t("plot_no_readings_any")}
                </span>
                {empty.map(({ group }) => (
                  <ObservationDetailSheet
                    key={group.id}
                    codes={plotGroupCodes(group)}
                    title={group.title}
                    patientId={patientId}
                    encounterId={encounterId}
                    encounterOnly={!canReadPatientHistory}
                    trigger={
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs font-medium text-foreground"
                      >
                        {group.title}
                      </Button>
                    }
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </PlotHoverContext.Provider>
  );
}

/** What the marks and lines mean. Marks differ by shape, not only colour. */
function PlotLegend() {
  const { t } = useTranslation();
  const mark = (children: ReactNode, width = 14) => (
    <svg
      viewBox={`0 0 ${width} 14`}
      width={width}
      height={14}
      aria-hidden="true"
      className="shrink-0 overflow-visible"
    >
      {children}
    </svg>
  );
  const line = (className: string, dash: string, round = false) =>
    mark(
      <line
        x1={1}
        x2={17}
        y1={7}
        y2={7}
        strokeWidth={1.5}
        strokeDasharray={dash}
        strokeLinecap={round ? "round" : undefined}
        className={className}
      />,
      18,
    );
  const items: [ReactNode, string][] = [
    [
      mark(
        <circle
          cx={7}
          cy={7}
          r={3.5}
          strokeWidth={1.75}
          className="fill-card stroke-blue-700 dark:stroke-blue-400"
        />,
      ),
      "plot_legend_in_range",
    ],
    [
      mark(
        <path
          d={markPath(7, 7, 5, "high")}
          className="fill-plot-abnormal stroke-plot-abnormal-edge"
        />,
      ),
      "plot_legend_above",
    ],
    [
      mark(
        <path
          d={markPath(7, 7, 5, "low")}
          className="fill-plot-abnormal stroke-plot-abnormal-edge"
        />,
      ),
      "plot_legend_below",
    ],
    [
      mark(
        <>
          <circle
            cx={9}
            cy={7}
            r={8}
            fill="none"
            strokeWidth={1.5}
            className="stroke-plot-critical"
          />
          <path
            d={markPath(9, 7, 5, "high")}
            className="fill-plot-critical stroke-card"
          />
        </>,
        18,
      ),
      "plot_legend_critical",
    ],
    [line("stroke-plot-limit", "4 3"), "plot_legend_limit"],
    [line("stroke-plot-critical-limit", "4 3"), "plot_legend_critical_limit"],
    [line("stroke-muted-foreground", "1 4", true), "plot_legend_missing"],
  ];
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {items.map(([icon, label]) => (
        <li key={label} className="flex items-center gap-1">
          {icon}
          {t(label)}
        </li>
      ))}
    </ul>
  );
}
