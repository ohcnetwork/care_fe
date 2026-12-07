import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { DrawerBody } from "@/components/ui/drawer";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";

import { ComboboxQuantityInput } from "@/components/Common/ComboboxQuantityInput";
import {
  hasValidDose,
  isDoseRangeReversed,
  summarizeDose,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";

import {
  DosageQuantity,
  DoseRange,
  MedicationRequestDosageInstruction,
} from "@/types/emr/medicationRequest/medicationRequest";

import { MobileDrawerHeader } from "./MobileDrawerHeader";
import { MobilePickFooter } from "./MobilePickFooter";
import { MobileSegmentedButtons } from "./MobileSegmentedButtons";

type Mode = "single" | "range";

interface DraftRange {
  low?: DosageQuantity;
  high?: DosageQuantity;
}

function isCompleteRange(range: DraftRange): range is DoseRange {
  return !!(
    range.low?.value &&
    range.high?.value &&
    range.low.unit &&
    range.high.unit
  );
}

interface MobileDosePanelProps {
  dosageInstruction: MedicationRequestDosageInstruction;
  description: string;
  onChange: (updates: Partial<MedicationRequestDosageInstruction>) => void;
  onBack?: () => void;
  onDone: () => void;
  doneLabel: string;
  error?: React.ReactNode;
}

/**
 * The dose of one step: an amount with its unit, or a dose range (the
 * smallest and largest amount to give each time), as in the desktop grid.
 */
export function MobileDosePanel({
  dosageInstruction,
  description,
  onChange,
  onBack,
  onDone,
  doneLabel,
  error,
}: MobileDosePanelProps) {
  const { t } = useTranslation();
  const id = useId();
  const doseAndRate = dosageInstruction.dose_and_rate;
  const [mode, setMode] = useState<Mode>(
    doseAndRate?.dose_range ? "range" : "single",
  );
  // A range is written once both ends have an amount and a unit.
  const [range, setRange] = useState<DraftRange>(
    () =>
      doseAndRate?.dose_range ??
      (doseAndRate?.dose_quantity
        ? { low: doseAndRate.dose_quantity, high: doseAndRate.dose_quantity }
        : {}),
  );

  const updateRange = (next: DraftRange) => {
    setRange(next);
    if (isCompleteRange(next)) {
      onChange({
        dose_and_rate: { type: "ordered", dose_range: next },
      });
    }
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    if (next === "range" && isCompleteRange(range)) updateRange(range);
    if (next === "single" && doseAndRate?.dose_range) {
      // Keep the start dose as the single dose.
      onChange({
        dose_and_rate: {
          type: "ordered",
          dose_quantity: doseAndRate.dose_range.low,
          dose_range: undefined,
        },
      });
    }
  };

  const reversed = mode === "range" && isDoseRangeReversed(range);
  const valid =
    mode === "range"
      ? isCompleteRange(range) && hasValidDose(dosageInstruction) && !reversed
      : !doseAndRate?.dose_range && hasValidDose(dosageInstruction);
  const summary = valid ? summarizeDose(dosageInstruction) : "";

  return (
    <>
      <MobileDrawerHeader
        title={t("dosage")}
        description={description}
        onBack={onBack}
        backLabel={t("back")}
      />
      <DrawerBody className="flex flex-col gap-4 pt-0">
        <MobileSegmentedButtons<Mode>
          label={t("dosage")}
          value={mode}
          onChange={switchMode}
          options={[
            { value: "single", label: t("single_dose") },
            { value: "range", label: t("dose_range") },
          ]}
        />
        {mode === "single" ? (
          <Field>
            <FieldLabel htmlFor={`${id}-dose`}>{t("dose")}</FieldLabel>
            <ComboboxQuantityInput
              id={`${id}-dose`}
              aria-invalid={error ? true : undefined}
              quantity={doseAndRate?.dose_quantity}
              onChange={(value) =>
                onChange({
                  dose_and_rate: value
                    ? {
                        type: "ordered",
                        dose_quantity: value,
                        dose_range: undefined,
                      }
                    : undefined,
                })
              }
            />
          </Field>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">
              {t("dose_range_help")}
            </p>
            <Field>
              <FieldLabel htmlFor={`${id}-start`}>
                {t("minimum_dose")}
              </FieldLabel>
              <ComboboxQuantityInput
                id={`${id}-start`}
                quantity={range.low}
                onChange={(value) =>
                  value &&
                  updateRange({
                    low: value,
                    high: range.high
                      ? { ...range.high, unit: value.unit || range.high.unit }
                      : undefined,
                  })
                }
              />
            </Field>
            <Field data-invalid={reversed || undefined}>
              <FieldLabel htmlFor={`${id}-end`}>{t("maximum_dose")}</FieldLabel>
              <ComboboxQuantityInput
                id={`${id}-end`}
                aria-invalid={reversed || undefined}
                aria-describedby={reversed ? `${id}-reversed` : undefined}
                quantity={range.high}
                disabled={!range.low?.value}
                onChange={(value) =>
                  value &&
                  updateRange({
                    high: value,
                    low: range.low
                      ? { ...range.low, unit: value.unit || range.low.unit }
                      : undefined,
                  })
                }
              />
              {reversed && (
                <FieldError id={`${id}-reversed`}>
                  {t("dose_range_reversed")}
                </FieldError>
              )}
            </Field>
          </>
        )}
        {error}
      </DrawerBody>
      <MobilePickFooter
        status={summary}
        onDone={onDone}
        doneLabel={doneLabel}
        doneDisabled={!valid}
      />
    </>
  );
}
