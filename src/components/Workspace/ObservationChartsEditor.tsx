import { useQuery } from "@tanstack/react-query";
import {
  Check,
  Download,
  Eraser,
  LayoutList,
  MoreHorizontal,
  Upload,
  X,
} from "lucide-react";
import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

import { formatRange } from "@/components/Plots/plotAxis";
import { normalBand, toBands } from "@/components/Plots/referenceRange";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { plotsConfigQueryOptions } from "@/pages/Encounters/utils/plotsConfigQuery";
import type { Code } from "@/types/base/code/code";
import {
  PLOT_CHART_TYPES,
  type PlotChartType,
  type PlotSeriesRole,
} from "@/types/emr/observation/plotConfig";
import {
  type ChartConfig,
  isChartsDraft,
} from "@/types/workspace/widgetConfigSchemas";
import {
  chartsFromImport,
  chartToConfig,
  presetCharts,
} from "@/types/workspace/widgetMeasurements";

import {
  ConfigItemCard,
  ConfigMoreOptions,
  moveItem,
  useOpenItems,
} from "./ConfigItemCard";
import { ConfigNumberInput } from "./ConfigNumberInput";
import { MeasurementCodesField } from "./MeasurementCodesField";
import { MeasurementPicker } from "./MeasurementPicker";
import { QualifiedRangesEditor, summarySet } from "./QualifiedRangesEditor";

const MAX_CHARTS = 20;
const MAX_SERIES = 8;
const BUCKET_HOURS = [24, 12, 8, 6];

type SeriesConfig = ChartConfig["series"][number];

const TYPE_LABELS: Record<PlotChartType, string> = {
  line: "workspace_chart_type_line",
  range: "workspace_chart_type_range",
  bar: "workspace_chart_type_bar",
  balance: "workspace_chart_type_balance",
};

/** What a series can be in each chart type, where it matters. */
const ROLES: Partial<
  Record<PlotChartType, { role: PlotSeriesRole; label: string }[]>
> = {
  range: [
    { role: "high", label: "workspace_series_role_high" },
    { role: "low", label: "workspace_series_role_low" },
  ],
  balance: [
    { role: "intake", label: "workspace_series_role_intake" },
    { role: "output", label: "workspace_series_role_output" },
  ],
};

/** Sets a key, or removes it when the value is undefined or empty. */
function withField<T extends object, K extends keyof T>(
  item: T,
  key: K,
  value: T[K] | undefined,
): T {
  const next = { ...item };
  if (value === undefined || value === "") delete next[key];
  else next[key] = value;
  return next;
}

const unitText = (unit?: Partial<Code>) => unit?.display || unit?.code || "";

interface ObservationChartsEditorProps {
  config: Record<string, unknown>;
  disabled?: boolean;
  onChange: (config: Record<string, unknown>) => void;
}

/**
 * The charts an observation chart widget shows. A widget that follows a
 * chart set lists that set's charts; the first change makes them the
 * widget's own, so later changes to the chart set no longer reach it.
 */
export function ObservationChartsEditor({
  config,
  disabled = false,
  onChange,
}: ObservationChartsEditorProps) {
  const { t } = useTranslation();
  const { data: plots, isLoading } = useQuery(plotsConfigQueryOptions);
  const openCharts = useOpenItems();
  const fileInput = useRef<HTMLInputElement>(null);

  const draft = config.charts;
  const own = isChartsDraft(draft) ? draft : undefined;
  const plotId = typeof config.plot === "string" ? config.plot : undefined;
  const groupIds = Array.isArray(config.groups)
    ? config.groups.filter(
        (group): group is string => typeof group === "string",
      )
    : undefined;
  // A widget saved without a chart set shows the first one.
  const followedPlot = own
    ? undefined
    : plotId
      ? plots?.find((plot) => plot.id === plotId)
      : plots?.[0];
  // Charts whose codes are still placeholders have nothing to show.
  const charts =
    own ??
    presetCharts(plots, plotId, groupIds)
      .filter((group) => group.series.length)
      .map(chartToConfig);

  const setCharts = (next: ChartConfig[]) => {
    const nextConfig: Record<string, unknown> = { ...config, charts: next };
    delete nextConfig.plot;
    delete nextConfig.groups;
    onChange(nextConfig);
  };

  const followChartSet = (id: string) => {
    const nextConfig: Record<string, unknown> = { ...config, plot: id };
    delete nextConfig.charts;
    delete nextConfig.groups;
    openCharts.reset();
    onChange(nextConfig);
  };

  const exportCharts = () => {
    const blob = new Blob([JSON.stringify({ charts }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "observation-charts.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  const importCharts = async (file: File) => {
    try {
      const { charts: imported, skipped } = chartsFromImport(
        JSON.parse(await file.text()),
      );
      if (!imported.length) throw new Error(t("workspace_charts_import_empty"));
      if (imported.length > MAX_CHARTS) {
        throw new Error(
          t("workspace_charts_import_too_many", { maximum: MAX_CHARTS }),
        );
      }
      openCharts.reset();
      setCharts(imported);
      toast.success(
        [
          t("workspace_charts_imported", { count: imported.length }),
          skipped && t("workspace_charts_import_skipped", { count: skipped }),
        ]
          .filter(Boolean)
          .join(" "),
      );
    } catch (error) {
      toast.error(
        t("workspace_charts_import_failed", {
          reason:
            error instanceof SyntaxError
              ? t("workspace_charts_import_not_json")
              : error instanceof Error
                ? error.message
                : String(error),
        }),
      );
    }
  };

  // Charts in a shape the cards cannot read (typed in the advanced JSON) are
  // fixed there; the draft and its errors stay as they are.
  if (draft !== undefined && !own) {
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("workspace_widget_charts")}</p>
        <p className="rounded-lg border border-dashed border-border p-3 text-xs leading-5 text-soft-foreground">
          {t("workspace_widget_draft_unreadable")}
        </p>
      </div>
    );
  }

  const atLimit = charts.length >= MAX_CHARTS;
  const addChart = (chart: ChartConfig) => {
    if (atLimit) return;
    // The new one opens, ready to name; the others close.
    openCharts.reset();
    openCharts.setOpen(charts.length, true);
    setCharts([...charts, chart]);
  };
  const presets = (plots ?? []).flatMap((plot) =>
    plot.groups
      .filter((group) => group.series.length)
      .map((group) => ({
        key: `${plot.id}/${group.id}`,
        label: group.title,
        group: plot.name,
      })),
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{t("workspace_widget_charts")}</p>
          {followedPlot && (
            <p className="text-xs text-soft-foreground">
              {t("workspace_charts_following", { name: followedPlot.name })}
            </p>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 text-soft-foreground"
              aria-label={t("workspace_charts_actions")}
              disabled={disabled}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuSub>
              <DropdownMenuSubTrigger openOnHover={false}>
                <LayoutList className="size-4" />
                {t("workspace_charts_use_chart_set")}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {plots?.map((plot) => (
                  <DropdownMenuItem
                    key={plot.id}
                    onSelect={() => followChartSet(plot.id)}
                  >
                    {plot.name}
                    {followedPlot?.id === plot.id && !groupIds && (
                      <Check className="ml-auto size-4" aria-hidden="true" />
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem
              disabled={!charts.length}
              onSelect={() => {
                openCharts.reset();
                setCharts([]);
              }}
            >
              <Eraser className="size-4" />
              {t("workspace_charts_remove_all")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => fileInput.current?.click()}>
              <Upload className="size-4" />
              {t("workspace_charts_import")}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!charts.length} onSelect={exportCharts}>
              <Download className="size-4" />
              {t("workspace_charts_export")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label={t("workspace_charts_import")}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) importCharts(file);
          }}
        />
      </div>

      {!own && isLoading ? (
        <div role="status" aria-label={t("loading")} className="space-y-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : !charts.length ? (
        <p className="rounded-lg border border-dashed border-border p-3 text-xs leading-5 text-soft-foreground">
          {t("workspace_charts_empty")}
        </p>
      ) : (
        <ul className="space-y-2" aria-label={t("workspace_widget_charts")}>
          {charts.map((chart, index) => (
            <li key={index}>
              <ChartCard
                chart={chart}
                index={index}
                count={charts.length}
                disabled={disabled}
                open={openCharts.isOpen(index)}
                onOpenChange={(open) => openCharts.setOpen(index, open)}
                onChange={(next) =>
                  setCharts(
                    charts.map((item, position) =>
                      position === index ? next : item,
                    ),
                  )
                }
                onMove={(offset) => {
                  openCharts.moved(index, offset);
                  setCharts(moveItem(charts, index, offset));
                }}
                onRemove={() => {
                  openCharts.removed(index);
                  setCharts(charts.filter((_, position) => position !== index));
                }}
              />
            </li>
          ))}
        </ul>
      )}

      <MeasurementPicker
        label={t("workspace_chart_add")}
        presets={presets}
        disabled={disabled || atLimit || (!own && isLoading)}
        onPreset={(key) => {
          const [presetPlot, presetGroup] = key.split("/");
          const group = plots
            ?.find((plot) => plot.id === presetPlot)
            ?.groups.find((candidate) => candidate.id === presetGroup);
          if (group) addChart(chartToConfig(group));
        }}
        onCode={(code) =>
          addChart({
            title: code.display,
            type: "line",
            series: [{ codes: [code] }],
          })
        }
      />
      {atLimit && (
        <p className="text-xs text-soft-foreground">
          {t("workspace_charts_import_too_many", { maximum: MAX_CHARTS })}
        </p>
      )}
    </div>
  );
}

/** "Normal 50–90 bpm", for a chart's one measurement. */
function rangeSummary(
  series: SeriesConfig | undefined,
  unit: string,
  precision?: number,
) {
  const normal = normalBand(
    toBands(summarySet(series?.qualified_ranges)?.ranges ?? []),
  );
  return normal
    ? `${formatRange(normal, precision)} ${unit}`.trim()
    : undefined;
}

interface ChartCardProps {
  chart: ChartConfig;
  index: number;
  count: number;
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (chart: ChartConfig) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}

function ChartCard({
  chart,
  index,
  count,
  disabled,
  open,
  onOpenChange,
  onChange,
  onMove,
  onRemove,
}: ChartCardProps) {
  const { t } = useTranslation();
  const id = useId();
  const type = chart.type ?? "line";
  const roles = ROLES[type];
  const unit = unitText(chart.unit);
  // One measurement is edited in place; a chart of several (blood pressure,
  // fluid balance) keeps them under More options.
  const single = chart.series.length === 1 && type !== "balance";
  const normal = single
    ? rangeSummary(chart.series[0], unit, chart.precision)
    : undefined;
  const updateSeries = (position: number, series: SeriesConfig) =>
    onChange({
      ...chart,
      series: chart.series.map((item, current) =>
        current === position ? series : item,
      ),
    });
  const setRanges = (
    position: number,
    sets: SeriesConfig["qualified_ranges"],
  ) =>
    updateSeries(
      position,
      withField(chart.series[position], "qualified_ranges", sets),
    );

  return (
    <ConfigItemCard
      title={chart.title || t("workspace_chart_untitled")}
      summary={
        normal
          ? t("workspace_range_normal_summary", { range: normal })
          : single
            ? unit
            : t("workspace_chart_series_count", { count: chart.series.length })
      }
      index={index}
      count={count}
      onMove={onMove}
      onRemove={onRemove}
      canRemove
      disabled={disabled}
      open={open}
      onOpenChange={onOpenChange}
    >
      <fieldset disabled={disabled} className="space-y-1.5">
        <Label htmlFor={`${id}-title`} className="text-xs font-medium">
          {t("workspace_chart_title")}
        </Label>
        <Input
          id={`${id}-title`}
          value={chart.title}
          onChange={(event) =>
            onChange({ ...chart, title: event.target.value })
          }
          className="h-8 text-sm shadow-none"
        />
      </fieldset>
      {single && (
        <QualifiedRangesEditor
          value={chart.series[0].qualified_ranges ?? []}
          unit={unit}
          disabled={disabled}
          onChange={(sets) => setRanges(0, sets)}
        />
      )}

      <ConfigMoreOptions>
        <fieldset disabled={disabled} className="space-y-3">
          <Field className="gap-1.5">
            <Label htmlFor={`${id}-type`} className="text-xs font-medium">
              {t("workspace_chart_type")}
            </Label>
            <Select
              value={type}
              onValueChange={(value) => {
                const next = value as PlotChartType;
                onChange(
                  withField(
                    { ...chart, type: next },
                    "bucketHours",
                    next === "balance" ? (chart.bucketHours ?? 24) : undefined,
                  ),
                );
              }}
            >
              <SelectTrigger id={`${id}-type`} className="w-full">
                <SelectValue>{t(TYPE_LABELS[type])}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PLOT_CHART_TYPES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {t(TYPE_LABELS[option])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {type === "balance" && (
            <Field className="gap-1.5">
              <Label htmlFor={`${id}-period`} className="text-xs font-medium">
                {t("workspace_chart_period")}
              </Label>
              <Select
                value={String(chart.bucketHours ?? 24)}
                onValueChange={(value) =>
                  onChange({ ...chart, bucketHours: Number(value) })
                }
              >
                <SelectTrigger id={`${id}-period`} className="w-full">
                  <SelectValue>
                    {t("workspace_chart_period_hours", {
                      count: chart.bucketHours ?? 24,
                    })}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {BUCKET_HOURS.map((hours) => (
                    <SelectItem key={hours} value={String(hours)}>
                      {t("workspace_chart_period_hours", { count: hours })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={`${id}-unit`} className="text-xs font-medium">
                {t("workspace_measurement_unit")}
              </Label>
              <div className="flex items-center gap-1">
                <ValueSetSelect
                  id={`${id}-unit`}
                  system="system-ucum-units"
                  value={chart.unit ?? null}
                  placeholder={t("workspace_measurement_unit_placeholder")}
                  onSelect={(next) => onChange({ ...chart, unit: next })}
                  className="min-w-0 flex-1"
                />
                {chart.unit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("workspace_measurement_unit_clear")}
                    onClick={() =>
                      onChange(withField(chart, "unit", undefined))
                    }
                  >
                    <X />
                  </Button>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor={`${id}-precision`}
                className="text-xs font-medium"
              >
                {t("workspace_measurement_precision")}
              </Label>
              <ConfigNumberInput
                id={`${id}-precision`}
                label={t("workspace_measurement_precision")}
                integer
                value={chart.precision}
                onChange={(precision) =>
                  onChange(withField(chart, "precision", precision))
                }
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium">{t("workspace_chart_axis")}</p>
            <div className="grid grid-cols-2 gap-2">
              <ConfigNumberInput
                label={t("workspace_chart_axis_min")}
                placeholder={t("workspace_chart_axis_min")}
                value={chart.yAxis?.min}
                onChange={(min) =>
                  onChange(
                    withField(
                      chart,
                      "yAxis",
                      withField(chart.yAxis ?? {}, "min", min),
                    ),
                  )
                }
              />
              <ConfigNumberInput
                label={t("workspace_chart_axis_max")}
                placeholder={t("workspace_chart_axis_max")}
                value={chart.yAxis?.max}
                onChange={(max) =>
                  onChange(
                    withField(
                      chart,
                      "yAxis",
                      withField(chart.yAxis ?? {}, "max", max),
                    ),
                  )
                }
              />
            </div>
            <p className="text-xs leading-5 text-soft-foreground">
              {t("workspace_chart_axis_hint")}
            </p>
          </div>
        </fieldset>

        <section className="space-y-2" aria-label={t("workspace_chart_series")}>
          <p className="text-xs font-medium">{t("workspace_chart_series")}</p>
          {chart.series.map((series, position) => (
            <div
              key={position}
              className="space-y-3 rounded-md border border-soft-border p-2.5"
            >
              {!single && (
                <div className="flex items-end gap-1.5">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Label
                      htmlFor={`${id}-series-${position}`}
                      className="text-xs font-medium"
                    >
                      {t("workspace_measurement_label")}
                    </Label>
                    <Input
                      id={`${id}-series-${position}`}
                      value={series.label ?? ""}
                      placeholder={series.codes[0]?.display}
                      disabled={disabled}
                      onChange={(event) =>
                        updateSeries(
                          position,
                          withField(series, "label", event.target.value),
                        )
                      }
                      className="h-8 text-sm shadow-none"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("workspace_item_remove", {
                      name: series.label || series.codes[0]?.display,
                    })}
                    disabled={disabled || chart.series.length === 1}
                    onClick={() =>
                      onChange({
                        ...chart,
                        series: chart.series.filter(
                          (_, current) => current !== position,
                        ),
                      })
                    }
                  >
                    <X />
                  </Button>
                </div>
              )}
              {roles && (
                <Select
                  value={series.role ?? null}
                  disabled={disabled}
                  onValueChange={(role) =>
                    updateSeries(position, {
                      ...series,
                      role: role as PlotSeriesRole,
                    })
                  }
                >
                  <SelectTrigger
                    className="w-full"
                    aria-label={t("workspace_series_role")}
                  >
                    <SelectValue placeholder={t("workspace_series_role")}>
                      {(value: string) => {
                        const option = roles.find(
                          (candidate) => candidate.role === value,
                        );
                        return option ? t(option.label) : null;
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {roles.map((option) => (
                      <SelectItem key={option.role} value={option.role}>
                        {t(option.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <MeasurementCodesField
                value={series.codes}
                disabled={disabled}
                onChange={(codes) =>
                  updateSeries(position, { ...series, codes })
                }
              />
              {!single && type !== "balance" && (
                <QualifiedRangesEditor
                  value={series.qualified_ranges ?? []}
                  unit={unit}
                  disabled={disabled}
                  onChange={(sets) => setRanges(position, sets)}
                />
              )}
            </div>
          ))}
          <ValueSetSelect
            system="system-observation"
            placeholder={t("workspace_chart_add_series")}
            onSelect={(code: Code) =>
              onChange({
                ...chart,
                series: [...chart.series, { codes: [code] }],
              })
            }
            disabled={disabled || chart.series.length >= MAX_SERIES}
            showCode
            className="w-full"
          />
        </section>
      </ConfigMoreOptions>
    </ConfigItemCard>
  );
}
