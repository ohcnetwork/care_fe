import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";

import { formatDuration, formatFrequency } from "@/components/Medicine/utils";
import {
  getCopiedPeriodIssue,
  isDurationDisabled,
  summarizeDose,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";

import {
  displayMedicationName,
  INACTIVE_MEDICATION_STATUSES,
  MedicationRequestCreate,
} from "@/types/emr/medicationRequest/medicationRequest";

interface MobileMedicationRowProps {
  id: string;
  medication: MedicationRequestCreate;
  index: number;
  /** Briefly highlighted after its card closes, to show where it is. */
  flash?: boolean;
  /** The validation message of one of this medicine's fields, if any. */
  errorFor: (fieldKey: string) => string | undefined;
  onOpen: () => void;
}

/** One medicine in the list: its name and each step's dose, frequency and duration. */
export function MobileMedicationRow({
  id,
  medication,
  index,
  flash,
  errorFor,
  onOpen,
}: MobileMedicationRowProps) {
  const { t } = useTranslation();
  const hasError = (fieldKey: string) => !!errorFor(fieldKey);
  const name = displayMedicationName(medication);
  const struck =
    INACTIVE_MEDICATION_STATUSES.includes(
      medication.status as (typeof INACTIVE_MEDICATION_STATUSES)[number],
    ) && medication.status !== "ended";
  const invalid =
    hasError("dosage_instruction") ||
    medication.dosage_instruction.some((_, step) =>
      ["dose", "frequency", "duration"].some((field) =>
        hasError(`dosage_instruction[${step}].${field}`),
      ),
    );

  const tapering = medication.dosage_instruction.length > 1;
  // Route, a non-default intent and whether there's a note, under the doses.
  const routes = Array.from(
    new Set(
      medication.dosage_instruction
        .map((di) => di.route?.display)
        .filter((route): route is string => !!route),
    ),
  );
  const meta: { key: string; text: string; className?: string }[] = [
    ...routes.map((route) => ({ key: `route-${route}`, text: route })),
    ...(medication.intent && medication.intent !== "order"
      ? [
          {
            key: "intent",
            text: medication.intent.replace(/_/g, " "),
            className: "capitalize",
          },
        ]
      : []),
    ...(medication.note?.trim()
      ? [{ key: "note", text: t("note"), className: "font-semibold" }]
      : []),
  ];

  const part = (text: string, missingKey: string, fieldKey: string) =>
    text ? (
      <span>{text}</span>
    ) : (
      <span
        className={
          hasError(fieldKey) ? "text-destructive" : "text-muted-foreground"
        }
      >
        {t(missingKey)}
      </span>
    );

  return (
    <Item
      asChild
      size="sm"
      className={cn(
        "min-h-14 flex-nowrap items-start gap-1.5 rounded-none pr-2 pl-1 text-left transition-colors duration-700 active:bg-muted motion-reduce:transition-none",
        flash && "motion-safe:bg-primary-50 motion-safe:dark:bg-primary-950/40",
      )}
    >
      <button
        type="button"
        id={id}
        aria-haspopup="dialog"
        aria-invalid={invalid || undefined}
        onClick={onOpen}
      >
        <span
          aria-hidden="true"
          className="text-muted-foreground w-6 shrink-0 text-center text-sm tabular-nums"
        >
          {index + 1}
        </span>
        <ItemContent className="min-w-0 gap-1">
          <ItemTitle
            className={cn(
              "line-clamp-none break-words",
              struck && "line-through",
            )}
          >
            {name}
          </ItemTitle>
          {medication.status && medication.id && (
            <ItemDescription>
              {t(`medication_status__${medication.status}`)}
            </ItemDescription>
          )}
          {errorFor("dosage_instruction") && (
            <span className="text-destructive text-sm">
              {errorFor("dosage_instruction")}
            </span>
          )}
          <span
            className={cn(
              "flex flex-col",
              tapering && "divide-y divide-dashed",
            )}
          >
            {medication.dosage_instruction.map((di, step) => {
              const prefix = `dosage_instruction[${step}]`;
              // A saved order's range is how long a step lasts.
              const duration = formatDuration(
                di,
                medication.id ? "length" : "order",
              );
              const issue = getCopiedPeriodIssue(medication, step);
              // formatFrequency already names the reason for SOS.
              const extra = (di.additional_instruction ?? [])
                .map((instruction) => instruction.display)
                .filter(Boolean);
              return (
                <span
                  key={step}
                  className={cn("flex flex-col text-sm", tapering && "py-1")}
                >
                  <span className="tabular-nums">
                    {part(summarizeDose(di), "no_dose", `${prefix}.dose`)}
                    {" · "}
                    {part(
                      formatFrequency(di) ?? "",
                      "no_frequency",
                      `${prefix}.frequency`,
                    )}
                    {!isDurationDisabled(di) && (
                      <>
                        {" · "}
                        {part(duration, "no_duration", `${prefix}.duration`)}
                      </>
                    )}
                  </span>
                  {extra.length > 0 && (
                    <span className="text-muted-foreground">
                      {extra.join(", ")}
                    </span>
                  )}
                  {issue && (
                    <span className="text-warning-700 dark:text-warning-400">
                      {t(issue)}
                    </span>
                  )}
                  {errorFor(`${prefix}.duration`) && (
                    <span className="text-destructive">
                      {errorFor(`${prefix}.duration`)}
                    </span>
                  )}
                </span>
              );
            })}
          </span>
          {meta.length > 0 && (
            <span className="text-muted-foreground text-xs">
              {meta.map((entry, at) => (
                <span key={entry.key}>
                  {at > 0 && " · "}
                  <span className={entry.className}>{entry.text}</span>
                </span>
              ))}
            </span>
          )}
        </ItemContent>
      </button>
    </Item>
  );
}
