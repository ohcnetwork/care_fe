import { zodResolver } from "@hookform/resolvers/zod";
import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import type { TFunction } from "i18next";
import { Fragment, useId, useMemo, useState } from "react";
import {
  Controller,
  useForm,
  useWatch,
  type UseFormReturn,
} from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { z } from "zod";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { DateTimeInput } from "@/components/Common/DateTimeInput";
import { formatValue, normalRangeText } from "@/components/Plots/plotAxis";
import { PlotFlagChip } from "@/components/Plots/PlotFlagChip";
import {
  classifyValue,
  flagLabelKey,
  resolveReadingReference,
  unitsMatch,
  type RangeSubject,
  type ReadingFlag,
} from "@/components/Plots/referenceRange";

import type { Code } from "@/types/base/code/code";
import type {
  ObservationDirectCreate,
  ObservationListRead,
} from "@/types/emr/observation/observation";
import observationApi from "@/types/emr/observation/observationApi";
import {
  bloodPressurePart,
  CELSIUS,
  FAHRENHEIT,
  isBodyTemperature,
  standardVitalUnit,
  vitalCodeKey,
  type VitalRowSpec,
} from "@/types/workspace/standardVitals";
import dayjs from "@/Utils/dayjs";
import { BatchRequestObject, useBatchRequest } from "@/Utils/request/batch";

const TEMPERATURE_UNITS = [CELSIUS, FAHRENHEIT];

/** A row of the vitals panel, as the sheet reads it. */
export interface VitalEntrySource {
  code: Code;
  label: string;
  spec: VitalRowSpec;
  latest?: ObservationListRead;
}

interface VitalPart {
  code: Code;
  label: string;
  /** The unit to record. Temperature takes the unit that the user selects. */
  unit?: Code;
  spec: VitalRowSpec;
  latest?: { value: number; unit?: Code; time: string };
}

/** One line of the sheet. Blood pressure takes its 2 parts on one line. */
export interface VitalEntry {
  key: string;
  /** Absent for blood pressure, which the sheet names. */
  label?: string;
  parts: VitalPart[];
}

const unitLabel = (unit?: Code) => unit?.display || unit?.code || "";

/**
 * The vitals that can be entered as one number, with the unit to record.
 * Coded and multi-part readings (the latest reading tells) are left out.
 * A configured unit comes first, so that the row's ranges apply to the reading.
 */
export function vitalEntries(rows: VitalEntrySource[]): VitalEntry[] {
  const parts = rows.flatMap(({ code, label, spec, latest }): VitalPart[] => {
    const raw = latest?.value.value;
    const value = Number(raw);
    if (
      latest &&
      (latest.component?.length ||
        raw === null ||
        raw === undefined ||
        raw === "" ||
        !Number.isFinite(value))
    ) {
      return [];
    }
    const latestUnit = latest?.value.unit ?? undefined;
    const unit = isBodyTemperature(code)
      ? (latestUnit ?? spec.unit)?.code === FAHRENHEIT.code
        ? FAHRENHEIT
        : CELSIUS
      : (spec.unit ?? standardVitalUnit(code) ?? latestUnit);
    return [
      {
        code,
        label,
        unit,
        spec,
        latest: latest && {
          value,
          unit: latestUnit,
          time: latest.effective_datetime,
        },
      },
    ];
  });
  const systolic = parts.find(
    (part) => bloodPressurePart(part.code) === "systolic",
  );
  const diastolic = parts.find(
    (part) => bloodPressurePart(part.code) === "diastolic",
  );
  return parts.flatMap((part): VitalEntry[] => {
    if (systolic && diastolic) {
      if (part === systolic)
        return [{ key: "blood-pressure", parts: [systolic, diastolic] }];
      if (part === diastolic) return [];
    }
    return [{ key: vitalCodeKey(part.code), label: part.label, parts: [part] }];
  });
}

/** Refreshes the vitals, charts and reading histories of the patient. */
export function refreshObservations(
  queryClient: QueryClient,
  patientId: string,
) {
  for (const key of [
    "observations",
    "plot-observations",
    "observation-history",
    "infinite-observations",
  ]) {
    queryClient.invalidateQueries({ queryKey: [key, patientId] });
  }
}

function vitalsSchema(t: TFunction) {
  return z
    .object({
      effective_datetime: z.string().min(1, t("field_required")),
      values: z.array(z.string()),
      temperature_unit: z.string(),
      note: z.string(),
    })
    .superRefine((form, context) => {
      if (
        form.effective_datetime &&
        new Date(form.effective_datetime) > new Date()
      ) {
        context.addIssue({
          code: "custom",
          path: ["effective_datetime"],
          message: t("vitals_measured_at_future"),
        });
      }
      form.values.forEach((value, index) => {
        const number = Number(value.trim());
        if (value.trim() && !(Number.isFinite(number) && number >= 0)) {
          context.addIssue({
            code: "custom",
            path: ["values", index],
            message: t("vitals_value_invalid"),
          });
        }
      });
    });
}

type VitalsFormValues = z.infer<ReturnType<typeof vitalsSchema>>;

interface AddVitalsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  encounterId: string;
  entries: VitalEntry[];
  /** The patient and encounter, for the conditions of configured ranges. */
  subject: RangeSubject;
}

export function AddVitalsSheet({
  open,
  onOpenChange,
  ...props
}: AddVitalsSheetProps) {
  const { t } = useTranslation();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="md">
        <SheetHeader>
          <SheetTitle>{t("vitals_add")}</SheetTitle>
          <SheetDescription>{t("vitals_add_description")}</SheetDescription>
        </SheetHeader>
        <AddVitalsForm {...props} onDone={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}

function AddVitalsForm({
  patientId,
  encounterId,
  entries: initialEntries,
  subject,
  onDone,
}: Omit<AddVitalsSheetProps, "open" | "onOpenChange"> & {
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  // Fixed while the form is open, so a refetch cannot shift the inputs.
  const [entries] = useState(initialEntries);
  const parts = useMemo(
    () => entries.flatMap((entry) => entry.parts),
    [entries],
  );
  const schema = useMemo(() => vitalsSchema(t), [t]);
  const form = useForm<VitalsFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      effective_datetime: new Date().toISOString(),
      values: parts.map(() => ""),
      temperature_unit:
        parts.find((part) => isBodyTemperature(part.code))?.unit?.code ??
        CELSIUS.code,
      note: "",
    },
  });
  const [values, temperatureUnit, measuredAt] = useWatch({
    control: form.control,
    name: ["values", "temperature_unit", "effective_datetime"],
  });
  // Set when the user saves with no reading; typing a reading clears it.
  const [noValues, setNoValues] = useState(false);
  const hasValues = values.some((value) => value.trim());

  const recordedUnit = (part: VitalPart, temperature = temperatureUnit) =>
    isBodyTemperature(part.code)
      ? temperature === FAHRENHEIT.code
        ? FAHRENHEIT
        : CELSIUS
      : part.unit;
  // The ranges that a reading of the part takes, as the panel and charts read them.
  const referenceOf = (part: VitalPart) =>
    resolveReadingReference({
      qualifiedRanges: part.spec.qualifiedRanges ?? [],
      readingUnit: recordedUnit(part),
      configuredUnit: part.spec.unit,
      subject,
      time: Date.parse(measuredAt) || Date.now(),
      readingEncounter: encounterId,
    });

  const save = useBatchRequest({
    onSuccess: () => {
      refreshObservations(queryClient, patientId);
      toast.success(t("vitals_saved"));
      onDone();
    },
  });

  const onSubmit = (form: VitalsFormValues) => {
    const note = form.note.trim() || undefined;
    const requests: BatchRequestObject<ObservationDirectCreate>[] =
      parts.flatMap((part, index) => {
        const value = form.values[index].trim();
        if (!value) return [];
        const unit = recordedUnit(part, form.temperature_unit);
        return [
          {
            api: observationApi.create,
            pathParams: { patientId },
            referenceId: vitalCodeKey(part.code),
            body: {
              encounter: encounterId,
              main_code: {
                system: part.code.system,
                code: part.code.code,
                display: part.code.display,
              },
              effective_datetime: form.effective_datetime,
              value_type: "decimal",
              value: {
                value: String(Number(value)),
                ...(unit && { unit }),
              },
              note,
            },
          },
        ];
      });
    if (!requests.length) {
      setNoValues(true);
      return;
    }
    save.mutate(requests);
  };

  const isPending = save.isPending;

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
      className="flex min-h-0 flex-1 flex-col"
    >
      <SheetBody>
        <FieldGroup>
          <Controller
            control={form.control}
            name="effective_datetime"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${id}-time`} aria-required>
                  {t("vitals_measured_at")}
                </FieldLabel>
                <DateTimeInput
                  id={`${id}-time`}
                  name={field.name}
                  ref={field.ref}
                  onBlur={field.onBlur}
                  value={field.value}
                  max={format(new Date(), "yyyy-MM-dd'T'HH:mm")}
                  disabled={isPending}
                  aria-invalid={fieldState.invalid}
                  onDateChange={(value) => field.onChange(value ?? "")}
                />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />

          <FieldSet className="gap-3">
            <div className="space-y-1">
              <FieldLegend variant="label" className="mb-0">
                {t("vitals_readings")}
              </FieldLegend>
              <FieldDescription>
                {t("vitals_readings_description")}
              </FieldDescription>
            </div>
            <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {entries.map((entry) => (
                <VitalEntryField
                  key={entry.key}
                  id={`${id}-${entry.key}`}
                  entry={entry}
                  startIndex={parts.indexOf(entry.parts[0])}
                  form={form}
                  values={values}
                  recordedUnit={recordedUnit}
                  referenceOf={referenceOf}
                  disabled={isPending}
                />
              ))}
            </div>
            {noValues && !hasValues && (
              <FieldError>{t("vitals_enter_one_value")}</FieldError>
            )}
          </FieldSet>

          <Field>
            <FieldLabel htmlFor={`${id}-note`}>
              {t("vitals_note")}
              <span className="font-normal text-soft-foreground">
                {t("optional")}
              </span>
            </FieldLabel>
            <Textarea
              id={`${id}-note`}
              rows={2}
              disabled={isPending}
              {...form.register("note")}
            />
            <FieldDescription>{t("vitals_note_description")}</FieldDescription>
          </Field>
        </FieldGroup>
      </SheetBody>
      <SheetFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onDone}
          disabled={isPending}
        >
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending && (
            <Spinner className="size-4 animate-spin" aria-hidden="true" />
          )}
          {t("vitals_save")}
        </Button>
      </SheetFooter>
    </form>
  );
}

const FLAG_TEXT = {
  abnormal: "font-semibold text-plot-abnormal-text",
  critical: "font-semibold text-plot-critical-text",
} as const;

function VitalEntryField({
  id,
  entry,
  startIndex,
  form,
  values,
  recordedUnit,
  referenceOf,
  disabled,
}: {
  id: string;
  entry: VitalEntry;
  startIndex: number;
  form: UseFormReturn<VitalsFormValues>;
  values: string[];
  recordedUnit: (part: VitalPart) => Code | undefined;
  referenceOf: (part: VitalPart) => ReturnType<typeof resolveReadingReference>;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const isPair = entry.parts.length > 1;
  const [first] = entry.parts;
  const unit = recordedUnit(first);
  const temperature = isBodyTemperature(first.code);
  const references = entry.parts.map(referenceOf);
  const flags = entry.parts.map((part, index): ReadingFlag | undefined => {
    const text = values[startIndex + index]?.trim();
    const value = Number(text);
    if (!text || !Number.isFinite(value)) return undefined;
    const flag = classifyValue(value, references[index].bands);
    if (!flag || flag.severity === "normal") return undefined;
    if (!isPair) return flag;
    // On a shared line, the chip says which part is out of range.
    const label = flag.interpretation?.display || t(flagLabelKey(flag));
    return {
      ...flag,
      interpretation: {
        display: t("vitals_part_flag", { part: part.label, flag: label }),
      },
    };
  });
  const errors = entry.parts.map(
    (_, index) => form.formState.errors.values?.[startIndex + index],
  );

  const ranges = references.map(
    (reference, index) =>
      normalRangeText(reference.bands, entry.parts[index].spec.precision)
        ?.range,
  );
  const withUnit = (text: string) => `${text} ${unitLabel(unit)}`.trim();
  const rangedIndex = ranges.findIndex(Boolean);
  const range = ranges.every(Boolean)
    ? t("vitals_normal_range", { range: withUnit(ranges.join(" / ")) })
    : rangedIndex >= 0
      ? t("vitals_normal_part_range", {
          part: entry.parts[rangedIndex].label,
          range: withUnit(ranges[rangedIndex]!),
        })
      : undefined;

  const latestText = lastReadingText(entry, t);
  const description = [range, latestText].filter(Boolean).join(" · ");
  const descriptionId = `${id}-description`;

  return (
    <Field
      orientation="horizontal"
      data-invalid={errors.some(Boolean)}
      // The description spans the row, so a narrow sheet keeps it readable.
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-3 py-3"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <FieldLabel htmlFor={`${id}-0`}>
          {entry.label ?? t("vitals_blood_pressure")}
        </FieldLabel>
        <span aria-live="polite" className="inline-flex flex-wrap gap-1">
          {flags.map(
            (flag, index) => flag && <PlotFlagChip key={index} flag={flag} />,
          )}
        </span>
      </div>
      <InputGroup className="w-44">
        {entry.parts.map((part, index) => {
          const flag = flags[index];
          return (
            <Fragment key={vitalCodeKey(part.code)}>
              {index > 0 && (
                <InputGroupText
                  aria-hidden="true"
                  className="text-placeholder-foreground"
                >
                  /
                </InputGroupText>
              )}
              <InputGroupInput
                id={`${id}-${index}`}
                {...form.register(`values.${startIndex + index}`)}
                aria-label={isPair ? part.label : undefined}
                aria-describedby={description ? descriptionId : undefined}
                aria-invalid={!!errors[index]}
                inputMode="decimal"
                autoComplete="off"
                placeholder={
                  isPair
                    ? t(
                        index === 0
                          ? "vitals_systolic_short"
                          : "vitals_diastolic_short",
                      )
                    : undefined
                }
                disabled={disabled}
                className={cn(
                  "min-w-0 text-base font-medium tabular-nums",
                  // A pair reads as "92/58" around its slash.
                  isPair && index > 0 ? "text-left" : "text-right",
                  flag &&
                    FLAG_TEXT[
                      flag.severity === "critical" ? "critical" : "abnormal"
                    ],
                )}
              />
            </Fragment>
          );
        })}
        {temperature ? (
          <InputGroupAddon align="inline-end">
            <Controller
              control={form.control}
              name="temperature_unit"
              render={({ field }) => (
                <ToggleGroup
                  size="sm"
                  value={[field.value]}
                  onValueChange={(value) => {
                    if (value[0]) field.onChange(value[0]);
                  }}
                  disabled={disabled}
                  aria-label={t("vitals_temperature_unit")}
                >
                  {TEMPERATURE_UNITS.map((option) => (
                    <ToggleGroupItem key={option.code} value={option.code}>
                      {option.display}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
            />
          </InputGroupAddon>
        ) : (
          unit && (
            <InputGroupAddon align="inline-end">
              <InputGroupText>{unitLabel(unit)}</InputGroupText>
            </InputGroupAddon>
          )
        )}
      </InputGroup>
      {description && (
        <FieldDescription id={descriptionId} className="col-span-2 text-xs">
          {description}
        </FieldDescription>
      )}
      <FieldError errors={errors} className="col-span-2 text-xs" />
    </Field>
  );
}

/** "Last 128/84 mmHg, 2 hours ago", from the entry's latest readings. */
function lastReadingText(entry: VitalEntry, t: TFunction) {
  const shown = entry.parts.flatMap((part) =>
    part.latest ? [part.latest] : [],
  );
  if (!shown.length) return undefined;
  const value = entry.parts
    .map((part) =>
      part.latest ? formatValue(part.latest.value, part.spec.precision) : "–",
    )
    .join("/");
  const readingUnit = shown[0].unit;
  const { unit } = entry.parts[0];
  // A reading in the entry's unit takes the entry's name for it, such as "bpm".
  const label = unitLabel(
    readingUnit && unit && unitsMatch(readingUnit, unit)
      ? unit
      : (readingUnit ?? unit),
  );
  return t("vitals_last_reading", {
    value: `${value} ${label}`.trim(),
    time: dayjs(
      Math.max(...shown.map((item) => Date.parse(item.time))),
    ).fromNow(),
  });
}
