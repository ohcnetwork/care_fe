import { isSameYear, subDays, subMonths, subWeeks, subYears } from "date-fns";
import type { TFunction } from "i18next";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Lock,
  Plus,
} from "lucide-react";
import {
  type ComponentProps,
  Fragment,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { useUncodedEntries } from "@/hooks/useUncodedEntries";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Field, FieldLabel } from "@/components/ui/field";
import { Indicator } from "@/components/ui/indicator";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

import { NotCodedBadge } from "@/components/Common/NotCodedBadge";
import { BodySiteSelect } from "@/components/Questionnaire/BodySiteSelect";
import { AssignCodeButton } from "@/components/Questionnaire/QuestionTypes/AssignCodeButton";
import { StickyAddBar } from "@/components/Questionnaire/QuestionTypes/StickyAddBar";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";
import {
  drawerList,
  drawerListGroup,
  drawerListHeader,
  drawerListRow,
  popoverListLabel,
} from "@/components/ui/popover-list-styles";

import { dateQueryString, parseLocalDate } from "@/Utils/utils";
import { cn } from "@/lib/utils";
import { Code, isCodePresent } from "@/types/base/code/code";

import { AddConditionTrigger } from "./AddConditionTrigger";
import { ConditionActionsMenu } from "./ConditionActionsMenu";
import { OnsetDatePanel } from "./OnsetDatePanel";
import {
  CONDITION_KINDS,
  CONDITION_SEVERITY_ORDER,
  CONDITION_STATUS_GROUPS,
  CONDITION_STATUS_TONE,
  CONDITION_VERIFICATION_ORDER,
  ConditionKind,
  ConditionRequest,
  ConditionSeverity,
  ConditionUpdate,
  conditionKey,
  formatOnsetDate,
  newConditionKey,
  onsetDate,
} from "./conditionDisplay";

type Picker = "status" | "verification" | "onset";

interface ConditionQuestionMobileProps {
  kind: ConditionKind;
  conditions: ConditionRequest[];
  rowDisabled: (index: number) => boolean;
  disabled?: boolean;
  /** Key of the row shown in the card drawer, or null when closed. */
  openKey: string | null;
  onOpenKeyChange: (key: string | null) => void;
  onUpdate: (index: number, updates: ConditionUpdate) => void;
  onRemove: (index: number) => void;
  onReplaceCode: (index: number, code: Code) => boolean;
  isAssigned: (condition: ConditionRequest) => boolean;
  addPlaceholder: string;
  /** Shown beside the add field, at its end (the history button). */
  addAction?: ReactNode;
  addedCodes: ReadonlySet<string>;
  onAdd: (code: Code) => void;
}

/**
 * Mobile diagnoses or symptoms: a text-only list. Tapping one opens it as a
 * full-height bottom drawer card whose fields open their pickers as nested
 * drawers.
 */
export function ConditionQuestionMobile({
  kind,
  conditions,
  rowDisabled,
  disabled,
  openKey,
  onOpenKeyChange,
  onUpdate,
  onRemove,
  onReplaceCode,
  isAssigned,
  addPlaceholder,
  addAction,
  addedCodes,
  onAdd,
}: ConditionQuestionMobileProps) {
  const { t } = useTranslation();
  const copy = CONDITION_KINDS[kind];
  // The card keeps its row until the drawer has slid away.
  const [cardKey, setCardKey] = useState(openKey);
  if (openKey && openKey !== cardKey) setCardKey(openKey);
  const cardIndex = conditions.findIndex((c) => conditionKey(c) === cardKey);

  // Rows added or changed while the drawer is open. They light up when it
  // closes, to show the changes went into the form.
  const [changedKeys, setChangedKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [highlightedKeys, setHighlightedKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const markChanged = (key: string) =>
    setChangedKeys((keys) => (keys.has(key) ? keys : new Set(keys).add(key)));

  useEffect(() => {
    if (highlightedKeys.size === 0) return;
    const timer = setTimeout(() => setHighlightedKeys(new Set()), 1500);
    return () => clearTimeout(timer);
  }, [highlightedKeys]);

  const add = (code: Code) => {
    markChanged(newConditionKey(code));
    onAdd(code);
  };

  return (
    <div className="flex flex-col gap-3">
      {conditions.length > 0 && (
        <div
          role="list"
          aria-label={t(copy.listLabel)}
          className="overflow-hidden rounded-lg border bg-card"
        >
          {conditions.map((condition, index) => {
            const key = conditionKey(condition);
            return (
              <div role="listitem" key={key}>
                {index > 0 && <Separator className="w-auto" />}
                <ConditionListRow
                  number={index + 1}
                  condition={condition}
                  assigned={isAssigned(condition)}
                  highlighted={highlightedKeys.has(key)}
                  onOpen={() => onOpenKeyChange(key)}
                />
              </div>
            );
          })}
        </div>
      )}
      {conditions.length > 0 && (
        <p className="-mt-1 px-1 text-sm text-muted-foreground">
          {t(copy.listHint)}
        </p>
      )}

      {/* With entries listed, the add field and history stay at the bottom
          of the screen while the list scrolls past, as the medicine form's
          add field. */}
      <StickyAddBar sticky={conditions.length > 0}>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <AddConditionSearch
              kind={kind}
              placeholder={addPlaceholder}
              addedCodes={addedCodes}
              disabled={disabled}
              onSelect={add}
            />
          </div>
          {addAction}
        </div>
      </StickyAddBar>

      {/* Swiping down, "All diagnoses" ("All symptoms") and "Done" all close
          it the same way: every change is already in the form, so none of
          them discards. */}
      <Drawer
        open={!!openKey && cardIndex >= 0}
        onOpenChange={(open) => {
          if (!open) onOpenKeyChange(null);
        }}
        onOpenChangeComplete={(open) => {
          if (open) return;
          setCardKey(null);
          setHighlightedKeys(changedKeys);
          setChangedKeys(new Set());
        }}
      >
        <DrawerContent className="h-dvh">
          {cardIndex >= 0 && (
            <ConditionCard
              key={cardKey}
              kind={kind}
              condition={conditions[cardIndex]}
              assigned={isAssigned(conditions[cardIndex])}
              position={cardIndex + 1}
              total={conditions.length}
              onStep={(step) => {
                const next = conditions[cardIndex + step];
                if (next) onOpenKeyChange(conditionKey(next));
              }}
              disabled={rowDisabled(cardIndex)}
              searchDisabled={disabled}
              addPlaceholder={addPlaceholder}
              addedCodes={addedCodes}
              onAdd={add}
              onClose={() => onOpenKeyChange(null)}
              onUpdate={(updates) => {
                if (cardKey) markChanged(cardKey);
                onUpdate(cardIndex, updates);
              }}
              onRemove={() => {
                onOpenKeyChange(null);
                onRemove(cardIndex);
              }}
              onReplaceCode={(code) => {
                if (!onReplaceCode(cardIndex, code)) return;
                // An unsaved row is keyed by its code: keep its card open.
                const key = conditions[cardIndex].id
                  ? cardKey
                  : newConditionKey(code);
                if (!key) return;
                markChanged(key);
                if (key !== cardKey) {
                  setCardKey(key);
                  onOpenKeyChange(key);
                }
              }}
            />
          )}
        </DrawerContent>
      </Drawer>
    </div>
  );
}

function StatusLabel({ condition }: { condition: ConditionRequest }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1.5">
      <Indicator
        variant="outlined"
        tone={CONDITION_STATUS_TONE[condition.clinical_status]}
      />
      {t(condition.clinical_status)}
    </span>
  );
}

function ConditionListRow({
  number,
  condition,
  assigned,
  highlighted,
  onOpen,
}: {
  number: number;
  condition: ConditionRequest;
  /** Given a code since it was typed in, not saved yet. */
  assigned: boolean;
  /** Just added or changed in the card: lit up, then fading back. */
  highlighted: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const enteredInError = condition.verification_status === "entered_in_error";
  const isNew = !condition.id;
  const details = [
    isCodePresent(condition.body_site) && (
      <span key="site">{condition.body_site.display}</span>
    ),
    condition.note?.trim() && (
      <span key="note" className="font-semibold">
        {t("note")}
      </span>
    ),
  ].filter(Boolean);

  return (
    <Item
      asChild
      className={cn(
        "flex-nowrap items-start gap-2 rounded-none px-2 py-2.5 md:px-4 md:py-3.5 text-left",
        // Lights up at once, then fades back as the highlight is cleared.
        highlighted
          ? "bg-primary-100 dark:bg-primary-400/15"
          : "transition-colors duration-1000",
      )}
    >
      <button type="button" aria-haspopup="dialog" onClick={onOpen}>
        <span
          aria-hidden="true"
          className="w-4 shrink-0 text-sm text-muted-foreground tabular-nums"
        >
          {number}
        </span>
        <ItemContent className="min-w-0 gap-1">
          <ItemTitle
            className={cn(
              "line-clamp-2 text-base font-semibold",
              enteredInError && "text-muted-foreground line-through",
            )}
          >
            {condition.code.display}
          </ItemTitle>
          {!enteredInError && (
            <ItemDescription>
              {isNew && (
                <Badge variant="primary" size="sm" className="me-1.5">
                  {t("new")}
                </Badge>
              )}
              <NotCodedBadge code={condition.code} className="me-1.5" />
              {assigned && (
                <Badge variant="success" size="sm" className="me-1.5">
                  <Check aria-hidden="true" data-icon="inline-start" />
                  {t("assigned")}
                </Badge>
              )}
              {[
                condition.severity && t(condition.severity),
                t(condition.verification_status),
              ]
                .filter(Boolean)
                .join(" · ")}
            </ItemDescription>
          )}
          {details.length > 0 && (
            <ItemDescription className="text-xs">
              {details.map((detail, index) => (
                <Fragment key={index}>
                  {index > 0 && " · "}
                  {detail}
                </Fragment>
              ))}
            </ItemDescription>
          )}
        </ItemContent>
        <span
          className={cn(
            "shrink-0 text-sm font-semibold",
            enteredInError && "text-destructive",
          )}
        >
          {enteredInError ? (
            t("entered_in_error")
          ) : (
            <StatusLabel condition={condition} />
          )}
        </span>
      </button>
    </Item>
  );
}

/** The "Add another diagnosis" (or symptom) search, opening the value set
 *  drawer. */
function AddConditionSearch({
  kind,
  placeholder,
  disabled,
  onSelect,
  addedCodes,
  footerButton = false,
}: {
  kind: ConditionKind;
  placeholder: string;
  disabled?: boolean;
  onSelect: (code: Code) => void;
  addedCodes: ReadonlySet<string>;
  /** A short outline button beside Done, as under the card; otherwise the
   * add field. */
  footerButton?: boolean;
}) {
  const { t } = useTranslation();
  const uncodedEntriesEnabled = useUncodedEntries();
  return (
    <ValueSetSelect
      system={CONDITION_KINDS[kind].system}
      placeholder={placeholder}
      title={t(CONDITION_KINDS[kind].pickerTitle)}
      onSelect={onSelect}
      addedCodes={addedCodes}
      allowOther={uncodedEntriesEnabled}
      drawerOnly
      mobileTrigger={
        footerButton ? (
          <Button
            type="button"
            variant="outline"
            size="xl"
            disabled={disabled}
            aria-label={placeholder}
          >
            <Plus aria-hidden="true" data-icon="inline-start" />
            {t("add_another_short")}
          </Button>
        ) : (
          <AddConditionTrigger label={placeholder} disabled={disabled} />
        )
      }
    />
  );
}

/** A labelled field in the card: name on the left, value on the right. */
function SettingRow({
  label,
  value,
  className,
  ...props
}: Omit<ComponentProps<"button">, "value"> & {
  label: string;
  value: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={cn(
        "flex min-h-16 w-full items-center gap-3 border-t px-1 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    >
      <span className="w-24 shrink-0 text-sm text-muted-foreground">
        {label}
      </span>
      <span className="min-w-0 flex-1 text-right text-base font-medium">
        {value}
      </span>
      <ChevronRight
        aria-hidden="true"
        className="size-5 shrink-0 text-muted-foreground"
      />
    </button>
  );
}

function ConditionCard({
  kind,
  condition,
  position,
  total,
  onStep,
  disabled,
  searchDisabled,
  addPlaceholder,
  addedCodes,
  onAdd,
  onClose,
  onUpdate,
  onRemove,
  onReplaceCode,
  assigned,
}: {
  kind: ConditionKind;
  condition: ConditionRequest;
  assigned: boolean;
  /** Where this row sits in the list, from 1. */
  position: number;
  total: number;
  onStep: (step: -1 | 1) => void;
  disabled: boolean;
  searchDisabled?: boolean;
  addPlaceholder: string;
  addedCodes: ReadonlySet<string>;
  onAdd: (code: Code) => void;
  onClose: () => void;
  onUpdate: (updates: ConditionUpdate) => void;
  onRemove: () => void;
  onReplaceCode: (code: Code) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [picker, setPicker] = useState<Picker | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const saved = !!condition.id;
  const enteredInError = condition.verification_status === "entered_in_error";
  const site = isCodePresent(condition.body_site)
    ? condition.body_site
    : undefined;
  const onset = onsetDate(condition);
  const onsetText = onset ? formatOnsetDate(onset, i18n.language) : "-";
  const onsetPreset = onsetPresets(t, i18n.language).find(
    (preset) => preset.value === condition.onset?.onset_datetime,
  );

  const openPicker = (next: Picker) => {
    setPicker(next);
    setPickerOpen(true);
  };
  const closePicker = () => setPickerOpen(false);
  const name = condition.code.display ?? "";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* As the medicine card's top bar: its buttons 8px from the drawer's
          edges, as every drawer's close button. Too narrow for "2 of 5" as
          well (a small phone, large text): the arrows stay and the back
          label keeps its words. */}
      <div className="@container flex shrink-0 items-center gap-0.5 border-b px-2 pb-1">
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="me-auto min-w-0 shrink"
          onClick={onClose}
        >
          <ChevronLeft aria-hidden="true" data-icon="inline-start" />
          <span className="truncate">{t(CONDITION_KINDS[kind].backLabel)}</span>
        </Button>
        <span className="px-1 text-sm whitespace-nowrap text-muted-foreground tabular-nums @max-xs:hidden">
          {t("x_of_y", { current: position, total })}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          aria-label={t("previous")}
          disabled={position <= 1}
          onClick={() => onStep(-1)}
        >
          <ChevronUp aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          aria-label={t("next")}
          disabled={position >= total}
          onClick={() => onStep(1)}
        >
          <ChevronDown aria-hidden="true" />
        </Button>
        <ConditionActionsMenu
          saved={saved}
          enteredInError={enteredInError}
          disabled={disabled}
          label={t("more_actions")}
          removeLabel={t(CONDITION_KINDS[kind].removeLabel)}
          onMarkInError={() =>
            onUpdate({ verification_status: "entered_in_error" })
          }
          onRemove={onRemove}
          size="icon-lg"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-6">
        <div className="mb-3 flex flex-col items-start gap-1">
          <div className="flex w-full items-start gap-3">
            <DrawerTitle
              className={cn(
                "min-w-0 flex-1 text-lg leading-snug font-bold wrap-anywhere",
                enteredInError && "text-muted-foreground line-through",
              )}
            >
              {name}
            </DrawerTitle>
            <AssignCodeButton
              system={CONDITION_KINDS[kind].system}
              code={condition.code}
              onSelect={onReplaceCode}
              disabled={disabled || enteredInError}
              size="lg"
              drawerOnly
            />
          </div>
          {assigned && (
            <Badge variant="success" size="sm">
              <Check aria-hidden="true" data-icon="inline-start" />
              {t("assigned")}
            </Badge>
          )}
          {enteredInError && (
            <Badge variant="destructive" size="sm">
              {t("entered_in_error")}
            </Badge>
          )}
        </div>

        <BodySiteSelect
          value={condition.body_site}
          clearable={!saved}
          onChange={(body_site) => onUpdate({ body_site })}
          trigger={
            <SettingRow
              label={t("body_site")}
              disabled={disabled}
              value={
                site?.display ?? (
                  <span className="font-normal text-placeholder-foreground">
                    {t("add_body_site")}
                  </span>
                )
              }
            />
          }
        />
        <SettingRow
          label={t("status")}
          disabled={disabled}
          value={<StatusLabel condition={condition} />}
          onClick={() => openPicker("status")}
        />
        {saved ? (
          // Saved onsets can't change, so this is text rather than a field.
          <div className="flex min-h-16 items-center gap-3 border-t px-1 py-2">
            <span className="w-24 shrink-0 text-sm text-muted-foreground">
              {t("onset")}
            </span>
            <span className="min-w-0 flex-1 text-right text-base font-medium">
              {onsetText}
              <span className="sr-only">, {t("condition_onset_locked")}</span>
            </span>
            <Lock
              aria-hidden="true"
              className="size-5 shrink-0 text-muted-foreground"
            />
          </div>
        ) : (
          <SettingRow
            label={t("onset")}
            disabled={disabled}
            value={
              // A quick pick reads as it does in the picker, on one line:
              // "1 week ago · 1 Dec".
              onset && onsetPreset ? (
                <>
                  {onsetPreset.label}
                  <span className="font-normal text-muted-foreground">
                    {" · "}
                    {shortDate(onset, i18n.language)}
                  </span>
                </>
              ) : (
                onsetText
              )
            }
            onClick={() => openPicker("onset")}
          />
        )}

        <div className="flex flex-col gap-2 border-t px-1 pt-3 pb-4">
          <span id={`${id}-severity`} className="text-sm text-muted-foreground">
            {t("severity")}
          </span>
          {/* Three cards across, the dot above the label so they fit at 320px. */}
          <RadioGroup
            aria-labelledby={`${id}-severity`}
            disabled={disabled}
            className="grid-cols-3 gap-2"
            value={condition.severity ?? ""}
            onValueChange={(severity: ConditionSeverity) =>
              onUpdate({ severity })
            }
          >
            {CONDITION_SEVERITY_ORDER.map((severity) => (
              <FieldLabel
                key={severity}
                htmlFor={`${id}-severity-${severity}`}
                className="w-full"
              >
                <Field
                  orientation="horizontal"
                  data-disabled={disabled}
                  // index.css centres radio cards; these read left to right.
                  className="flex-col items-start! gap-1.5"
                >
                  <RadioGroupItem
                    value={severity}
                    id={`${id}-severity-${severity}`}
                  />
                  <span className="text-base font-medium">{t(severity)}</span>
                </Field>
              </FieldLabel>
            ))}
          </RadioGroup>
        </div>

        <SettingRow
          label={t("verification")}
          disabled={disabled}
          value={
            <span className={cn(enteredInError && "text-destructive")}>
              {t(condition.verification_status)}
            </span>
          }
          onClick={() => openPicker("verification")}
        />

        <div className="border-t px-1 pt-3">
          <Label
            htmlFor={`${id}-note`}
            className="mb-1.5 text-sm font-normal text-muted-foreground"
          >
            {t("note")}
          </Label>
          <Textarea
            id={`${id}-note`}
            className="min-h-20 bg-background text-base"
            placeholder={t("add_note")}
            value={condition.note || ""}
            onChange={(e) => onUpdate({ note: e.target.value })}
            disabled={disabled}
          />
        </div>
      </div>

      {/* Pinned under the scroll area, so it stays above the keyboard. Done
          closes the card like swiping down: changes are already in the form. */}
      <div className="grid shrink-0 grid-cols-2 gap-2 border-t bg-background px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <AddConditionSearch
          kind={kind}
          footerButton
          placeholder={addPlaceholder}
          addedCodes={addedCodes}
          disabled={searchDisabled}
          onSelect={onAdd}
        />
        <Button type="button" size="xl" onClick={onClose}>
          {t("done")}
        </Button>
      </div>

      {/* Rendered inside the card's drawer, so it nests on top of it. */}
      <Drawer
        open={pickerOpen}
        onOpenChange={(open) => {
          if (!open) closePicker();
        }}
        onOpenChangeComplete={(open) => {
          if (!open) setPicker(null);
        }}
      >
        <DrawerContent>
          {picker === "status" && (
            <OptionPicker
              title={t("status")}
              description={name}
              value={condition.clinical_status}
              groups={CONDITION_STATUS_GROUPS.map(({ label, statuses }) => ({
                label: t(label),
                options: statuses.map((status) => ({
                  value: status,
                  label: t(status),
                  description: t(`condition_status_${status}_description`),
                  indicator: CONDITION_STATUS_TONE[status],
                })),
              }))}
              onPick={(clinical_status) => {
                onUpdate({ clinical_status });
                closePicker();
              }}
            />
          )}
          {picker === "verification" && (
            <OptionPicker
              title={t("verification")}
              description={name}
              value={condition.verification_status}
              groups={[
                CONDITION_VERIFICATION_ORDER,
                // Only a saved record can be marked entered in error.
                saved ? (["entered_in_error"] as const) : [],
              ]
                .filter((statuses) => statuses.length > 0)
                .map((statuses) => ({
                  options: statuses.map((status) => ({
                    value: status,
                    label: t(status),
                    description: t(
                      `condition_verification_${status}_description`,
                    ),
                    destructive: status === "entered_in_error",
                  })),
                }))}
              onPick={(verification_status) => {
                onUpdate({ verification_status });
                closePicker();
              }}
            />
          )}
          {picker === "onset" && (
            <OnsetPicker
              description={name}
              value={condition.onset?.onset_datetime}
              onPick={(onset_datetime) => {
                onUpdate({ onset: { onset_datetime } });
                closePicker();
              }}
              onClose={closePicker}
            />
          )}
        </DrawerContent>
      </Drawer>
    </div>
  );
}

interface Option<T extends string> {
  value: T;
  label: string;
  /** A line under the label, saying what the option means. */
  description?: string;
  /** Shown on the right, e.g. the date a quick pick stands for. */
  detail?: string;
  indicator?: ComponentProps<typeof Indicator>["tone"];
  destructive?: boolean;
}

function OptionList<T extends string>({
  value,
  options,
  onPick,
}: {
  value?: string;
  options: readonly Option<T>[];
  onPick: (value: T) => void;
}) {
  const id = useId();
  return (
    // ItemGroup spaces small items apart; picker rows sit flush, like a menu.
    <ItemGroup role="group" className="gap-0 has-data-[size=sm]:gap-0">
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <Item
            key={option.value}
            asChild
            size="sm"
            className={cn(
              // As tall as a mobile button; rows with a description grow.
              drawerListRow,
              "flex-nowrap py-2 text-left text-base active:bg-muted",
              checked && "bg-primary/5",
            )}
          >
            <button
              type="button"
              aria-pressed={checked}
              // Named by the label (and the detail), described by the line
              // under it, so the description isn't read as the name.
              aria-labelledby={
                option.description
                  ? [
                      `${id}-${option.value}-label`,
                      option.detail && `${id}-${option.value}-detail`,
                    ]
                      .filter(Boolean)
                      .join(" ")
                  : undefined
              }
              aria-describedby={
                option.description
                  ? `${id}-${option.value}-description`
                  : undefined
              }
              onClick={() => onPick(option.value)}
            >
              <ItemContent className="min-w-0 gap-0.5">
                <ItemTitle
                  id={`${id}-${option.value}-label`}
                  className={cn(
                    "text-base font-medium",
                    option.destructive && "text-destructive",
                  )}
                >
                  {option.indicator && (
                    <Indicator variant="outlined" tone={option.indicator} />
                  )}
                  {option.label}
                </ItemTitle>
                {option.description && (
                  <ItemDescription
                    id={`${id}-${option.value}-description`}
                    className={cn(option.destructive && "text-destructive")}
                  >
                    {option.description}
                  </ItemDescription>
                )}
              </ItemContent>
              {option.detail && (
                <span
                  id={`${id}-${option.value}-detail`}
                  className="text-sm whitespace-nowrap text-muted-foreground tabular-nums"
                >
                  {option.detail}
                </span>
              )}
              <Check
                aria-hidden="true"
                className={cn(
                  "size-5 shrink-0 text-primary",
                  !checked && "invisible",
                )}
              />
            </button>
          </Item>
        );
      })}
    </ItemGroup>
  );
}

/** A nested drawer's title, with the row it edits under it. */
function PickerHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <DrawerHeader showCloseButton className={drawerListHeader}>
      <DrawerTitle>{title}</DrawerTitle>
      <DrawerDescription className="text-left">{description}</DrawerDescription>
    </DrawerHeader>
  );
}

function OptionPicker<T extends string>({
  title,
  description,
  value,
  groups,
  onPick,
}: {
  title: string;
  description: string;
  value?: string;
  /** Option groups, each after the first set apart by a border. */
  groups: { label?: string; options: readonly Option<T>[] }[];
  onPick: (value: T) => void;
}) {
  const id = useId();
  return (
    <>
      <PickerHeader title={title} description={description} />
      <div
        className={cn(
          drawerList,
          "min-h-0 overflow-y-auto pb-[calc(0.5rem+env(safe-area-inset-bottom))]",
        )}
      >
        {groups.map((group, index) => (
          <div
            key={index}
            role="group"
            aria-labelledby={group.label ? `${id}-${index}` : undefined}
            className={drawerListGroup}
          >
            {group.label && (
              <p id={`${id}-${index}`} className={popoverListLabel}>
                {group.label}
              </p>
            )}
            <OptionList value={value} options={group.options} onPick={onPick} />
          </div>
        ))}
      </div>
    </>
  );
}

/** The onset's quick picks, valued as the API stores dates. */
function onsetPresets(t: TFunction, language: string) {
  const today = new Date();
  const ago = new Intl.RelativeTimeFormat(language, { numeric: "always" });
  return [
    { label: t("today"), date: today },
    { label: t("yesterday"), date: subDays(today, 1) },
    { label: ago.format(-3, "day"), date: subDays(today, 3) },
    { label: ago.format(-1, "week"), date: subWeeks(today, 1) },
    { label: ago.format(-1, "month"), date: subMonths(today, 1) },
    { label: ago.format(-6, "month"), date: subMonths(today, 6) },
    { label: ago.format(-1, "year"), date: subYears(today, 1) },
  ].map(({ label, date }) => ({
    value: dateQueryString(date),
    label,
    date,
  }));
}

/** "4 Dec" this year, "4 Dec 2025" in any other. */
function shortDate(date: Date, language: string) {
  return formatOnsetDate(date, language, {
    year: !isSameYear(date, new Date()),
  });
}

/** Quick picks for the onset, each date shown once on the right; "Other
 *  date" swaps them for a full date picker in the same drawer. */
function OnsetPicker({
  description,
  value,
  onPick,
  onClose,
}: {
  description: string;
  /** The onset as stored, "YYYY-MM-DD". */
  value?: string;
  onPick: (onset: string) => void;
  /** Leaves the drawer without a new onset. */
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [view, setView] = useState<"picks" | "calendar">("picks");
  const today = new Date();

  if (view === "calendar") {
    return (
      <>
        <DrawerTitle className="sr-only">{t("onset_date")}</DrawerTitle>
        <OnsetDatePanel
          title={t("onset_date")}
          value={parseLocalDate(value)}
          maxDate={today}
          onBack={() => setView("picks")}
          onClose={onClose}
          onApply={(date) => onPick(dateQueryString(date))}
        />
      </>
    );
  }

  const presets = onsetPresets(t, i18n.language).map(
    ({ value, label, date }) => ({
      value,
      label,
      detail: shortDate(date, i18n.language),
    }),
  );
  // An onset that isn't a quick pick stays listed, so it shows as chosen.
  const current = parseLocalDate(value);
  const options =
    value && current && !presets.some((preset) => preset.value === value)
      ? [
          {
            value,
            label: t("condition_onset_current"),
            detail: shortDate(current, i18n.language),
          },
          ...presets,
        ]
      : presets;

  return (
    <>
      <PickerHeader title={t("onset_date")} description={description} />
      <div
        className={cn(
          drawerList,
          "min-h-0 overflow-y-auto pb-[calc(0.5rem+env(safe-area-inset-bottom))]",
        )}
      >
        <OptionList value={value} options={options} onPick={onPick} />
        <Separator className="-mx-2 my-1.5 w-auto" />
        <Button
          type="button"
          variant="ghost"
          className="h-12 w-full justify-start gap-3 px-2 text-base font-semibold"
          onClick={() => setView("calendar")}
        >
          <CalendarDays aria-hidden="true" className="size-5" />
          {t("other_date")}
          <ChevronRight
            aria-hidden="true"
            className="ms-auto size-5 text-muted-foreground"
          />
        </Button>
      </div>
    </>
  );
}
