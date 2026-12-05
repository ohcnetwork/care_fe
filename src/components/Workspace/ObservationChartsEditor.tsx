import { useQuery } from "@tanstack/react-query";
import { Download, Upload, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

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

import { ConfigItemCard, moveItem, useOpenItems } from "./ConfigItemCard";
import { ConfigNumberInput } from "./ConfigNumberInput";
import { MeasurementCodesField } from "./MeasurementCodesField";
import { MeasurementRangesEditor } from "./MeasurementRangesEditor";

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

interface ObservationChartsEditorProps {
  config: Record<string, unknown>;
  disabled?: boolean;
  onChange: (config: Record<string, unknown>) => void;
}

/**
 * The charts of an observation chart widget, defined in the widget itself.
 * A widget saved with a plots.json plot is shown as that plot's charts until
 * it is customised, which copies them into the widget.
 */
export function ObservationChartsEditor({
  config,
  disabled = false,
  onChange,
}: ObservationChartsEditorProps) {
  const { t } = useTranslation();
  const id = useId();
  const { data: plots } = useQuery(plotsConfigQueryOptions);
  const [startPlot, setStartPlot] = useState<string>();
  const openCharts = useOpenItems();
  const fileInput = useRef<HTMLInputElement>(null);

  const draft = config.charts;
  const charts = isChartsDraft(draft) ? draft : undefined;
  const plotId = typeof config.plot === "string" ? config.plot : undefined;
  const groupIds = Array.isArray(config.groups)
    ? config.groups.filter(
        (group): group is string => typeof group === "string",
      )
    : undefined;

  const setCharts = (next: ChartConfig[]) => {
    const nextConfig: Record<string, unknown> = { ...config, charts: next };
    delete nextConfig.plot;
    delete nextConfig.groups;
    onChange(nextConfig);
  };

  const exportCharts = (shown: ChartConfig[]) => {
    const blob = new Blob([JSON.stringify({ charts: shown }, null, 2)], {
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

  // Charts move between widgets and workspaces as JSON files.
  const transferButtons = (shown: ChartConfig[]) => (
    <div className="flex items-center gap-0.5">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={disabled}
        onClick={() => fileInput.current?.click()}
      >
        <Upload aria-hidden="true" />
        {t("workspace_charts_import")}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={!shown.length}
        onClick={() => exportCharts(shown)}
      >
        <Download aria-hidden="true" />
        {t("workspace_charts_export")}
      </Button>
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
  );

  // Charts in a shape the cards cannot read (typed in the advanced JSON) are
  // fixed there; the draft and its errors stay as they are.
  if (draft !== undefined && !charts) {
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("workspace_widget_charts")}</p>
        <p className="rounded-lg border border-dashed border-border p-3 text-xs leading-5 text-soft-foreground">
          {t("workspace_widget_draft_unreadable")}
        </p>
      </div>
    );
  }

  if (!charts) {
    // A widget saved without a plot draws the first one.
    const savedPlot = plotId ?? plots?.[0]?.id;
    const selectedPlot = startPlot ?? savedPlot;
    // Charts whose codes are still placeholders have nothing to copy.
    const preset = presetCharts(
      plots,
      selectedPlot,
      selectedPlot === savedPlot ? groupIds : undefined,
    ).filter((group) => group.series.length);
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">{t("workspace_widget_charts")}</p>
          {transferButtons(preset.map(chartToConfig))}
        </div>
        <div className="space-y-3 rounded-lg border border-dashed border-border p-3">
          <p className="text-xs leading-5 text-soft-foreground">
            {t("workspace_charts_from_plots_hint")}
          </p>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-plot`} className="text-xs font-medium">
              {t("workspace_widget_chart_plot")}
            </Label>
            <Select
              value={selectedPlot ?? null}
              onValueChange={(value) => setStartPlot(value as string)}
              disabled={disabled || !plots?.length}
            >
              <SelectTrigger id={`${id}-plot`} className="w-full">
                <SelectValue placeholder={t("loading")}>
                  {plots?.find((plot) => plot.id === selectedPlot)?.name}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {plots?.map((plot) => (
                  <SelectItem key={plot.id} value={plot.id}>
                    {plot.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {preset.length > 0 && (
              <p className="text-xs leading-5 text-soft-foreground">
                {preset.map((group) => group.title).join(", ")}
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || !preset.length}
            onClick={() => setCharts(preset.map(chartToConfig))}
          >
            {t("workspace_charts_customise")}
          </Button>
        </div>
      </div>
    );
  }

  const atLimit = charts.length >= MAX_CHARTS;
  const addChart = (chart: ChartConfig) => {
    if (atLimit) return;
    openCharts.setOpen(charts.length, true);
    setCharts([...charts, chart]);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {t("workspace_widget_charts")}{" "}
          <span className="text-xs font-normal text-soft-foreground">
            {t("workspace_count_of_maximum", {
              count: charts.length,
              maximum: MAX_CHARTS,
            })}
          </span>
        </p>
        {transferButtons(charts)}
      </div>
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

      <div className="space-y-2 rounded-lg bg-muted/40 p-3">
        <Label htmlFor={`${id}-add`} className="text-xs font-medium">
          {t("workspace_chart_add")}
        </Label>
        <ValueSetSelect
          id={`${id}-add`}
          system="system-observation"
          placeholder={t("workspace_chart_add_placeholder")}
          onSelect={(code: Code) =>
            addChart({
              title: code.display,
              type: "line",
              series: [{ codes: [code] }],
            })
          }
          disabled={disabled || atLimit}
          showCode
          className="w-full"
        />
        <Select
          value={null}
          disabled={disabled || atLimit || !plots?.length}
          onValueChange={(key) => {
            const [presetPlot, presetGroup] = String(key).split("/");
            const group = plots
              ?.find((plot) => plot.id === presetPlot)
              ?.groups.find((candidate) => candidate.id === presetGroup);
            if (group) addChart(chartToConfig(group));
          }}
        >
          <SelectTrigger
            className="w-full"
            aria-label={t("workspace_chart_add_preset")}
          >
            <SelectValue placeholder={t("workspace_chart_add_preset")} />
          </SelectTrigger>
          <SelectContent>
            {plots?.map((plot) => (
              <SelectGroup key={plot.id}>
                <SelectLabel>{plot.name}</SelectLabel>
                {plot.groups
                  .filter((group) => group.series.length)
                  .map((group) => (
                    <SelectItem
                      key={`${plot.id}/${group.id}`}
                      value={`${plot.id}/${group.id}`}
                    >
                      {group.title}
                    </SelectItem>
                  ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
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
  const updateSeries = (position: number, series: SeriesConfig) =>
    onChange({
      ...chart,
      series: chart.series.map((item, current) =>
        current === position ? series : item,
      ),
    });

  return (
    <ConfigItemCard
      title={chart.title || t("workspace_chart_untitled")}
      summary={`${t(TYPE_LABELS[type])} · ${t("workspace_chart_series_count", {
        count: chart.series.length,
      })}`}
      index={index}
      count={count}
      onMove={onMove}
      onRemove={onRemove}
      canRemove={count > 1}
      disabled={disabled}
      open={open}
      onOpenChange={onOpenChange}
    >
      <fieldset disabled={disabled} className="space-y-3">
        <div className="space-y-1.5">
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
        </div>
        <div className="space-y-1.5">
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
        </div>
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
                onSelect={(unit) => onChange({ ...chart, unit })}
                className="min-w-0 flex-1"
              />
              {chart.unit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("workspace_measurement_unit_clear")}
                  onClick={() => onChange(withField(chart, "unit", undefined))}
                >
                  <X />
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-precision`} className="text-xs font-medium">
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
        {type === "balance" && (
          <div className="space-y-1.5">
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
          </div>
        )}
      </fieldset>

      <section className="space-y-2" aria-label={t("workspace_chart_series")}>
        <p className="text-xs font-semibold tracking-wide text-soft-foreground uppercase">
          {t("workspace_chart_series")}
        </p>
        {chart.series.map((series, position) => (
          <div
            key={position}
            className="space-y-3 rounded-md border border-soft-border p-2.5"
          >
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
                    {roles.find((option) => option.role === series.role) &&
                      t(
                        roles.find((option) => option.role === series.role)!
                          .label,
                      )}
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
              onChange={(codes) => updateSeries(position, { ...series, codes })}
            />
            {type !== "balance" && (
              <MeasurementRangesEditor
                value={series.ranges ?? []}
                disabled={disabled}
                onChange={(ranges) =>
                  updateSeries(
                    position,
                    withField(
                      series,
                      "ranges",
                      ranges.length ? ranges : undefined,
                    ),
                  )
                }
              />
            )}
          </div>
        ))}
        <ValueSetSelect
          system="system-observation"
          placeholder={t("workspace_chart_add_series")}
          onSelect={(code: Code) =>
            onChange({ ...chart, series: [...chart.series, { codes: [code] }] })
          }
          disabled={disabled || chart.series.length >= MAX_SERIES}
          showCode
          className="w-full"
        />
      </section>
    </ConfigItemCard>
  );
}
