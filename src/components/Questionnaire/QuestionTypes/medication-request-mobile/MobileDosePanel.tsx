import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { DrawerBody } from "@/components/ui/drawer";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { MedicationDoseInput } from "@/components/Questionnaire/QuestionTypes/MedicationDoseInput";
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
 * The unit at the end of each field opens the unit list at any time.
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

  const single = doseAndRate?.dose_quantity;

  const setSingle = (value: DosageQuantity) =>
    onChange({
      dose_and_rate: {
        type: "ordered",
        dose_quantity: value,
        dose_range: undefined,
      },
    });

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
        <Tabs value={mode} onValueChange={(next) => switchMode(next as Mode)}>
          <TabsList className="w-full">
            <TabsTrigger value="single">{t("single_dose")}</TabsTrigger>
            <TabsTrigger value="range">{t("dose_range")}</TabsTrigger>
          </TabsList>
          <TabsContent value="single" className="pt-2">
            <Field>
              <FieldLabel htmlFor={`${id}-dose`}>{t("dose")}</FieldLabel>
              <MedicationDoseInput
                id={`${id}-dose`}
                aria-invalid={error ? true : undefined}
                quantity={single}
                onChange={setSingle}
              />
            </Field>
          </TabsContent>
          <TabsContent value="range" className="flex flex-col gap-4 pt-2">
            <p className="text-muted-foreground text-sm">
              {t("dose_range_help")}
            </p>
            <Field>
              <FieldLabel htmlFor={`${id}-start`}>
                {t("minimum_dose")}
              </FieldLabel>
              <MedicationDoseInput
                id={`${id}-start`}
                quantity={range.low}
                onChange={(value) =>
                  updateRange({
                    low: value,
                    high: range.high
                      ? { ...range.high, unit: value.unit }
                      : undefined,
                  })
                }
              />
            </Field>
            <Field data-invalid={reversed || undefined}>
              <FieldLabel htmlFor={`${id}-end`}>{t("maximum_dose")}</FieldLabel>
              <MedicationDoseInput
                id={`${id}-end`}
                aria-invalid={reversed || undefined}
                aria-describedby={reversed ? `${id}-reversed` : undefined}
                quantity={range.high}
                disabled={!range.low?.value}
                onChange={(value) =>
                  updateRange({
                    high: value,
                    low: range.low
                      ? { ...range.low, unit: value.unit }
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
          </TabsContent>
        </Tabs>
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
