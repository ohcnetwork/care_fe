import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import { ComboboxQuantityInput } from "@/components/Common/ComboboxQuantityInput";
import {
  isDoseRangeReversed,
  summarizeDose,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";

import {
  DosageQuantity,
  DoseRange,
  MedicationRequestDosageInstruction,
} from "@/types/emr/medicationRequest/medicationRequest";

interface DesktopDoseCellProps {
  id: string;
  label: string;
  dosageInstruction: MedicationRequestDosageInstruction;
  disabled?: boolean;
  invalid?: boolean;
  /** Whether the range editor is open (it also opens on "Use dose range"). */
  rangeOpen: boolean;
  onRangeOpenChange: (open: boolean) => void;
  onChange: (updates: Partial<MedicationRequestDosageInstruction>) => void;
}

/** The range editor: the smallest and largest dose, saved together. */
function DoseRangeEditor({
  id,
  range,
  disabled,
  onSave,
  onClear,
}: {
  id: string;
  range: DoseRange;
  disabled?: boolean;
  onSave: (range: DoseRange) => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<DoseRange>(range);
  const complete =
    !!draft.low?.value &&
    !!draft.high?.value &&
    !!draft.low?.unit &&
    !!draft.high?.unit;
  const reversed = isDoseRangeReversed(draft);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">{t("dose_range")}</p>
        <p className="text-muted-foreground text-sm">{t("dose_range_help")}</p>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-start`}>{t("minimum_dose")}</FieldLabel>
        <ComboboxQuantityInput
          id={`${id}-start`}
          quantity={draft.low}
          disabled={disabled}
          onChange={(value) =>
            value &&
            setDraft((previous) => ({
              low: value as DosageQuantity,
              high: {
                ...previous.high,
                unit: value.unit || previous.high?.unit,
              } as DosageQuantity,
            }))
          }
        />
      </Field>
      <Field data-invalid={reversed || undefined}>
        <FieldLabel htmlFor={`${id}-end`}>{t("maximum_dose")}</FieldLabel>
        <ComboboxQuantityInput
          id={`${id}-end`}
          aria-invalid={reversed || undefined}
          aria-describedby={reversed ? `${id}-reversed` : undefined}
          quantity={draft.high}
          disabled={disabled || !draft.low?.value}
          onChange={(value) =>
            value &&
            setDraft((previous) => ({
              high: value as DosageQuantity,
              low: {
                ...previous.low,
                unit: value.unit || previous.low?.unit,
              } as DosageQuantity,
            }))
          }
        />
        {reversed && (
          <FieldError id={`${id}-reversed`}>
            {t("dose_range_reversed")}
          </FieldError>
        )}
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClear}>
          {t("clear")}
        </Button>
        <Button
          type="button"
          disabled={disabled || !complete || reversed}
          onClick={() => onSave(draft)}
        >
          {t("save")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The dose of one dose line: an amount with its unit, or a start and end dose
 * (how much to give each time, e.g. 1–2 tablets), which opens in a popover.
 */
export function DesktopDoseCell({
  id,
  label,
  dosageInstruction,
  disabled,
  invalid,
  rangeOpen,
  onRangeOpenChange,
  onChange,
}: DesktopDoseCellProps) {
  const { t } = useTranslation();
  const doseAndRate = dosageInstruction.dose_and_rate;
  const range = doseAndRate?.dose_range;

  if (!range) {
    return (
      <ComboboxQuantityInput
        id={id}
        aria-label={label}
        aria-invalid={invalid || undefined}
        quantity={doseAndRate?.dose_quantity}
        disabled={disabled}
        onChange={(value) =>
          onChange({
            dose_and_rate: value
              ? {
                  type: "ordered",
                  dose_quantity: value as DosageQuantity,
                  dose_range: undefined,
                }
              : undefined,
          })
        }
      />
    );
  }

  return (
    <Popover open={rangeOpen} onOpenChange={onRangeOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          id={id}
          variant="outline"
          aria-label={`${label}: ${summarizeDose(dosageInstruction) || t("configure_dose_range")}`}
          aria-invalid={invalid || undefined}
          disabled={disabled}
          className="w-full min-w-0 justify-start font-normal"
        >
          <span className="truncate tabular-nums">
            {summarizeDose(dosageInstruction) || t("configure_dose_range")}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <DoseRangeEditor
          id={id}
          range={range}
          disabled={disabled}
          onSave={(next) => {
            onChange({
              dose_and_rate: { type: "ordered", dose_range: next },
            });
            onRangeOpenChange(false);
          }}
          onClear={() => {
            onChange({ dose_and_rate: undefined });
            onRangeOpenChange(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
