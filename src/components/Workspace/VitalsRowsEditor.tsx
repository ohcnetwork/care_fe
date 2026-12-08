import { useQuery } from "@tanstack/react-query";
import { Eraser, MoreHorizontal, RotateCcw, X } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

import { formatRange } from "@/components/Plots/plotAxis";
import { normalBand, toBands } from "@/components/Plots/referenceRange";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { plotsConfigQueryOptions } from "@/pages/Encounters/utils/plotsConfigQuery";
import {
  standardVitalRows,
  vitalRowsFromCodes,
} from "@/types/workspace/standardVitals";
import {
  isCodesDraft,
  isVitalsRowsDraft,
  VITALS_MAX_CODES,
  type VitalsRowConfig,
} from "@/types/workspace/widgetConfigSchemas";
import {
  seriesToVitalRow,
  vitalRowToConfig,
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

/** Sets a key, or removes it when the value is undefined or empty. */
function withField<K extends keyof VitalsRowConfig>(
  row: VitalsRowConfig,
  key: K,
  value: VitalsRowConfig[K] | undefined,
): VitalsRowConfig {
  const next = { ...row };
  if (value === undefined || value === "") delete next[key];
  else next[key] = value;
  return next;
}

// Preset keys join ids that may hold "/" with a character they cannot.
const KEY_SEPARATOR = "\n";

interface VitalsRowsEditorProps {
  config: Record<string, unknown>;
  disabled?: boolean;
  onChange: (config: Record<string, unknown>) => void;
}

/**
 * The rows of a vitals widget. A widget without rows of its own lists the
 * standard vital signs (or a row per saved code); the first change makes
 * them the widget's own.
 */
export function VitalsRowsEditor({
  config,
  disabled = false,
  onChange,
}: VitalsRowsEditorProps) {
  const { t } = useTranslation();
  const { data: plots, isLoading } = useQuery(plotsConfigQueryOptions);
  const openRows = useOpenItems();

  const own = isVitalsRowsDraft(config.rows) ? config.rows : undefined;
  const codes = isCodesDraft(config.codes) ? config.codes : undefined;

  const setRows = (next: VitalsRowConfig[]) => {
    const nextConfig: Record<string, unknown> = { ...config, rows: next };
    delete nextConfig.codes;
    onChange(nextConfig);
  };

  const reset = () => {
    const nextConfig: Record<string, unknown> = { ...config };
    delete nextConfig.rows;
    delete nextConfig.codes;
    openRows.reset();
    onChange(nextConfig);
  };

  // Rows or codes in a shape the editor cannot read (typed in the advanced
  // JSON) are fixed there; the draft and its errors stay as they are.
  if (
    (config.rows !== undefined && !own) ||
    (config.codes !== undefined && !codes)
  ) {
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium">
          {t("workspace_widget_vital_rows")}
        </p>
        <p className="rounded-lg border border-dashed border-border p-3 text-xs leading-5 text-soft-foreground">
          {t("workspace_widget_draft_unreadable")}
        </p>
      </div>
    );
  }

  const standard = !own && !codes;
  const rows =
    own ??
    (codes
      ? vitalRowsFromCodes(codes)
      : plots
        ? standardVitalRows(plots)
        : []
    ).map(vitalRowToConfig);
  const codeCount = rows.reduce((sum, row) => sum + row.codes.length, 0);
  const atLimit = codeCount >= VITALS_MAX_CODES;
  const addRow = (row: VitalsRowConfig) => {
    if (atLimit) return;
    // The new one opens, ready to name; the others close.
    openRows.reset();
    openRows.setOpen(rows.length, true);
    setRows([...rows, row]);
  };
  const presets = (plots ?? []).flatMap((plot) =>
    plot.groups.flatMap((group) =>
      group.series.map((series) => ({
        key: [plot.id, group.id, series.id].join(KEY_SEPARATOR),
        label:
          group.series.length > 1
            ? `${group.title} · ${series.label}`
            : group.title,
        group: plot.name,
      })),
    ),
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {t("workspace_widget_vital_rows")}
          </p>
          {standard && (
            <p className="text-xs text-soft-foreground">
              {t("workspace_vitals_following_standard")}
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
              aria-label={t("workspace_vitals_actions")}
              disabled={disabled}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem
              disabled={!rows.length}
              onSelect={() => {
                openRows.reset();
                setRows([]);
              }}
            >
              <Eraser className="size-4" />
              {t("workspace_vitals_remove_all")}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={standard} onSelect={reset}>
              <RotateCcw className="size-4" />
              {t("workspace_vitals_reset_standard")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {standard && isLoading ? (
        <div role="status" aria-label={t("loading")} className="space-y-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : !rows.length ? (
        <p className="rounded-lg border border-dashed border-border p-3 text-xs leading-5 text-soft-foreground">
          {t("workspace_vitals_empty")}
        </p>
      ) : (
        <ul className="space-y-2" aria-label={t("workspace_widget_vital_rows")}>
          {rows.map((row, index) => (
            <li key={index}>
              <RowCard
                row={row}
                index={index}
                count={rows.length}
                disabled={disabled}
                open={openRows.isOpen(index)}
                onOpenChange={(open) => openRows.setOpen(index, open)}
                onChange={(next) =>
                  setRows(
                    rows.map((item, position) =>
                      position === index ? next : item,
                    ),
                  )
                }
                onMove={(offset) => {
                  openRows.moved(index, offset);
                  setRows(moveItem(rows, index, offset));
                }}
                onRemove={() => {
                  openRows.removed(index);
                  setRows(rows.filter((_, position) => position !== index));
                }}
              />
            </li>
          ))}
        </ul>
      )}

      <MeasurementPicker
        label={t("workspace_vitals_row_add")}
        presets={presets}
        disabled={disabled || atLimit || (standard && isLoading)}
        onPreset={(key) => {
          const [plotId, groupId, seriesId] = key.split(KEY_SEPARATOR);
          const group = plots
            ?.find((plot) => plot.id === plotId)
            ?.groups.find((candidate) => candidate.id === groupId);
          const series = group?.series.find(
            (candidate) => candidate.id === seriesId,
          );
          if (group && series) addRow(seriesToVitalRow(series, group));
        }}
        onCode={(code) => addRow({ codes: [code] })}
      />
      {atLimit && (
        <p className="text-xs leading-5 text-soft-foreground">
          {t("workspace_vitals_picker_limit", { maximum: VITALS_MAX_CODES })}
        </p>
      )}
    </div>
  );
}

interface RowCardProps {
  row: VitalsRowConfig;
  index: number;
  count: number;
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (row: VitalsRowConfig) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}

function RowCard({
  row,
  index,
  count,
  disabled,
  open,
  onOpenChange,
  onChange,
  onMove,
  onRemove,
}: RowCardProps) {
  const { t } = useTranslation();
  const id = useId();
  const name =
    row.label || row.codes[0]?.display || t("workspace_chart_untitled");
  const unit = row.unit?.display || row.unit?.code || "";
  const normal = normalBand(
    toBands(summarySet(row.qualified_ranges)?.ranges ?? []),
  );
  return (
    <ConfigItemCard
      title={name}
      summary={
        normal
          ? t("workspace_range_normal_summary", {
              range: `${formatRange(normal, row.precision)} ${unit}`.trim(),
            })
          : unit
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
        <Label htmlFor={`${id}-label`} className="text-xs font-medium">
          {t("workspace_measurement_label")}
        </Label>
        <Input
          id={`${id}-label`}
          value={row.label ?? ""}
          placeholder={row.codes[0]?.display}
          onChange={(event) =>
            onChange(withField(row, "label", event.target.value))
          }
          className="h-8 text-sm shadow-none"
        />
      </fieldset>
      <QualifiedRangesEditor
        value={row.qualified_ranges ?? []}
        unit={unit}
        disabled={disabled}
        onChange={(sets) => onChange(withField(row, "qualified_ranges", sets))}
      />

      <ConfigMoreOptions>
        <MeasurementCodesField
          value={row.codes}
          disabled={disabled}
          onChange={(codes) => onChange({ ...row, codes })}
        />
        <fieldset disabled={disabled} className="grid grid-cols-2 gap-2">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={`${id}-unit`} className="text-xs font-medium">
              {t("workspace_measurement_unit")}
            </Label>
            <div className="flex items-center gap-1">
              <ValueSetSelect
                id={`${id}-unit`}
                system="system-ucum-units"
                value={row.unit ?? null}
                placeholder={t("workspace_measurement_unit_placeholder")}
                onSelect={(next) => onChange({ ...row, unit: next })}
                className="min-w-0 flex-1"
              />
              {row.unit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("workspace_measurement_unit_clear")}
                  onClick={() => onChange(withField(row, "unit", undefined))}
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
              value={row.precision}
              onChange={(precision) =>
                onChange(withField(row, "precision", precision))
              }
            />
          </div>
        </fieldset>
        <p className="text-xs leading-5 text-soft-foreground">
          {t("workspace_measurement_unit_hint")}
        </p>
      </ConfigMoreOptions>
    </ConfigItemCard>
  );
}
