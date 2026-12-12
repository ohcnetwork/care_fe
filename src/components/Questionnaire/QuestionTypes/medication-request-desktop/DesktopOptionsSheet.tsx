import { ChevronDown, ChevronUp } from "lucide-react";
import { RefObject, useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { DatePickerSingle } from "@/components/ui/date-picker-single";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import UserSelector from "@/components/Common/UserSelector";
import { formatDuration, formatFrequency } from "@/components/Medicine/utils";
import {
  authoredOnForDay,
  authoredOnInputCopy,
  authoredOnPresets,
} from "@/components/Questionnaire/QuestionTypes/authoredOn";
import { summarizeDose } from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import {
  displayMedicationName,
  MEDICATION_REQUEST_INTENT,
  MedicationRequestCreate,
  MedicationRequestDosageInstruction,
  MedicationRequestIntent,
} from "@/types/emr/medicationRequest/medicationRequest";

export interface OptionsTarget {
  index: number;
  step: number;
}

const ADMINISTRATION = [
  { field: "route", system: "system-route", search: "select_route" },
  { field: "site", system: "system-body-site", search: "select_site" },
  {
    field: "method",
    system: "system-administration-method",
    search: "select_method",
  },
] as const;

interface DesktopOptionsSheetProps {
  medications: MedicationRequestCreate[];
  target: OptionsTarget | null;
  onTargetChange: (target: OptionsTarget | null) => void;
  disabled?: boolean;
  facilityId?: string;
  isInactive: (medication: MedicationRequestCreate) => boolean;
  onUpdate: (index: number, updates: Partial<MedicationRequestCreate>) => void;
  /** Where the focus goes back to when the sheet closes. */
  returnFocusRef: RefObject<HTMLElement | null>;
}

/**
 * The fields a prescription rarely needs, for one dose line at a time: route,
 * site and method, then the medicine's intent, date and requester. It stays
 * open beside the grid while moving from one medicine to the next.
 */
export function DesktopOptionsSheet({
  medications,
  target,
  onTargetChange,
  disabled,
  facilityId,
  isInactive,
  onUpdate,
  returnFocusRef,
}: DesktopOptionsSheetProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const medication = target ? medications[target.index] : undefined;
  const step = target?.step ?? 0;
  const instruction = medication?.dosage_instruction[step];
  const locked =
    !medication || !!medication.id || !!disabled || isInactive(medication);

  /** A dose line's dose, frequency and duration: "1 tablet · 1-0-1 · 5 days". */
  const stepSummary = (entry: MedicationRequestDosageInstruction) =>
    [summarizeDose(entry), formatFrequency(entry), formatDuration(entry)]
      .filter(Boolean)
      .join(" · ");

  const updateStep = (updates: Partial<MedicationRequestDosageInstruction>) => {
    if (!medication || !target) return;
    onUpdate(target.index, {
      dosage_instruction: medication.dosage_instruction.map((entry, i) =>
        i === step ? { ...entry, ...updates } : entry,
      ),
    });
  };

  const go = (offset: number) => {
    if (!target) return;
    const next = target.index + offset;
    if (medications[next]) onTargetChange({ index: next, step: 0 });
  };

  return (
    <Sheet
      modal={false}
      open={!!medication && !!instruction}
      onOpenChange={(open) => !open && onTargetChange(null)}
    >
      <SheetContent
        side="right"
        size="md"
        overlay={false}
        finalFocus={returnFocusRef}
      >
        <SheetHeader>
          <div className="flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("previous_medication")}
                  disabled={!target || target.index <= 0}
                  onClick={() => go(-1)}
                >
                  <ChevronUp aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("previous_medication")}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("next_medication")}
                  disabled={!target || target.index >= medications.length - 1}
                  onClick={() => go(1)}
                >
                  <ChevronDown aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("next_medication")}</TooltipContent>
            </Tooltip>
            <span
              role="status"
              className="text-muted-foreground text-sm tabular-nums"
            >
              {target &&
                t("medication_x_of_y", {
                  current: target.index + 1,
                  total: medications.length,
                })}
            </span>
          </div>
        </SheetHeader>
        {medication && instruction && target && (
          <>
            <SheetBody>
              <div
                className="mb-5 flex min-w-0 flex-col gap-1"
                aria-live="polite"
                aria-atomic="true"
              >
                <SheetDescription>{t("more_options")}</SheetDescription>
                <SheetTitle className="wrap-break-word">
                  {displayMedicationName(medication)}
                </SheetTitle>
              </div>
              <FieldGroup>
                {medication.dosage_instruction.length > 1 && (
                  // Which dose line the fields below are for.
                  <Field>
                    <FieldLabel htmlFor={`${id}-step`}>{t("dose")}</FieldLabel>
                    <Select
                      value={String(step)}
                      onValueChange={(value: string) =>
                        onTargetChange({
                          index: target.index,
                          step: Number(value),
                        })
                      }
                    >
                      <SelectTrigger
                        id={`${id}-step`}
                        className="w-full overflow-hidden py-0 pl-0"
                      >
                        <SelectValue className="self-stretch">
                          {(value: string) => (
                            <>
                              <span className="bg-soft-background flex shrink-0 items-center self-stretch border-e px-3 font-medium">
                                {t("dosage_step_number", {
                                  number: Number(value) + 1,
                                })}
                              </span>
                              <span className="truncate ps-1.5">
                                {stepSummary(
                                  medication.dosage_instruction[Number(value)],
                                ) || (
                                  <span className="text-muted-foreground">
                                    {t("no_dose")}
                                  </span>
                                )}
                              </span>
                            </>
                          )}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {medication.dosage_instruction.map((entry, at) => (
                          // One line, as the field shows it: the dose's
                          // number, then what it is.
                          <SelectItem key={at} value={String(at)}>
                            <span className="shrink-0">
                              {t("dosage_step_number_label", {
                                number: at + 1,
                              })}
                            </span>
                            <span className="text-muted-foreground">
                              {stepSummary(entry) || t("no_dose")}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                {ADMINISTRATION.map(({ field, system, search }) => (
                  <Field key={field}>
                    <FieldLabel id={`${id}-${field}-label`}>
                      {t(field)}
                    </FieldLabel>
                    <ValueSetSelect
                      // Named by its label and then its value.
                      id={`${id}-${field}`}
                      aria-labelledby={`${id}-${field}-label ${id}-${field}`}
                      system={system}
                      value={instruction[field] ?? null}
                      placeholder={t(search)}
                      count={field === "method" ? 20 : undefined}
                      onSelect={(value) => updateStep({ [field]: value })}
                      disabled={locked}
                    />
                  </Field>
                ))}
                <Field>
                  <FieldLabel htmlFor={`${id}-intent`}>
                    {t("intent")}
                  </FieldLabel>
                  <Select
                    value={medication.intent}
                    onValueChange={(value: MedicationRequestIntent) =>
                      onUpdate(target.index, { intent: value })
                    }
                    disabled={locked}
                  >
                    <SelectTrigger id={`${id}-intent`} className="w-full">
                      <SelectValue placeholder={t("select_intent")} />
                    </SelectTrigger>
                    <SelectContent>
                      {MEDICATION_REQUEST_INTENT.map((intent) => (
                        <SelectItem key={intent} value={intent}>
                          {t(intent)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel id={`${id}-authored-on-label`}>
                    {t("authored_on")}
                  </FieldLabel>
                  <DatePickerSingle
                    value={
                      medication.authored_on
                        ? new Date(medication.authored_on)
                        : undefined
                    }
                    onChange={(date) => {
                      if (!date) return;
                      const authored_on = authoredOnForDay(
                        date,
                        medication.authored_on,
                      );
                      if (authored_on !== medication.authored_on) {
                        onUpdate(target.index, { authored_on });
                      }
                    }}
                    disabled={locked}
                    disableFuture
                    clearable={false}
                    presets={authoredOnPresets(t, i18n.language)}
                    inputCopy={authoredOnInputCopy(t)}
                    futureErrorText={t("authored_on_cant_be_future")}
                    aria-labelledby={`${id}-authored-on-label`}
                    className="w-full min-w-0"
                  />
                </Field>
                <Field>
                  <FieldLabel id={`${id}-requester-label`}>
                    {t("requester")}
                  </FieldLabel>
                  <UserSelector
                    selected={medication.requester}
                    onChange={(user) =>
                      onUpdate(target.index, { requester: user })
                    }
                    placeholder={t("select_requester")}
                    facilityId={facilityId}
                    disabled={locked}
                    aria-labelledby={`${id}-requester-label`}
                  />
                </Field>
              </FieldGroup>
            </SheetBody>
            <SheetFooter>
              <SheetClose asChild>
                <Button type="button">{t("done")}</Button>
              </SheetClose>
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
