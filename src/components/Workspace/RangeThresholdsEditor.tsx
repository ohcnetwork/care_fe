import type { TFunction } from "i18next";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Label } from "@/components/ui/label";

import { toBands } from "@/components/Plots/referenceRange";

import { ConfigNumberInput } from "./ConfigNumberInput";
import {
  type MeasurementRange,
  MeasurementRangesEditor,
} from "./MeasurementRangesEditor";

const INTERPRETATION_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation";

/**
 * Ranges as the limits clinicians think in: a normal range, and where a
 * reading becomes critical. Low and high are what lies between the two.
 */
export interface RangeThresholds {
  criticalBelow?: number;
  normalFrom?: number;
  normalTo?: number;
  criticalAbove?: number;
}

type Kind = "LL" | "L" | "N" | "H" | "HH";

/**
 * The limits of ranges that are a normal band with low, high and critical
 * bands next to it, as in plots.json; undefined for other shapes, which
 * keep the full list of ranges.
 */
export function toThresholds(
  ranges: MeasurementRange[],
): RangeThresholds | undefined {
  if (!ranges.length) return {};
  const bands = toBands(ranges);
  if (bands.length !== ranges.length) return undefined;
  const byKind = new Map<Kind, (typeof bands)[number]>();
  for (const band of bands) {
    const kind: Kind | undefined =
      band.severity === "normal"
        ? "N"
        : band.direction === "low"
          ? band.severity === "critical"
            ? "LL"
            : "L"
          : band.direction === "high"
            ? band.severity === "critical"
              ? "HH"
              : "H"
            : undefined;
    if (!kind || byKind.has(kind)) return undefined;
    byKind.set(kind, band);
  }
  const normal = byKind.get("N");
  if (!normal) return undefined;
  const low = byKind.get("L");
  const high = byKind.get("H");
  const criticalLow = byKind.get("LL");
  const criticalHigh = byKind.get("HH");
  const touches = (a?: number, b?: number) => a === b;
  // Each band must start where the one inside it ends, without gaps.
  const fits =
    criticalLow?.min === undefined &&
    criticalHigh?.max === undefined &&
    (!low ||
      (touches(low.max, normal.min) && touches(low.min, criticalLow?.max))) &&
    (!high ||
      (touches(high.min, normal.max) &&
        touches(high.max, criticalHigh?.min))) &&
    (low || !criticalLow || touches(criticalLow.max, normal.min)) &&
    (high || !criticalHigh || touches(criticalHigh.min, normal.max));
  if (!fits) return undefined;
  return {
    criticalBelow: criticalLow?.max,
    normalFrom: normal.min,
    normalTo: normal.max,
    criticalAbove: criticalHigh?.min,
  };
}

/**
 * The ranges for limits, lowest first. The first range that holds a reading
 * wins, so each range holds its upper limit, as in plots.json and NEWS2: a
 * pulse of 40 is critical, 50 low, 90 normal and 130 high.
 */
export function fromThresholds(
  { criticalBelow, normalFrom, normalTo, criticalAbove }: RangeThresholds,
  t: TFunction,
): MeasurementRange[] {
  const band = (
    code: Kind,
    label: string,
    min?: number,
    max?: number,
  ): MeasurementRange => {
    const display = t(label);
    return {
      ...(min === undefined ? {} : { min }),
      ...(max === undefined ? {} : { max }),
      interpretation: {
        display,
        ...(code === "N" ? {} : { highlight: true }),
        code: { system: INTERPRETATION_SYSTEM, code, display },
      },
    };
  };
  const ranges: MeasurementRange[] = [];
  const from = normalFrom ?? criticalBelow;
  const to = normalTo ?? criticalAbove;
  if (criticalBelow !== undefined) {
    ranges.push(band("LL", "plot_flag_critical_low", undefined, criticalBelow));
  }
  // A band between two equal limits holds nothing. Limits out of order still
  // make their bands, so the form keeps them while the error is fixed.
  if (normalFrom !== undefined && criticalBelow !== normalFrom) {
    ranges.push(band("L", "plot_flag_low", criticalBelow, normalFrom));
  }
  if (from !== undefined || to !== undefined) {
    ranges.push(band("N", "plot_legend_normal", from, to));
  }
  if (normalTo !== undefined && normalTo !== criticalAbove) {
    ranges.push(band("H", "plot_flag_high", normalTo, criticalAbove));
  }
  if (criticalAbove !== undefined) {
    ranges.push(
      band("HH", "plot_flag_critical_high", criticalAbove, undefined),
    );
  }
  return ranges;
}

/** Whether each limit is above the one before it. */
function inOrder(limits: RangeThresholds) {
  const values = [
    limits.criticalBelow,
    limits.normalFrom,
    limits.normalTo,
    limits.criticalAbove,
  ].filter((value) => value !== undefined);
  return values.every(
    (value, index) => index === 0 || values[index - 1] <= value,
  );
}

interface RangeThresholdsEditorProps {
  value: MeasurementRange[];
  onChange: (ranges: MeasurementRange[]) => void;
  /** Shown beside the limits, such as "/min". */
  unit?: string;
  disabled?: boolean;
}

/**
 * What a reading means, as a normal range and critical limits. Ranges of
 * another shape (from an import, or typed in the advanced settings) are
 * edited as the list of ranges they are.
 */
export function RangeThresholdsEditor({
  value,
  onChange,
  unit,
  disabled = false,
}: RangeThresholdsEditorProps) {
  const { t } = useTranslation();
  const id = useId();
  const limits = toThresholds(value);
  if (!limits) {
    return (
      <MeasurementRangesEditor
        value={value}
        onChange={onChange}
        disabled={disabled}
      />
    );
  }
  const set = (key: keyof RangeThresholds, next?: number) =>
    onChange(fromThresholds({ ...limits, [key]: next }, t));
  const suffix = unit ? (
    <span className="shrink-0 text-xs text-soft-foreground">{unit}</span>
  ) : null;

  return (
    <fieldset disabled={disabled} className="space-y-3">
      <legend className="sr-only">{t("workspace_measurement_ranges")}</legend>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-from`} className="text-xs font-medium">
          {t("workspace_range_normal")}
        </Label>
        <div className="flex items-center gap-2">
          <ConfigNumberInput
            id={`${id}-from`}
            label={t("workspace_range_normal_from")}
            placeholder={t("workspace_measurement_range_min_short")}
            value={limits.normalFrom}
            onChange={(next) => set("normalFrom", next)}
            disabled={disabled}
          />
          <span aria-hidden="true" className="text-soft-foreground">
            –
          </span>
          <ConfigNumberInput
            label={t("workspace_range_normal_to")}
            placeholder={t("workspace_measurement_range_max_short")}
            value={limits.normalTo}
            onChange={(next) => set("normalTo", next)}
            disabled={disabled}
          />
          {suffix}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-below`} className="text-xs font-medium">
            {t("workspace_range_critical_below")}
          </Label>
          <ConfigNumberInput
            id={`${id}-below`}
            label={t("workspace_range_critical_below")}
            value={limits.criticalBelow}
            onChange={(next) => set("criticalBelow", next)}
            disabled={disabled}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-above`} className="text-xs font-medium">
            {t("workspace_range_critical_above")}
          </Label>
          <ConfigNumberInput
            id={`${id}-above`}
            label={t("workspace_range_critical_above")}
            value={limits.criticalAbove}
            onChange={(next) => set("criticalAbove", next)}
            disabled={disabled}
          />
        </div>
      </div>
      {!inOrder(limits) && (
        <p className="text-xs text-destructive">
          {t("workspace_range_out_of_order")}
        </p>
      )}
    </fieldset>
  );
}
