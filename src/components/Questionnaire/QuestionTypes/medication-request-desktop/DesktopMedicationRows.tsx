import { isToday } from "date-fns";
import {
  ArrowRight,
  CircleMinus,
  MoreVertical,
  Plus,
  Trash2,
} from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Indicator } from "@/components/ui/indicator";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { DosageFrequencyInput } from "@/components/Medicine/DosageFrequencyInput";
import { DurationInput } from "@/components/Medicine/DurationInput";
import {
  durationToDosageUpdates,
  getCopiedPeriodIssue,
  isDurationDisabled,
  unconfirmedAfterDurationPick,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import useAuthUser from "@/hooks/useAuthUser";

import { Code } from "@/types/base/code/code";
import {
  displayMedicationName,
  getTimingBounds,
  MedicationRequestCreate,
  MedicationRequestDosageInstruction,
} from "@/types/emr/medicationRequest/medicationRequest";

import { DesktopDoseCell } from "./DesktopDoseCell";
import { DesktopInstructionsCell } from "./DesktopInstructionsCell";

/** Cells are plain table cells; stacked, they become grid items. */
const cellClassName = "align-top whitespace-normal @max-4xl:block @max-4xl:p-0";

/** Columns are divided by a line, as long as the row isn't stacked. */
const columnBorder = "border-e @max-4xl:border-e-0";

/** A cell's field name, shown only when the row stacks and the header hides. */
function StackedLabel({ children }: { children: string }) {
  return (
    <span
      aria-hidden="true"
      className="text-muted-foreground mb-1 hidden text-xs font-medium @max-4xl:block"
    >
      {children}
    </span>
  );
}

/** The number of table columns after the serial number and the medicine. */
export const DOSE_COLUMNS = 5;

interface DesktopMedicationRowsProps {
  medication: MedicationRequestCreate;
  index: number;
  /** Prefix of the ids of this medicine's fields. */
  idPrefix: string;
  active: boolean;
  /** Left by a click still in progress: an empty note stays until it ends. */
  noteHeld: boolean;
  /** The dose line the More options sheet shows, if it shows this medicine. */
  optionsStep: number | null;
  /** Shows "Already in the list" on the medicine for a moment. */
  duplicate: boolean;
  disabled?: boolean;
  inactive: boolean;
  errorFor: (fieldKey: string) => string | undefined;
  onActivate: () => void;
  onUpdate: (updates: Partial<MedicationRequestCreate>) => void;
  onAddStep: () => void;
  onRemoveStep: (step: number) => void;
  onOpenOptions: (step: number, trigger: HTMLButtonElement) => void;
  onAddToTemplate?: () => void;
  onRemove: () => void;
}

/**
 * One medicine of the grid: a row per dose line (dose, frequency, duration,
 * instructions, options, actions) and a row for the as-needed reasons and the
 * note. The serial number and the name span them all.
 */
export function DesktopMedicationRows({
  medication,
  index,
  idPrefix,
  active,
  noteHeld,
  optionsStep,
  duplicate,
  disabled,
  inactive,
  errorFor,
  onActivate,
  onUpdate,
  onAddStep,
  onRemoveStep,
  onOpenOptions,
  onAddToTemplate,
  onRemove,
}: DesktopMedicationRowsProps) {
  const { t } = useTranslation();
  const currentUser = useAuthUser();
  const readOnly = !!medication.id;
  const locked = readOnly || !!disabled || inactive;
  const name = displayMedicationName(medication);
  const steps = medication.dosage_instruction;
  const multiple = steps.length > 1;
  const struck = inactive && medication.status !== "ended";
  const asNeededSteps = steps
    .map((instruction, step) => ({ instruction, step }))
    .filter(({ instruction }) => instruction.as_needed_boolean);

  // An empty note shows only in the active row, which keeps the list
  // compact; a note, once typed, reads as a line of the row.
  const noteShown = !!medication.note || ((active || noteHeld) && !disabled);
  const noteRow = noteShown || asNeededSteps.length > 0;
  // The number and the name span the dose lines, and the note row if shown.
  const nameRowSpan = steps.length + (noteRow ? 1 : 0);

  const lineLabel = (step: number) =>
    multiple
      ? `${name}, ${t("dosage_step_number", { number: step + 1 })}`
      : name;

  const updateStep = (
    step: number,
    updates: Partial<MedicationRequestDosageInstruction>,
    medicationUpdates?: Partial<MedicationRequestCreate>,
  ) =>
    onUpdate({
      dosage_instruction: steps.map((entry, i) =>
        i === step ? { ...entry, ...updates } : entry,
      ),
      ...medicationUpdates,
    });

  /**
   * The fields of the options sheet that hold more than a new medicine
   * starts with, named for the line's options button. A new medicine starts
   * as an order, written today, by the current user; a saved one keeps the
   * date and requester it was written with, so only its intent counts.
   */
  const optionsSet = (step: number): string[] => {
    const instruction = steps[step];
    return [
      instruction?.route && t("route"),
      instruction?.site && t("site"),
      instruction?.method && t("method"),
      medication.intent && medication.intent !== "order" && t("intent"),
      !readOnly &&
        medication.authored_on &&
        !isToday(new Date(medication.authored_on)) &&
        t("authored_on"),
      !readOnly &&
        medication.requester &&
        medication.requester.id !== currentUser.id &&
        t("requester"),
    ].filter((field): field is string => !!field);
  };

  const instructionsOf = (step: number): Code[] =>
    steps[step]?.additional_instruction ?? [];

  // An inactive row shows its note and reasons as text; a click edits them.
  const [editNote, setEditNote] = useState(false);
  // The step whose reason picker is open, so a click on the text opens it.
  const [reasonOpen, setReasonOpen] = useState<number | null>(null);
  const focusNoteAtEnd = useCallback((field: HTMLTextAreaElement | null) => {
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, []);

  const error = (fieldKey: string) => {
    const message = errorFor(fieldKey);
    return message ? <FieldError>{message}</FieldError> : null;
  };

  return (
    <TableBody
      data-row-key={index}
      data-active={active || undefined}
      onFocusCapture={(event) => {
        // A preview (note, reason) stays until it is pressed: activating the
        // row on its focus would swap it for the field while it holds focus.
        if ((event.target as Element).closest("[data-medication-preview]")) {
          return;
        }
        onActivate();
      }}
      onClick={(event) => {
        // A click on a cell's padding focuses its field.
        const target = event.target as Element;
        const cell = target.closest("td");
        if (!cell || !event.currentTarget.contains(cell)) return;
        onActivate();
        if (target.closest('button, input, textarea, [role="combobox"], a')) {
          return;
        }
        cell
          .querySelector<HTMLElement>(
            "button:not(:disabled), textarea:not(:disabled), input:not(:disabled)",
          )
          ?.focus();
      }}
      className={cn(
        "not-last:border-b @max-4xl:relative @max-4xl:block @max-4xl:rounded-lg @max-4xl:border @max-4xl:not-last:mb-3",
        "data-active:bg-primary-50 data-active:outline-primary data-active:outline-2 data-active:-outline-offset-3 dark:data-active:bg-primary-950",
        inactive && "opacity-60",
      )}
    >
      {steps.map((instruction, step) => {
        const prefix = `dosage_instruction[${step}]`;
        const periodIssue = getCopiedPeriodIssue(medication, step);
        const durationError = errorFor(`${prefix}.duration`);
        // Of several dose lines, the one the options sheet shows is marked:
        // its own cells, as the name beside it spans the other lines too.
        const shown = multiple && optionsStep === step;
        // What the options sheet holds for this line, if anything.
        const setFields = optionsSet(step);
        const setText =
          setFields.length > 0 &&
          t("more_options_set", { fields: setFields.join(", ") });
        // A tinted, dashed box round the shown line, dashed to tell it from
        // the medicine's solid outline. The row can't draw it: the name cell
        // spans every line. So each cell draws its part of the box behind its
        // content: the tint, its top and bottom, the first cell its start and
        // the last its end. The box stays inside the medicine's outline, so
        // the tint doesn't cover it. Stacked, the line's own box draws it.
        const shownOutline =
          shown &&
          "relative isolate before:pointer-events-none before:absolute before:inset-y-1 before:-z-10 before:border-y before:border-dashed before:border-primary before:bg-primary-100 dark:before:bg-primary-900 @max-4xl:before:hidden";
        const outlineStart =
          shown && "before:start-1 before:end-0 before:border-s";
        const outlineMiddle = shown && "before:inset-x-0";
        const outlineEnd =
          shown && "before:start-0 before:end-1 before:border-e";
        const lineCell = cn(cellClassName, shownOutline);
        return (
          <TableRow
            key={step}
            data-step={step}
            className={cn(
              "border-b-0 hover:bg-transparent @max-4xl:relative @max-4xl:grid @max-4xl:grid-cols-2 @max-4xl:gap-3 @max-4xl:p-3",
              step > 0 && "border-t border-dashed",
              // Stacked, the line is a box of its own: the same tinted, dashed
              // box, drawn behind its content.
              shown &&
                "@max-4xl:isolate @max-4xl:before:pointer-events-none @max-4xl:before:absolute @max-4xl:before:inset-1 @max-4xl:before:-z-10 @max-4xl:before:rounded-md @max-4xl:before:border @max-4xl:before:border-dashed @max-4xl:before:border-primary @max-4xl:before:bg-primary-100 dark:@max-4xl:before:bg-primary-900",
            )}
          >
            {step === 0 && (
              <>
                <TableCell
                  rowSpan={nameRowSpan}
                  // Below a 72rem table the number moves in front of the name;
                  // its column stays, at no width (see the table's header).
                  className="text-muted-foreground border-e py-3 text-center align-top tabular-nums @max-6xl:invisible @max-6xl:w-0 @max-6xl:overflow-hidden @max-6xl:border-e-0 @max-6xl:p-0 @max-4xl:hidden"
                >
                  {index + 1}.
                </TableCell>
                <TableCell
                  rowSpan={nameRowSpan}
                  className={cn(
                    cellClassName,
                    "border-e @max-4xl:col-span-full @max-4xl:border-e-0 @max-4xl:pe-26",
                  )}
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span
                      className={cn(
                        "py-1 font-semibold wrap-anywhere",
                        struck && "line-through",
                      )}
                    >
                      <span className="text-muted-foreground me-1.5 hidden font-normal tabular-nums @max-6xl:inline">
                        {index + 1}.
                      </span>
                      <span>{name}</span>
                    </span>
                    {readOnly && medication.status && (
                      <span className="text-muted-foreground text-sm">
                        {t(`medication_status__${medication.status}`)}
                      </span>
                    )}
                    {errorFor("dosage_instruction") && (
                      <FieldError>{errorFor("dosage_instruction")}</FieldError>
                    )}
                    <span role="status" className="empty:hidden">
                      {duplicate && (
                        <Badge variant="warning">
                          {t("medication_already_in_list_short")}
                        </Badge>
                      )}
                    </span>
                  </div>
                </TableCell>
              </>
            )}
            {multiple && (
              // Stacked, each dose line is headed by its step, which leaves
              // room for the line's buttons in the corner.
              <TableCell
                className={cn(
                  lineCell,
                  "text-muted-foreground hidden text-sm font-medium @max-4xl:col-span-full @max-4xl:block @max-4xl:pe-26",
                  step === 0 && "@max-4xl:-mb-2",
                )}
              >
                {t("dosage_step_number", { number: step + 1 })}
              </TableCell>
            )}
            <TableCell
              data-col="dose"
              className={cn(lineCell, columnBorder, outlineStart)}
            >
              <StackedLabel>{t("dose")}</StackedLabel>
              <div className="flex items-start gap-1">
                <div className="min-w-0 flex-1">
                  <DesktopDoseCell
                    id={`${idPrefix}-${step}-dose`}
                    label={`${t("dose")}, ${lineLabel(step)}`}
                    dosageInstruction={instruction}
                    disabled={locked}
                    invalid={!!errorFor(`${prefix}.dose`)}
                    onChange={(updates) => updateStep(step, updates)}
                  />
                </div>
                {!locked && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`${t("add_dose_step")}, ${lineLabel(step)}`}
                        onClick={onAddStep}
                      >
                        <Plus aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("add_dose_step")}</TooltipContent>
                  </Tooltip>
                )}
              </div>
              {error(`${prefix}.dose`)}
            </TableCell>
            <TableCell
              data-col="frequency"
              className={cn(lineCell, columnBorder, outlineMiddle)}
            >
              <StackedLabel>{t("frequency")}</StackedLabel>
              <DosageFrequencyInput
                label={`${t("frequency")}, ${lineLabel(step)}`}
                dosageInstruction={instruction}
                defaultDuration={step === 0}
                onDosageInstructionChange={(updates) =>
                  updateStep(step, updates)
                }
                disabled={locked}
                hasError={!!errorFor(`${prefix}.frequency`)}
              />
              {error(`${prefix}.frequency`)}
            </TableCell>
            <TableCell
              data-col="duration"
              className={cn(lineCell, columnBorder, outlineMiddle)}
            >
              <StackedLabel>{t("duration")}</StackedLabel>
              <DurationInput
                value={getTimingBounds(instruction.timing?.repeat)}
                previous={getTimingBounds(steps[step - 1]?.timing?.repeat)}
                onChange={(next) =>
                  updateStep(step, durationToDosageUpdates(instruction, next), {
                    unconfirmed_period_indexes: unconfirmedAfterDurationPick(
                      medication,
                      step,
                      next,
                    ),
                  })
                }
                // As-needed orders have no schedule, unless one already has a
                // course (e.g. copied fixed dates): keep that editable.
                disabled={locked || isDurationDisabled(instruction)}
                // A saved order's range is how long the step lasts.
                ranges={readOnly ? "length" : "order"}
                hasError={!!durationError}
                className={cn(
                  periodIssue && !durationError && "border-warning-500",
                )}
              />
              {error(`${prefix}.duration`)}
              {periodIssue && !durationError && (
                <p className="text-warning-700 dark:text-warning-400 mt-1 text-sm">
                  {t(periodIssue)}
                </p>
              )}
            </TableCell>
            <TableCell
              data-col="instructions"
              className={cn(lineCell, columnBorder, outlineMiddle)}
            >
              <StackedLabel>{t("instructions")}</StackedLabel>
              <DesktopInstructionsCell
                value={instructionsOf(step)}
                label={`${t("instructions")}, ${lineLabel(step)}`}
                expanded={active}
                readOnly={readOnly}
                disabled={!!disabled || inactive}
                onChange={(next) =>
                  updateStep(step, { additional_instruction: next })
                }
              />
            </TableCell>
            <TableCell
              data-col="actions"
              className={cn(
                "text-end align-top @max-4xl:absolute @max-4xl:end-2 @max-4xl:top-2 @max-4xl:p-0",
                shownOutline,
                outlineEnd,
              )}
            >
              <div className="flex justify-end gap-1">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      data-options-step={`${idPrefix}-${step}`}
                      aria-label={[t("more_options"), lineLabel(step), setText]
                        .filter(Boolean)
                        .join(", ")}
                      aria-haspopup="dialog"
                      aria-expanded={optionsStep === step}
                      // The line whose options the sheet shows.
                      className="aria-expanded:ring-primary relative aria-expanded:ring-2"
                      onClick={(event) =>
                        onOpenOptions(step, event.currentTarget)
                      }
                    >
                      <ArrowRight aria-hidden="true" />
                      {setText && (
                        // A dot: the sheet holds something for this line.
                        <Indicator
                          variant="outlined"
                          tone="primary"
                          size="sm"
                          data-options-set
                          className="absolute end-1.5 top-1.5"
                        />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {setText ? (
                      <div className="flex flex-col">
                        <span>{t("more_options")}</span>
                        <span className="opacity-80">{setText}</span>
                      </div>
                    ) : (
                      t("more_options")
                    )}
                  </TooltipContent>
                </Tooltip>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={!!disabled}
                      aria-label={`${t("medication_actions")}, ${lineLabel(step)}`}
                    >
                      <MoreVertical aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {!locked && (
                      <DropdownMenuItem onClick={onAddStep}>
                        <Plus aria-hidden="true" />
                        {t("add_dose_step")}
                      </DropdownMenuItem>
                    )}
                    {!locked && multiple && (
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => onRemoveStep(step)}
                      >
                        <CircleMinus aria-hidden="true" />
                        {t("remove_dosage_step")}
                      </DropdownMenuItem>
                    )}
                    {onAddToTemplate && (
                      <>
                        {!locked && <DropdownMenuSeparator />}
                        <DropdownMenuItem onClick={onAddToTemplate}>
                          {t("add_to_template")}
                        </DropdownMenuItem>
                      </>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={inactive}
                      onClick={onRemove}
                    >
                      <Trash2 aria-hidden="true" />
                      {t("remove_medication")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </TableCell>
          </TableRow>
        );
      })}
      {noteRow && (
        <TableRow className="border-0 hover:bg-transparent @max-4xl:block @max-4xl:px-3 @max-4xl:pb-3">
          <TableCell
            data-col="note"
            colSpan={DOSE_COLUMNS}
            // The active row's ring is drawn inside its edge, on this cell's
            // end and bottom: a little more room there keeps the fields as
            // far from it as from the column line at the start.
            className="border-t align-top whitespace-normal @max-4xl:block @max-4xl:border-t-0 @max-4xl:p-0 @4xl:in-data-active:pe-3 @4xl:in-data-active:pb-3"
          >
            <div className="flex flex-col gap-2">
              {asNeededSteps.map(({ instruction, step }) => {
                const label = multiple
                  ? `${t("reason_for_sos")} · ${t("dosage_step_number", { number: step + 1 })}`
                  : t("reason_for_sos");
                const reason = instruction.as_needed_for?.display;
                // Out of focus, a chosen reason is a line of text, as the note.
                if (reason && !active && reasonOpen !== step) {
                  return locked ? (
                    <p key={step} className="py-1.5 text-sm wrap-anywhere">
                      <span className="font-medium">{`${label}:`}</span>{" "}
                      {reason}
                    </p>
                  ) : (
                    <button
                      key={step}
                      type="button"
                      data-medication-preview
                      className="focus-visible:ring-ring/50 flex w-full cursor-pointer items-center gap-2 rounded-sm py-1.5 text-start text-sm whitespace-normal outline-none focus-visible:ring-3"
                      onClick={() => {
                        setReasonOpen(step);
                        onActivate();
                      }}
                    >
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        <span className="font-medium">{`${label}:`}</span>{" "}
                        {reason}
                      </span>
                      <span className="sr-only">{t("edit")}</span>
                    </button>
                  );
                }
                return (
                  <Field key={step}>
                    <FieldLabel id={`${idPrefix}-${step}-reason-label`}>
                      {label}
                    </FieldLabel>
                    <ValueSetSelect
                      aria-labelledby={`${idPrefix}-${step}-reason-label`}
                      system="system-as-needed-reason"
                      value={instruction.as_needed_for || null}
                      placeholder={t("select_sos_reason")}
                      open={reasonOpen === step}
                      onOpenChange={(open) => setReasonOpen(open ? step : null)}
                      onSelect={(value) =>
                        updateStep(step, { as_needed_for: value || undefined })
                      }
                      disabled={locked}
                    />
                  </Field>
                );
              })}
              {!noteShown ? null : medication.note && !active && disabled ? (
                // A disabled form shows the note as text, not to be edited.
                <p className="py-1.5 text-sm wrap-anywhere">
                  <span className="font-medium">{`${t("note")}:`}</span>{" "}
                  {medication.note}
                </p>
              ) : medication.note && !active ? (
                <button
                  type="button"
                  data-medication-preview
                  className="focus-visible:ring-ring/50 flex w-full cursor-text items-center gap-2 rounded-sm py-1.5 text-start text-sm whitespace-normal outline-none focus-visible:ring-3"
                  onClick={() => {
                    setEditNote(true);
                    onActivate();
                  }}
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <span className="font-medium">{`${t("note")}:`}</span>{" "}
                    {medication.note}
                  </span>
                  <span className="sr-only">{`${t("edit_note")}, ${name}`}</span>
                </button>
              ) : (
                <Field>
                  <FieldLabel htmlFor={`${idPrefix}-note`}>
                    {t("note")}
                  </FieldLabel>
                  {/* Grows with the note (field-sizing-content), up to ten
                    lines, then scrolls. */}
                  <Textarea
                    id={`${idPrefix}-note`}
                    rows={1}
                    aria-label={`${t("note")}, ${name}`}
                    placeholder={t("add_note")}
                    value={medication.note ?? ""}
                    ref={editNote ? focusNoteAtEnd : undefined}
                    onBlur={() => setEditNote(false)}
                    // As in the mobile card: an inactive order keeps its note editable.
                    disabled={!!disabled}
                    onChange={(event) => onUpdate({ note: event.target.value })}
                    className="bg-background max-h-56 min-h-10 resize-none"
                  />
                </Field>
              )}
            </div>
          </TableCell>
        </TableRow>
      )}
    </TableBody>
  );
}
