import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  CopyPlus,
  MoreHorizontal,
  Plus,
  Trash2,
} from "lucide-react";
import { ReactNode, Ref, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DrawerBody,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

import UserSelector from "@/components/Common/UserSelector";
import { formatDuration } from "@/components/Medicine/utils";
import {
  getCopiedPeriodIssue,
  isDurationDisabled,
  summarizeDose,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";

import {
  displayMedicationName,
  formatTimingBounds,
  getTimingBounds,
  MedicationRequestCreate,
  MedicationRequestDosageInstruction,
} from "@/types/emr/medicationRequest/medicationRequest";
import { UserReadMinimal } from "@/types/user/user";
import { formatName } from "@/Utils/utils";

import { describeFrequency } from "./MobileFrequencyPanel";
import { MobileSettingRow } from "./MobileSettingRow";

export type MobileField =
  | "dose"
  | "frequency"
  | "reason"
  | "duration"
  | "instructions"
  | "administration";

interface MobileMedicationCardProps {
  medication: MedicationRequestCreate;
  titleId: string;
  titleRef?: Ref<HTMLHeadingElement>;
  /** Where this medicine sits in the list, for "2 of 5" and the arrows. */
  index: number;
  total: number;
  onPrevious: () => void;
  onNext: () => void;
  /** Changes when the card shows another medicine, to replay its entrance. */
  swapKey: number;
  /** Existing orders are read-only, except for their note. */
  readOnly: boolean;
  /** The whole form is disabled. */
  disabled?: boolean;
  /** Entered in error, stopped, …: can't be removed again. */
  inactive: boolean;
  errorFor: (fieldKey: string) => string | undefined;
  openStep: number | null;
  onOpenStepChange: (step: number | null) => void;
  onOpenField: (field: MobileField, step: number) => void;
  onOpenIntent: () => void;
  onOpenAuthoredOn: () => void;
  onAddStep: () => void;
  onRemoveStep: (step: number) => void;
  onUpdate: (updates: Partial<MedicationRequestCreate>) => void;
  onBack: () => void;
  onRemove: () => void;
  onAddToTemplate?: () => void;
  facilityId?: string;
  showCopyRequester: boolean;
  onCopyRequesterToAll: (user: UserReadMinimal) => void;
  /** The pinned "Add another medication" bar. */
  footer?: ReactNode;
}

/** One medicine, full height: its steps, its note, then its order details. */
export function MobileMedicationCard({
  medication,
  titleId,
  titleRef,
  index,
  total,
  onPrevious,
  onNext,
  swapKey,
  readOnly,
  disabled,
  inactive,
  errorFor,
  openStep,
  onOpenStepChange,
  onOpenField,
  onOpenIntent,
  onOpenAuthoredOn,
  onAddStep,
  onRemoveStep,
  onUpdate,
  onBack,
  onRemove,
  onAddToTemplate,
  facilityId,
  showCopyRequester,
  onCopyRequesterToAll,
  footer,
}: MobileMedicationCardProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const intentLabel = (intent?: string) => (intent ? t(intent) : "");
  const detailsId = `${id}-details`;
  const locked = readOnly || !!disabled;
  const steps = medication.dosage_instruction;
  // A saved order's range is how long a step lasts; a new one's, its days.
  const ranges = medication.id ? "length" : "order";
  const tapering = steps.length > 1;
  // Without numbers (orders saved before steps were), the steps run together:
  // no step comes "then".
  const sequenced = steps.some((step) => step.sequence != null);
  const name = displayMedicationName(medication);
  const authoredOn = medication.authored_on
    ? new Date(medication.authored_on)
    : undefined;
  // With the year: a saved order can be from another one.
  const authoredOnText =
    authoredOn &&
    new Intl.DateTimeFormat(i18n.language, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(authoredOn);

  const stepFields = (di: MedicationRequestDosageInstruction, step: number) => {
    const prefix = `dosage_instruction[${step}]`;
    const frequency = describeFrequency(di);
    const bounds = getTimingBounds(di.timing?.repeat);
    const issue = getCopiedPeriodIssue(medication, step);
    // Route, site and method, those that are set.
    const administration = (["route", "site", "method"] as const).flatMap(
      (field) => {
        const display = di[field]?.display || di[field]?.code;
        return display ? [{ field, display }] : [];
      },
    );
    const instructions = di.additional_instruction ?? [];
    const open = (field: MobileField) => () => onOpenField(field, step);
    return (
      <div className="flex flex-col">
        <MobileSettingRow
          id={`${id}-dose-${step}`}
          label={t("dosage")}
          required
          value={summarizeDose(di)}
          placeholder={t("no_dose")}
          readOnly={locked}
          onClick={open("dose")}
          error={errorFor(`${prefix}.dose`)}
        />
        <MobileSettingRow
          id={`${id}-frequency-${step}`}
          label={t("frequency")}
          required
          value={frequency?.title}
          sub={frequency?.meaning}
          placeholder={t("no_frequency")}
          readOnly={locked}
          onClick={open("frequency")}
          error={errorFor(`${prefix}.frequency`)}
        />
        {di.as_needed_boolean && (
          <MobileSettingRow
            id={`${id}-reason-${step}`}
            label={t("reason_for_sos")}
            value={di.as_needed_for?.display}
            placeholder={t("select_sos_reason")}
            readOnly={locked}
            onClick={open("reason")}
          />
        )}
        {!isDurationDisabled(di) && (
          <MobileSettingRow
            id={`${id}-duration-${step}`}
            label={t("duration")}
            value={bounds ? formatTimingBounds(bounds, ranges) : undefined}
            placeholder={t("no_duration")}
            readOnly={locked}
            onClick={open("duration")}
            error={errorFor(`${prefix}.duration`)}
            warning={issue ? t(issue) : undefined}
          />
        )}
        <MobileSettingRow
          id={`${id}-instructions-${step}`}
          label={t("instructions")}
          stacked={instructions.length > 0}
          value={
            instructions.length ? (
              // As in the desktop grid: each instruction a badge, the first
              // two, then how many more. A locked row can't open to show the
              // rest, so it lists them all.
              <span className="flex min-w-0 flex-wrap gap-1">
                {(locked ? instructions : instructions.slice(0, 2)).map(
                  (instruction) => (
                    <Badge
                      key={instruction.code}
                      variant="pink"
                      size="sm"
                      className={cn(
                        "max-w-full min-w-0 shrink",
                        locked && "whitespace-normal",
                      )}
                    >
                      <span className={locked ? "wrap-break-word" : "truncate"}>
                        {instruction.display || instruction.code}
                      </span>
                    </Badge>
                  ),
                )}
                {!locked && instructions.length > 2 && (
                  <Badge variant="neutral" size="sm" className="shrink-0">
                    {t("plus_count_more", { count: instructions.length - 2 })}
                  </Badge>
                )}
              </span>
            ) : undefined
          }
          placeholder={t("no_instructions_selected")}
          readOnly={locked}
          onClick={open("instructions")}
        />
        <MobileSettingRow
          id={`${id}-administration-${step}`}
          label={t("route_site_method")}
          stacked={administration.length > 0}
          value={
            administration.length ? (
              // One line each, named, the names in a column of their own: a
              // long site wraps under itself, not under "Site".
              <dl className="table border-separate border-spacing-y-0.5">
                {administration.map(({ field, display }) => (
                  <div key={field} className="table-row">
                    <dt className="text-muted-foreground table-cell pe-3 font-normal">
                      {t(field)}
                    </dt>
                    <dd className="table-cell wrap-break-word">{display}</dd>
                  </div>
                ))}
              </dl>
            ) : undefined
          }
          placeholder={t("not_specified")}
          readOnly={locked}
          onClick={open("administration")}
        />
      </div>
    );
  };

  const stepSummary = (
    di: MedicationRequestDosageInstruction,
    step: number,
  ) => {
    const prefix = `dosage_instruction[${step}]`;
    const parts = [
      summarizeDose(di) || { key: "no_dose", field: "dose" },
      describeFrequency(di)?.title || {
        key: "no_frequency",
        field: "frequency",
      },
      formatDuration(di, ranges),
    ];
    return parts
      .filter((part) => part !== "")
      .map((part, index) => (
        <span key={index}>
          {index > 0 && " · "}
          {typeof part === "string" ? (
            part
          ) : (
            <span
              className={
                errorFor(`${prefix}.${part.field}`)
                  ? "text-destructive"
                  : "text-muted-foreground"
              }
            >
              {t(part.key)}
            </span>
          )}
        </span>
      ));
  };

  // In the order of the fields under it.
  const orderPreview = [
    medication.requester ? formatName(medication.requester) : "",
    authoredOnText ?? "",
    intentLabel(medication.intent),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Too narrow for "2 of 5" as well (a small phone, large text): the
          arrows stay and the back label keeps its words. */}
      {/* The back and actions buttons 8px from the drawer's edges, as
          every drawer's close button. */}
      <div className="@container mx-auto flex w-full max-w-lg items-center gap-0.5 px-2 pb-1">
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="me-auto min-w-0 shrink"
          onClick={onBack}
        >
          <ChevronLeft aria-hidden="true" data-icon="inline-start" />
          <span className="truncate">{t("all_medications")}</span>
        </Button>
        <span className="text-muted-foreground px-1 text-sm whitespace-nowrap tabular-nums @max-xs:hidden">
          {t("x_of_y", { current: index + 1, total })}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          aria-label={t("previous_medication")}
          disabled={index <= 0}
          onClick={onPrevious}
        >
          <ChevronUp aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          aria-label={t("next_medication")}
          disabled={index >= total - 1}
          onClick={onNext}
        >
          <ChevronDown aria-hidden="true" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              aria-label={t("medication_actions")}
              disabled={disabled}
            >
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onAddToTemplate && (
              <DropdownMenuItem onClick={onAddToTemplate}>
                <CopyPlus aria-hidden="true" />
                {t("add_to_template")}
              </DropdownMenuItem>
            )}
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
      <Separator />

      {/* Keyed so a different medicine slides in, as in the list order. */}
      <DrawerBody
        key={swapKey}
        className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-3 flex flex-col gap-6 pt-4 pb-8 motion-safe:duration-300"
      >
        <div className="flex flex-col gap-1">
          <DrawerTitle
            ref={titleRef}
            id={titleId}
            tabIndex={-1}
            className={cn(
              "break-words outline-none",
              inactive && medication.status !== "ended" && "line-through",
            )}
          >
            {name}
          </DrawerTitle>
          {medication.id && medication.status && (
            <DrawerDescription>
              {t(`medication_status__${medication.status}`)}
            </DrawerDescription>
          )}
          {errorFor("dosage_instruction") && (
            <p role="alert" className="text-destructive text-sm">
              {errorFor("dosage_instruction")}
            </p>
          )}
        </div>

        {tapering ? (
          // A taper reads top to bottom, the way it's written: this step,
          // then the next, joined by a line down the step numbers.
          <div className="flex flex-col">
            <ol aria-label={t("dosage")} className="flex flex-col">
              {steps.map((di, step) => {
                const open = openStep === step;
                const headId = `${id}-step-${step}`;
                const panelId = `${id}-step-panel-${step}`;
                const last = step === steps.length - 1;
                return (
                  <li key={step} className="relative flex flex-col">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "bg-border absolute inset-s-3.5 w-px -translate-x-1/2 rtl:translate-x-1/2",
                        step === 0 ? "top-5.5" : "top-0",
                        // The line ends at the last step's number.
                        last ? "h-5.5" : "bottom-0",
                      )}
                    />
                    <Item
                      asChild
                      size="sm"
                      className="min-h-14 flex-nowrap items-start px-0 text-left active:bg-muted"
                    >
                      <button
                        type="button"
                        id={headId}
                        aria-expanded={open}
                        aria-controls={open ? panelId : undefined}
                        onClick={() => onOpenStepChange(open ? null : step)}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "relative flex size-6.5 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums",
                            open
                              ? "border-primary bg-primary text-primary-foreground"
                              : "bg-background text-muted-foreground",
                          )}
                        >
                          {step + 1}
                        </span>
                        {/* At least as tall as the number, so the title alone
                          sits on its middle and the chevron with it. */}
                        <ItemContent className="min-h-6 min-w-0 justify-center gap-0.5">
                          <ItemTitle className="line-clamp-none">
                            {step > 0 && sequenced
                              ? t("then_dosage_step_number", {
                                  number: step + 1,
                                })
                              : t("dosage_step_number", { number: step + 1 })}
                          </ItemTitle>
                          {!open && (
                            <ItemDescription className="line-clamp-none tabular-nums">
                              {stepSummary(di, step)}
                            </ItemDescription>
                          )}
                        </ItemContent>
                        <ChevronDown
                          aria-hidden="true"
                          className={cn(
                            "text-muted-foreground mt-0.5 size-5 shrink-0 transition-transform motion-reduce:transition-none",
                            open && "rotate-180",
                          )}
                        />
                      </button>
                    </Item>
                    {open && (
                      <div
                        id={panelId}
                        role="group"
                        aria-labelledby={headId}
                        // Space under the step, so the next step reads as
                        // apart from it; the last one ends at the border.
                        className={cn(
                          "flex flex-col ps-8.5",
                          last ? "pb-1" : "pb-4",
                        )}
                      >
                        {stepFields(di, step)}
                        {!locked && (
                          // Right under the step's fields, as part of the step;
                          // quiet, as one doesn't remove a step often.
                          <div className="flex justify-end border-t pt-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="lg"
                              className="-me-1.5 max-w-full text-red-700 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-destructive/10 dark:hover:text-red-400"
                              onClick={() => onRemoveStep(step)}
                            >
                              <Trash2
                                aria-hidden="true"
                                data-icon="inline-start"
                              />
                              <span className="truncate">
                                {t("remove_dosage_step_number", {
                                  number: step + 1,
                                })}
                              </span>
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            {/* Under the timeline, across the card: the next step. */}
            {!locked && (
              <div className="border-t pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={onAddStep}
                >
                  <Plus aria-hidden="true" data-icon="inline-start" />
                  <span className="truncate">
                    {t("add_dosage_step_number", { number: steps.length + 1 })}
                  </span>
                </Button>
              </div>
            )}
          </div>
        ) : (
          steps[0] && (
            <div className="flex flex-col">
              {stepFields(steps[0], 0)}
              {!locked && (
                <div className="border-t pt-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="w-full"
                    onClick={onAddStep}
                  >
                    <Plus aria-hidden="true" data-icon="inline-start" />
                    <span className="truncate">{t("add_dose_step")}</span>
                  </Button>
                </div>
              )}
            </div>
          )
        )}

        <Field>
          <FieldLabel htmlFor={`${id}-note`}>{t("note")}</FieldLabel>
          <Textarea
            id={`${id}-note`}
            value={medication.note || ""}
            placeholder={t("additional_notes")}
            disabled={disabled}
            className="bg-background"
            onChange={(event) => onUpdate({ note: event.target.value })}
          />
        </Field>

        <Collapsible
          open={detailsOpen}
          onOpenChange={(open) => {
            setDetailsOpen(open);
            // The fields open below the fold; bring them up.
            if (open) {
              requestAnimationFrame(() =>
                document
                  .getElementById(detailsId)
                  ?.scrollIntoView({ block: "nearest" }),
              );
            }
          }}
        >
          <Separator />
          <CollapsibleTrigger asChild>
            <Item
              asChild
              size="sm"
              className="min-h-14 flex-nowrap px-0 text-left active:bg-muted"
            >
              <button type="button">
                <ItemContent className="min-w-0 gap-0.5">
                  <ItemTitle>{t("medication_order_details")}</ItemTitle>
                  {!detailsOpen && orderPreview && (
                    <ItemDescription className="line-clamp-none capitalize">
                      {orderPreview}
                    </ItemDescription>
                  )}
                </ItemContent>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "text-muted-foreground size-5 shrink-0 transition-transform motion-reduce:transition-none",
                    detailsOpen && "rotate-180",
                  )}
                />
              </button>
            </Item>
          </CollapsibleTrigger>
          <CollapsibleContent
            id={detailsId}
            className="flex flex-col gap-4 pb-2"
          >
            <Field>
              <FieldLabel
                id={`${id}-requester-label`}
                htmlFor={`${id}-requester`}
              >
                {t("requester")}
              </FieldLabel>
              <div className="flex min-w-0 gap-1">
                <div className="min-w-0 flex-1">
                  <UserSelector
                    selected={medication.requester}
                    onChange={(user) => onUpdate({ requester: user })}
                    placeholder={t("select_requester")}
                    facilityId={facilityId}
                    disabled={locked}
                    id={`${id}-requester`}
                    aria-labelledby={`${id}-requester-label`}
                  />
                </div>
                {showCopyRequester && medication.requester && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={t("copy_requester_to_all")}
                    disabled={locked}
                    onClick={() => onCopyRequesterToAll(medication.requester!)}
                  >
                    <CopyPlus aria-hidden="true" />
                  </Button>
                )}
              </div>
            </Field>
            <MobileSettingRow
              id={`${id}-authored-on`}
              label={t("authored_on")}
              value={authoredOnText}
              placeholder={t("pick_a_date")}
              readOnly={locked}
              onClick={onOpenAuthoredOn}
            />
            <MobileSettingRow
              id={`${id}-intent`}
              label={t("intent")}
              value={
                <span className="capitalize">
                  {intentLabel(medication.intent)}
                </span>
              }
              placeholder={t("select_intent")}
              readOnly={locked}
              onClick={onOpenIntent}
            />
          </CollapsibleContent>
        </Collapsible>
      </DrawerBody>
      {footer}
    </div>
  );
}
