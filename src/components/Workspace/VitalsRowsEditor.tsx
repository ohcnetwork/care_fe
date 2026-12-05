import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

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

import { ConfigItemCard, moveItem, useOpenItems } from "./ConfigItemCard";
import { ConfigNumberInput } from "./ConfigNumberInput";
import { MeasurementCodesField } from "./MeasurementCodesField";
import { MeasurementRangesEditor } from "./MeasurementRangesEditor";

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

interface VitalsRowsEditorProps {
  config: Record<string, unknown>;
  disabled?: boolean;
  onChange: (config: Record<string, unknown>) => void;
}

/**
 * The rows of a vitals widget, defined in the widget itself: what each row
 * reads, its unit and decimal places, and the ranges that flag its readings.
 * A widget saved with codes, or with none (the standard vital signs), shows
 * those rows until it is customised, which copies them into the widget.
 */
export function VitalsRowsEditor({
  config,
  disabled = false,
  onChange,
}: VitalsRowsEditorProps) {
  const { t } = useTranslation();
  const id = useId();
  const { data: plots } = useQuery(plotsConfigQueryOptions);
  const openRows = useOpenItems();

  const rows = isVitalsRowsDraft(config.rows) ? config.rows : undefined;
  const codes = isCodesDraft(config.codes) ? config.codes : undefined;

  const setRows = (next: VitalsRowConfig[]) => {
    const nextConfig: Record<string, unknown> = { ...config, rows: next };
    delete nextConfig.codes;
    onChange(nextConfig);
  };

  // Rows or codes in a shape the editor cannot read (typed in the advanced
  // JSON) are fixed there; the draft and its errors stay as they are.
  if (
    (config.rows !== undefined && !rows) ||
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

  if (!rows) {
    const current = codes
      ? vitalRowsFromCodes(codes)
      : plots
        ? standardVitalRows(plots)
        : [];
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium">
          {t("workspace_widget_vital_rows")}
        </p>
        <div className="space-y-3 rounded-lg border border-dashed border-border p-3">
          <p className="text-xs leading-5 text-soft-foreground">
            {codes
              ? t("workspace_vitals_rows_from_codes")
              : t("workspace_vitals_rows_standard")}
          </p>
          {current.length > 0 && (
            <p className="text-xs leading-5 text-foreground">
              {current.map((row) => row.label || row.code.display).join(", ")}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || !current.length}
            onClick={() => setRows(current.map(vitalRowToConfig))}
          >
            {t("workspace_vitals_rows_customise")}
          </Button>
        </div>
      </div>
    );
  }

  const codeCount = rows.reduce((sum, row) => sum + row.codes.length, 0);
  const atLimit = codeCount >= VITALS_MAX_CODES;
  const addRow = (row: VitalsRowConfig) => {
    if (atLimit) return;
    openRows.setOpen(rows.length, true);
    setRows([...rows, row]);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium">
          {t("workspace_widget_vital_rows")}
        </p>
        <span className="text-xs text-soft-foreground">
          {t("workspace_vitals_codes_used", {
            count: codeCount,
            maximum: VITALS_MAX_CODES,
          })}
        </span>
      </div>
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

      <div className="space-y-2 rounded-lg bg-muted/40 p-3">
        <Label htmlFor={`${id}-add`} className="text-xs font-medium">
          {t("workspace_vitals_row_add")}
        </Label>
        <ValueSetSelect
          id={`${id}-add`}
          system="system-observation"
          placeholder={t("workspace_vitals_row_add_placeholder")}
          onSelect={(code: Code) => addRow({ codes: [code] })}
          disabled={disabled || atLimit}
          showCode
          className="w-full"
        />
        <Select
          value={null}
          disabled={disabled || atLimit || !plots?.length}
          onValueChange={(key) => {
            const [plotId, groupId, seriesId] = String(key).split("\n");
            const group = plots
              ?.find((plot) => plot.id === plotId)
              ?.groups.find((candidate) => candidate.id === groupId);
            const series = group?.series.find(
              (candidate) => candidate.id === seriesId,
            );
            if (group && series) addRow(seriesToVitalRow(series, group));
          }}
        >
          <SelectTrigger
            className="w-full"
            aria-label={t("workspace_vitals_row_add_preset")}
          >
            <SelectValue placeholder={t("workspace_vitals_row_add_preset")} />
          </SelectTrigger>
          <SelectContent>
            {plots?.map((plot) => (
              <SelectGroup key={plot.id}>
                <SelectLabel>{plot.name}</SelectLabel>
                {plot.groups.flatMap((group) =>
                  group.series.map((series) => (
                    <SelectItem
                      key={`${plot.id}\n${group.id}\n${series.id}`}
                      value={`${plot.id}\n${group.id}\n${series.id}`}
                    >
                      {group.series.length > 1
                        ? `${group.title} · ${series.label}`
                        : group.title}
                    </SelectItem>
                  )),
                )}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        {atLimit && (
          <p className="text-xs leading-5 text-soft-foreground">
            {t("workspace_vitals_picker_limit", { maximum: VITALS_MAX_CODES })}
          </p>
        )}
      </div>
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
  return (
    <ConfigItemCard
      title={name}
      summary={[
        row.unit?.display,
        t("workspace_measurement_range_count", {
          count: row.ranges?.length ?? 0,
        }),
      ]
        .filter(Boolean)
        .join(" · ")}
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
        </div>
        <MeasurementCodesField
          value={row.codes}
          disabled={disabled}
          onChange={(codes) => onChange({ ...row, codes })}
        />
        <div className="grid grid-cols-2 gap-2">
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
                onSelect={(unit) => onChange({ ...row, unit })}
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
        </div>
        <p className="text-xs leading-5 text-soft-foreground">
          {t("workspace_measurement_unit_hint")}
        </p>
      </fieldset>
      <MeasurementRangesEditor
        value={row.ranges ?? []}
        disabled={disabled}
        onChange={(ranges) =>
          onChange(withField(row, "ranges", ranges.length ? ranges : undefined))
        }
      />
    </ConfigItemCard>
  );
}
