import { cn } from "@/lib/utils";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { DrawerBody } from "@/components/ui/drawer";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { drawerList } from "@/components/ui/popover-list-styles";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { MedicationDoseInput } from "@/components/Questionnaire/QuestionTypes/MedicationDoseInput";
import {
  hasValidDose,
  isDoseRangeReversed,
  summarizeDose,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";

import {
  DOSAGE_UNITS_CODES,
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
  // A range is written once both ends have an amount and a unit. As on
  // desktop, the dose starts it as the minimum and the maximum is left to
  // type: a maximum filled in too would write a range on just opening the tab.
  const [range, setRange] = useState<DraftRange>(
    () =>
      doseAndRate?.dose_range ??
      (doseAndRate?.dose_quantity ? { low: doseAndRate.dose_quantity } : {}),
  );

  const updateRange = (next: DraftRange) => {
    setRange(next);
    // A reversed range stays a draft: the form keeps its last valid dose.
    if (isCompleteRange(next) && !isDoseRangeReversed(next)) {
      onChange({
        dose_and_rate: { type: "ordered", dose_range: next },
      });
    }
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    if (next === "range" && isCompleteRange(range)) updateRange(range);
    if (next === "single" && doseAndRate?.dose_range) {
      // Keep the start dose as the single dose: the minimum as last typed,
      // which a range not written yet holds only in the draft.
      onChange({
        dose_and_rate: {
          type: "ordered",
          dose_quantity: range.low?.value
            ? range.low
            : doseAndRate.dose_range.low,
          dose_range: undefined,
        },
      });
    }
  };

  const single = doseAndRate?.dose_quantity;

  const setSingle = (value: DosageQuantity) => {
    // A single dose replaces the range draft, so Dose range starts from it.
    setRange({ low: value });
    onChange({
      dose_and_rate: {
        type: "ordered",
        dose_quantity: value,
        dose_range: undefined,
      },
    });
  };

  /** Puts the cursor at the end of a field once its tab shows. */
  const focusEnd = (fieldId: string) =>
    requestAnimationFrame(() => {
      const field = document.getElementById(fieldId);
      if (!(field instanceof HTMLInputElement)) return;
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    });

  /**
   * "10-12" typed as the single dose is a range, as on desktop: the range
   * tab, 10 its minimum, and the maximum goes on from what follows the dash.
   */
  const rangeTyped = (low: string, high: string) => {
    const unit = single?.unit ?? range.low?.unit ?? DOSAGE_UNITS_CODES[0];
    setMode("range");
    updateRange({ low: { value: low, unit }, high: { value: high, unit } });
    focusEnd(`${id}-end`);
  };

  /** Backspace in the empty maximum, as deleting the dash: one amount. */
  const backToSingle = () => {
    switchMode("single");
    if (!doseAndRate?.dose_range && range.low?.value) setSingle(range.low);
    focusEnd(`${id}-dose`);
  };

  const reversed = mode === "range" && isDoseRangeReversed(range);
  // The range tab as it opened from the single dose, nothing typed: the
  // single dose the form holds is what Done keeps, as on desktop.
  const untouchedRange =
    !range.high?.value &&
    range.low?.value === single?.value &&
    range.low?.unit?.code === single?.unit?.code;
  const valid =
    mode === "range" && !untouchedRange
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
      {/* As the list drawers: fields 8px from the drawer's edges, their
          labels 16px in, in line with the title. */}
      <DrawerBody className={cn(drawerList, "flex flex-col gap-4 pt-0")}>
        <Tabs value={mode} onValueChange={(next) => switchMode(next as Mode)}>
          <TabsList className="w-full">
            <TabsTrigger value="single">{t("single_dose")}</TabsTrigger>
            <TabsTrigger value="range">{t("dose_range")}</TabsTrigger>
          </TabsList>
          <TabsContent value="single" className="pt-2">
            <Field>
              <FieldLabel htmlFor={`${id}-dose`} className="px-2">
                {t("dose")}
              </FieldLabel>
              <MedicationDoseInput
                id={`${id}-dose`}
                aria-invalid={error ? true : undefined}
                quantity={single}
                onChange={setSingle}
                onRangeTyped={rangeTyped}
              />
            </Field>
          </TabsContent>
          <TabsContent value="range" className="flex flex-col gap-4 pt-2">
            <p className="text-muted-foreground px-2 text-sm">
              {t("dose_range_help")}
            </p>
            <Field>
              <FieldLabel htmlFor={`${id}-start`} className="px-2">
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
              <FieldLabel htmlFor={`${id}-end`} className="px-2">
                {t("maximum_dose")}
              </FieldLabel>
              <MedicationDoseInput
                id={`${id}-end`}
                aria-invalid={reversed || undefined}
                aria-describedby={reversed ? `${id}-reversed` : undefined}
                quantity={range.high}
                disabled={!range.low?.value}
                onBackspaceEmpty={backToSingle}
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
                <FieldError id={`${id}-reversed`} className="px-2">
                  {t("dose_range_reversed")}
                </FieldError>
              )}
            </Field>
          </TabsContent>
        </Tabs>
        {error && <div className="px-2">{error}</div>}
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
