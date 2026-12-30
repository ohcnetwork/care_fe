import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import type { VitalsRowConfig } from "@/types/workspace/widgetConfigSchemas";

import { ConfigNumberInput } from "./ConfigNumberInput";

export type MeasurementRange = NonNullable<
  VitalsRowConfig["qualified_ranges"]
>[number]["ranges"][number];

const INTERPRETATION_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation";

/** FHIR ObservationInterpretation codes, low to high. */
const FLAGS = [
  { code: "LL", label: "plot_flag_critical_low" },
  { code: "L", label: "plot_flag_low" },
  { code: "N", label: "plot_legend_normal" },
  { code: "H", label: "plot_flag_high" },
  { code: "HH", label: "plot_flag_critical_high" },
  { code: "A", label: "plot_flag_abnormal" },
] as const;
type FlagCode = (typeof FLAGS)[number]["code"];

const MAX_RANGES = 10;

/** Leaves out a bound that was cleared. */
function withBounds(range: MeasurementRange): MeasurementRange {
  const next = { ...range };
  if (next.min === undefined) delete next.min;
  if (next.max === undefined) delete next.max;
  return next;
}

interface MeasurementRangesEditorProps {
  value: MeasurementRange[];
  onChange: (ranges: MeasurementRange[]) => void;
  disabled?: boolean;
}

/**
 * Reference range bands: what a reading means between two bounds. Bounds are
 * inclusive and the first band that holds a value wins, so listing bands low
 * to high with shared bounds (≤ 90, 90–110) leaves no gaps.
 */
export function MeasurementRangesEditor({
  value,
  onChange,
  disabled = false,
}: MeasurementRangesEditorProps) {
  const { t } = useTranslation();

  const interpretation = (code: FlagCode) => {
    const display = t(FLAGS.find((flag) => flag.code === code)!.label);
    return {
      display,
      ...(code === "N" ? {} : { highlight: true }),
      code: { system: INTERPRETATION_SYSTEM, code, display },
    };
  };
  const flagOf = (range: MeasurementRange): string =>
    range.interpretation.code?.code ??
    (range.interpretation.highlight ? "A" : "N");
  const update = (index: number, next: Partial<MeasurementRange>) =>
    onChange(
      value.map((range, position) =>
        position === index ? withBounds({ ...range, ...next }) : range,
      ),
    );

  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="text-xs font-medium">
        {t("workspace_measurement_ranges")}
      </legend>
      {value.map((range, index) => {
        const missing = range.min === undefined && range.max === undefined;
        const reversed =
          range.min !== undefined &&
          range.max !== undefined &&
          range.min > range.max;
        return (
          <div key={index} className="space-y-1">
            <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_auto] items-center gap-1.5">
              <Select
                value={flagOf(range)}
                onValueChange={(code) =>
                  update(index, {
                    interpretation: interpretation(code as FlagCode),
                  })
                }
              >
                <SelectTrigger
                  size="sm"
                  aria-label={t("workspace_measurement_range_flag", {
                    number: index + 1,
                  })}
                  className="h-8 w-full"
                >
                  <SelectValue>
                    {(code: string) => {
                      const flag = FLAGS.find((item) => item.code === code);
                      return flag
                        ? t(flag.label)
                        : range.interpretation.display;
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {FLAGS.map((flag) => (
                    <SelectItem key={flag.code} value={flag.code}>
                      {t(flag.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <ConfigNumberInput
                value={range.min}
                onChange={(min) => update(index, { min })}
                label={t("workspace_measurement_range_min", {
                  number: index + 1,
                })}
                placeholder={t("workspace_measurement_range_min_short")}
                disabled={disabled}
              />
              <ConfigNumberInput
                value={range.max}
                onChange={(max) => update(index, { max })}
                label={t("workspace_measurement_range_max", {
                  number: index + 1,
                })}
                placeholder={t("workspace_measurement_range_max_short")}
                disabled={disabled}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("workspace_measurement_range_remove", {
                  number: index + 1,
                })}
                onClick={() =>
                  onChange(value.filter((_, position) => position !== index))
                }
              >
                <X />
              </Button>
            </div>
            {(missing || reversed) && (
              <p className="text-xs text-destructive">
                {missing
                  ? t("workspace_measurement_range_missing")
                  : t("min_less_max_error")}
              </p>
            )}
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={disabled || value.length >= MAX_RANGES}
        onClick={() =>
          onChange([...value, { interpretation: interpretation("N") }])
        }
      >
        <Plus aria-hidden="true" />
        {t("workspace_measurement_range_add")}
      </Button>
      <p className="text-xs leading-5 text-soft-foreground">
        {t("workspace_measurement_ranges_hint")}
      </p>
    </fieldset>
  );
}
