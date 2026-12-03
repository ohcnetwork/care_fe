import { ChartLine, Circle, Table2, Triangle } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { ObservationDetailSheet } from "@/components/Common/Charts/ObservationDetailSheet";
import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";

import type { Period } from "@/types/emr/encounter/encounter";
import {
  PLOT_WINDOWS,
  type PlotGroup,
  plotGroupCodes,
  type PlotView,
  type PlotWindow,
} from "@/types/emr/observation/plotConfig";

import { timeDomain, timeTicks } from "./plotAxis";
import { PlotCard } from "./PlotCard";
import type { PlotMarker } from "./PlotChart";
import { autoPlotWindow, buildPlotSeries, plotWindowStart } from "./plotData";
import { createPlotHoverStore, PlotHoverContext } from "./plotHover";
import { PlotMedicationLane } from "./PlotMedicationLane";
import { PlotsTable } from "./PlotsTable";
import { usePlotObservations } from "./usePlotObservations";

const TOGGLE_ITEM =
  "gap-1 px-3 text-xs data-pressed:bg-primary/10 data-pressed:font-semibold data-pressed:text-primary";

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
  // A picked window is never the encounter, so it loads the patient's readings.
  const scopedToEncounter =
    !!encounterId && (window === "encounter" || !canReadPatientHistory);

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
    windowStart: (first) =>
      plotWindowStart(window ?? autoPlotWindow(first, anchor), anchor),
  });

  const shownWindow =
    window ?? (firstPage ? autoPlotWindow(firstPage, anchor) : undefined);
  const windowStart = shownWindow && plotWindowStart(shownWindow, anchor);
  const widened =
    window === undefined && shownWindow !== "72h" ? shownWindow : undefined;

  const charts = groups.map((group) => ({
    group,
    data: buildPlotSeries(group, observations, windowStart),
  }));
  const filled = charts.filter(({ data }) =>
    data.some((series) => series.points.length),
  );
  const empty = charts.filter((chart) => !filled.includes(chart));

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
      times: filled.flatMap(({ data }) =>
        data.flatMap((series) => series.points.map((point) => point.time)),
      ),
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

  const gridStyle = {
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
  };

  return (
    <PlotHoverContext.Provider value={hoverStore}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <ToggleGroup
            variant="outline"
            size="sm"
            value={shownWindow ? [shownWindow] : []}
            aria-label={t("plot_time_window")}
            onValueChange={(values) => {
              const next = values[0] as PlotWindow | undefined;
              if (!next || next === shownWindow) return;
              setAnchor(Date.now());
              onWindowChange(next);
            }}
          >
            {windows.map((candidate) => (
              <ToggleGroupItem
                key={candidate}
                value={candidate}
                className={TOGGLE_ITEM}
              >
                {t(WINDOW_LABELS[candidate])}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {view === "chart" && !compact && <PlotLegend />}
            <ToggleGroup
              variant="outline"
              size="sm"
              value={[view]}
              aria-label={t("plot_view")}
              onValueChange={(values) => {
                const next = values[0] as PlotView | undefined;
                if (next && next !== view) onViewChange(next);
              }}
            >
              <ToggleGroupItem
                value="chart"
                aria-label={t("plot_view_chart")}
                className={TOGGLE_ITEM}
              >
                <ChartLine className="size-3.5" aria-hidden="true" />
                {!compact && t("plot_view_chart")}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="table"
                aria-label={t("plot_view_table")}
                className={TOGGLE_ITEM}
              >
                <Table2 className="size-3.5" aria-hidden="true" />
                {!compact && t("plot_view_table")}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>

        {widened && (
          <p className="text-xs text-muted-foreground" role="status">
            {widened === "7d"
              ? t("plot_window_auto_7d")
              : t("plot_window_auto_all")}
          </p>
        )}

        {(isLoadingMore || isTruncated) && (
          <p className="text-xs text-muted-foreground" role="status">
            {isLoadingMore
              ? t("plot_loading_older")
              : t("plot_truncated", { count: observations.length })}
          </p>
        )}

        {isLoading ? (
          <div className="grid gap-4" style={gridStyle} role="status">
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
            {filled.length > 0 && view === "table" && (
              <PlotsTable charts={filled} />
            )}
            {view === "chart" && !compact && (
              <PlotMedicationLane
                patientId={patientId}
                encounterId={scopedToEncounter ? encounterId : undefined}
                windowStart={windowStart}
                timeDomain={axis.domain}
                timeTicks={axis.ticks}
              />
            )}
            {filled.length > 0 && view === "chart" && (
              <div className="grid gap-4" style={gridStyle}>
                {filled.map(({ group, data }) => (
                  <PlotCard
                    key={group.id}
                    group={group}
                    data={data}
                    timeDomain={axis.domain}
                    timeTicks={axis.ticks}
                    patientId={patientId}
                    encounterId={encounterId}
                    height={height}
                    markers={markers}
                  />
                ))}
              </div>
            )}
            {empty.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-1 gap-y-1 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                <span className="mr-1">
                  {filled.length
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

/** What the bands and marks mean. Marks differ by shape, not only colour. */
function PlotLegend() {
  const { t } = useTranslation();
  const swatch = "inline-block size-2.5 rounded-sm";
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <li className="flex items-center gap-1">
        <span className={`${swatch} bg-emerald-500/20`} aria-hidden="true" />
        {t("plot_legend_normal")}
      </li>
      <li className="flex items-center gap-1">
        <span className={`${swatch} bg-warning-500/25`} aria-hidden="true" />
        {t("plot_legend_out_of_range")}
      </li>
      <li className="flex items-center gap-1">
        <span className={`${swatch} bg-danger-500/20`} aria-hidden="true" />
        {t("plot_legend_critical")}
      </li>
      <li className="flex items-center gap-1">
        <Circle className="size-2.5" aria-hidden="true" />
        {t("plot_legend_in_range")}
      </li>
      <li className="flex items-center gap-1">
        <Triangle className="size-2.5 fill-current" aria-hidden="true" />
        {t("plot_legend_above")}
      </li>
      <li className="flex items-center gap-1">
        <Triangle
          className="size-2.5 rotate-180 fill-current"
          aria-hidden="true"
        />
        {t("plot_legend_below")}
      </li>
    </ul>
  );
}
