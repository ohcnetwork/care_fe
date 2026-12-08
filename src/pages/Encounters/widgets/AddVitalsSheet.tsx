import { zodResolver } from "@hookform/resolvers/zod";
import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import type { TFunction } from "i18next";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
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
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { DateTimeInput } from "@/components/Common/DateTimeInput";

import { cn } from "@/lib/utils";

import { BatchRequestObject, useBatchRequest } from "@/Utils/request/batch";
import type { Code } from "@/types/base/code/code";
import type {
  ObservationDirectCreate,
  ObservationListRead,
} from "@/types/emr/observation/observation";
import observationApi from "@/types/emr/observation/observationApi";
import {
  CELSIUS,
  FAHRENHEIT,
  isBodyTemperature,
  standardVitalUnit,
  vitalCodeKey,
} from "@/types/workspace/standardVitals";

const TEMPERATURE_UNITS = [
  { unit: CELSIUS, label: "vitals_unit_celsius" },
  { unit: FAHRENHEIT, label: "vitals_unit_fahrenheit" },
];

interface VitalEntry {
  code: Code;
  label: string;
  unit?: Code;
}

/**
 * The vitals that can be entered as one number, with the unit to record.
 * Coded and multi-part readings (the latest reading tells) are left out.
 * A configured unit comes first, so that the row's ranges apply to the reading.
 */
export function vitalEntries(
  rows: {
    code: Code;
    label: string;
    latest?: ObservationListRead;
    configuredUnit?: Code;
  }[],
): VitalEntry[] {
  return rows.flatMap(({ code, label, latest, configuredUnit }) => {
    const value = latest?.value.value;
    if (
      latest &&
      (latest.component?.length ||
        value === null ||
        value === undefined ||
        value === "" ||
        !Number.isFinite(Number(value)))
    ) {
      return [];
    }
    const latestUnit = latest?.value.unit ?? undefined;
    if (isBodyTemperature(code)) {
      const preferred = latestUnit ?? configuredUnit;
      return [
        {
          code,
          label,
          unit: preferred?.code === FAHRENHEIT.code ? FAHRENHEIT : CELSIUS,
        },
      ];
    }
    return [
      {
        code,
        label,
        unit: configuredUnit ?? standardVitalUnit(code) ?? latestUnit,
      },
    ];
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
  onDone,
}: Omit<AddVitalsSheetProps, "open" | "onOpenChange"> & {
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // Fixed while the form is open, so a refetch cannot shift the inputs.
  const [entries] = useState(initialEntries);
  const schema = useMemo(() => vitalsSchema(t), [t]);
  const form = useForm<VitalsFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      effective_datetime: new Date().toISOString(),
      values: entries.map(() => ""),
      temperature_unit:
        entries.find((entry) => isBodyTemperature(entry.code))?.unit?.code ??
        CELSIUS.code,
      note: "",
    },
  });

  const save = useBatchRequest({
    onSuccess: () => {
      refreshObservations(queryClient, patientId);
      toast.success(t("vitals_saved"));
      onDone();
    },
  });

  const onSubmit = (values: VitalsFormValues) => {
    const note = values.note.trim() || undefined;
    const requests: BatchRequestObject<ObservationDirectCreate>[] =
      entries.flatMap(({ code, unit }, index) => {
        const value = values.values[index].trim();
        if (!value) return [];
        const valueUnit = isBodyTemperature(code)
          ? TEMPERATURE_UNITS.find(
              ({ unit }) => unit.code === values.temperature_unit,
            )?.unit
          : unit;
        return [
          {
            api: observationApi.create,
            pathParams: { patientId },
            referenceId: vitalCodeKey(code),
            body: {
              encounter: encounterId,
              main_code: {
                system: code.system,
                code: code.code,
                display: code.display,
              },
              effective_datetime: values.effective_datetime,
              value_type: "decimal",
              value: {
                value: String(Number(value)),
                ...(valueUnit && { unit: valueUnit }),
              },
              note,
            },
          },
        ];
      });
    if (!requests.length) {
      form.setError("root", { message: t("vitals_enter_one_value") });
      return;
    }
    save.mutate(requests);
  };

  const isPending = save.isPending;

  return (
    <Form {...form}>
      <form
        noValidate
        onSubmit={form.handleSubmit(onSubmit)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <SheetBody>
          <div className="flex flex-col gap-5">
            <FormField
              control={form.control}
              name="effective_datetime"
              render={({ field }) => (
                <FormItem>
                  <FormLabel aria-required>{t("vitals_measured_at")}</FormLabel>
                  <FormControl>
                    <DateTimeInput
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value}
                      max={format(new Date(), "yyyy-MM-dd'T'HH:mm")}
                      disabled={isPending}
                      onDateChange={(value) => field.onChange(value ?? "")}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              {entries.map((entry, index) => (
                <FormField
                  key={vitalCodeKey(entry.code)}
                  control={form.control}
                  name={`values.${index}`}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{entry.label}</FormLabel>
                      <div
                        className={cn(
                          isBodyTemperature(entry.code) &&
                            "grid grid-cols-[minmax(0,1fr)_auto] gap-2",
                        )}
                      >
                        <InputGroup>
                          <FormControl>
                            <InputGroupInput
                              {...field}
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min={0}
                              disabled={isPending}
                              className="tabular-nums"
                            />
                          </FormControl>
                          {entry.unit && !isBodyTemperature(entry.code) && (
                            <InputGroupAddon align="inline-end">
                              <InputGroupText>{entry.unit.code}</InputGroupText>
                            </InputGroupAddon>
                          )}
                        </InputGroup>
                        {isBodyTemperature(entry.code) && (
                          <FormField
                            control={form.control}
                            name="temperature_unit"
                            render={({ field: unitField }) => (
                              <Select
                                value={unitField.value}
                                onValueChange={unitField.onChange}
                                disabled={isPending}
                              >
                                <SelectTrigger
                                  className="w-20"
                                  aria-label={t("vitals_temperature_unit")}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {TEMPERATURE_UNITS.map(({ unit, label }) => (
                                    <SelectItem
                                      key={unit.code}
                                      value={unit.code}
                                    >
                                      {t(label)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          />
                        )}
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </div>

            <FormField
              control={form.control}
              name="note"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("vitals_note")}</FormLabel>
                  <FormControl>
                    <Textarea {...field} rows={3} disabled={isPending} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {form.formState.errors.root?.message && (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.root.message}
              </p>
            )}
          </div>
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
    </Form>
  );
}
