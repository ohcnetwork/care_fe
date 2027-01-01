import {
  CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Lock,
  Plus,
} from "lucide-react";
import {
  type ComponentProps,
  Fragment,
  type ReactNode,
  type Ref,
  memo,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDateLabel } from "@/components/ui/date-picker-parts";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  fieldTriggerLayout,
  fieldTriggerSurface,
  triggerFocus,
} from "@/components/ui/field-trigger-styles";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

import { StickyAddBar } from "@/components/Questionnaire/QuestionTypes/StickyAddBar";
import { AddConditionTrigger } from "@/components/Questionnaire/QuestionTypes/condition/AddConditionTrigger";
import { ConditionActionsMenu } from "@/components/Questionnaire/QuestionTypes/condition/ConditionActionsMenu";
import { DatePresetPicker } from "@/components/Questionnaire/QuestionTypes/condition/DrawerPickers";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { formatDateTime, parseLocalDate } from "@/Utils/utils";
import { cn } from "@/lib/utils";
import type { Code } from "@/types/base/code/code";
import {
  ALLERGY_CATEGORY,
  ALLERGY_CLINICAL_STATUS,
  ALLERGY_CRITICALITY,
  type AllergyIntoleranceRequest,
} from "@/types/emr/allergyIntolerance/allergyIntolerance";

import {
  ALLERGY_VERIFICATION_ORDER,
  CategoryLabel,
  StatusLabel,
  allergyKey,
  findDuplicateAllergy,
  useRowFlashClassName,
} from "./allergyFields";

interface AllergyQuestionMobileProps {
  allergies: AllergyIntoleranceRequest[];
  rowDisabled: (index: number) => boolean;
  categoryMissing: (index: number) => boolean;
  disabled?: boolean;
  /** Key of the row shown in the card drawer, or null when closed. */
  openKey: string | null;
  onOpenKeyChange: (key: string | null) => void;
  /** Key of a row lit up because its allergy was picked again. */
  flashKey: string | null;
  onUpdate: (
    index: number,
    updates: Partial<AllergyIntoleranceRequest>,
  ) => void;
  onRemove: (index: number) => void;
  addPlaceholder: string;
  addedCodes: ReadonlySet<string>;
  onAdd: (code: Code) => void;
}

/**
 * Mobile allergies, as the mobile diagnoses: a text-only list whose rows
 * open as a full-height card. Adding one opens its card, where every field
 * is a single tap: category, status, criticality and verification are radio
 * cards, not nested pickers.
 */
export function AllergyQuestionMobile({
  allergies,
  rowDisabled,
  categoryMissing,
  disabled,
  openKey,
  onOpenKeyChange,
  flashKey,
  onUpdate,
  onRemove,
  addPlaceholder,
  addedCodes,
  onAdd,
}: AllergyQuestionMobileProps) {
  const { t } = useTranslation();
  // The card keeps its row until the drawer has slid away.
  const [cardKey, setCardKey] = useState(openKey);
  const leaveRef = useRef<(leave: () => void) => () => void>(null);
  if (openKey && openKey !== cardKey) setCardKey(openKey);
  const cardIndex = allergies.findIndex((a) => allergyKey(a) === cardKey);

  // Rows added or changed in the card light up when it closes.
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
    const duplicate = findDuplicateAllergy(allergies, code);
    if (duplicate && openKey) {
      // Back to the list, where the allergy already there lights up.
      markChanged(allergyKey(duplicate));
      const close = () => onOpenKeyChange(null);
      if (leaveRef.current) leaveRef.current(close)();
      else close();
    } else if (!duplicate) {
      markChanged(allergyKey({ code }));
    }
    onAdd(code);
  };

  return (
    <div className="flex flex-col gap-3">
      {allergies.length > 0 && (
        <div
          role="list"
          aria-label={t("allergies")}
          className="overflow-hidden rounded-lg border bg-card"
        >
          {allergies.map((allergy, index) => {
            const key = allergyKey(allergy);
            return (
              <div role="listitem" key={key}>
                {index > 0 && <Separator className="w-auto" />}
                <AllergyListRow
                  rowKey={key}
                  number={index + 1}
                  allergy={allergy}
                  categoryMissing={categoryMissing(index)}
                  highlighted={highlightedKeys.has(key) || flashKey === key}
                  onOpen={onOpenKeyChange}
                />
              </div>
            );
          })}
        </div>
      )}
      {allergies.length > 0 && (
        <p className="-mt-1 px-1 text-sm text-muted-foreground">
          {t("tap_allergy_to_edit")}
        </p>
      )}

      <StickyAddBar sticky={allergies.length > 0}>
        <AddAllergySearch
          placeholder={addPlaceholder}
          addedCodes={addedCodes}
          disabled={disabled}
          onSelect={add}
        />
      </StickyAddBar>

      <Drawer
        open={!!openKey && cardIndex >= 0}
        onOpenChange={(open) => {
          if (open) return;
          const close = () => onOpenKeyChange(null);
          if (leaveRef.current) leaveRef.current(close)();
          else close();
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
            <AllergyCard
              key={cardKey}
              leaveRef={leaveRef}
              allergy={allergies[cardIndex]}
              position={cardIndex + 1}
              total={allergies.length}
              onStep={(step) => {
                const next = allergies[cardIndex + step];
                if (next) onOpenKeyChange(allergyKey(next));
              }}
              disabled={rowDisabled(cardIndex)}
              categoryMissing={categoryMissing(cardIndex)}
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
            />
          )}
        </DrawerContent>
      </Drawer>
    </div>
  );
}

// Memoised with a stable onOpen, so editing one allergy in the card doesn't
// re-render every row of the list behind it.
const AllergyListRow = memo(function AllergyListRow({
  rowKey,
  number,
  allergy,
  categoryMissing,
  highlighted,
  onOpen,
}: {
  rowKey: string;
  number: number;
  allergy: AllergyIntoleranceRequest;
  categoryMissing: boolean;
  highlighted: boolean;
  onOpen: (key: string) => void;
}) {
  const { t } = useTranslation();
  const flashClassName = useRowFlashClassName(highlighted);
  const rowRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (highlighted) rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);
  const enteredInError = allergy.verification_status === "entered_in_error";
  const occurrence = parseLocalDate(allergy.last_occurrence);
  const details = [
    occurrence && (
      <span key="occurrence">
        {t("occurrence")}: {formatDateTime(occurrence, "DD MMM YYYY")}
      </span>
    ),
    allergy.note?.trim() && (
      <span key="note" className="font-semibold">
        {t("note")}
      </span>
    ),
  ].filter(Boolean);

  return (
    <Item
      asChild
      className={cn(
        "flex-nowrap items-start gap-2 rounded-none px-2 py-2.5 text-left scroll-my-24 md:px-4 md:py-3.5",
        flashClassName,
      )}
    >
      <button
        ref={rowRef}
        type="button"
        aria-haspopup="dialog"
        onClick={() => onOpen(rowKey)}
      >
        {/* The number sits on the title's first line (leading-6). */}
        <span
          aria-hidden="true"
          className="w-4 shrink-0 text-sm leading-6 text-muted-foreground tabular-nums"
        >
          {number}
        </span>
        <ItemContent className="min-w-0 gap-1">
          <div className="flex min-w-0 items-start gap-2">
            <ItemTitle
              className={cn(
                "min-w-0 flex-1 text-base leading-6 font-semibold wrap-break-word",
                enteredInError && "text-muted-foreground line-through",
              )}
            >
              {allergy.code.display}
            </ItemTitle>
            <span
              className={cn(
                "flex h-6 shrink-0 items-center text-sm font-semibold",
                enteredInError && "text-destructive",
              )}
            >
              {enteredInError ? (
                t("entered_in_error")
              ) : (
                <StatusLabel status={allergy.clinical_status} />
              )}
            </span>
          </div>
          {!enteredInError && (
            // One line under the status: the type, then criticality and
            // verification. Each group stays whole; on a narrow screen the
            // second group moves to its own line instead of being cut off.
            <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm leading-5">
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                {!allergy.id && (
                  <Badge variant="primary" size="sm" className="shrink-0">
                    {t("new")}
                  </Badge>
                )}
                {allergy.category ? (
                  <span className="flex items-center font-medium">
                    <CategoryLabel category={allergy.category} />
                  </span>
                ) : (
                  <span
                    className={cn(
                      categoryMissing
                        ? "font-medium text-destructive"
                        : "text-placeholder-foreground",
                    )}
                  >
                    {t("choose_category")}
                  </span>
                )}
              </span>
              <span className="whitespace-nowrap text-muted-foreground">
                {[t(allergy.criticality), t(allergy.verification_status)].join(
                  " · ",
                )}
              </span>
            </div>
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
      </button>
    </Item>
  );
});

function AddAnotherButton({
  label,
  ...props
}: { label: string } & Omit<ComponentProps<typeof Button>, "aria-label">) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="outline"
      size="xl"
      aria-label={label}
      {...props}
    >
      <Plus aria-hidden="true" data-icon="inline-start" />
      {t("add_another_short")}
    </Button>
  );
}

function AddAllergySearch({
  placeholder,
  disabled,
  onSelect,
  addedCodes,
  footerButton = false,
}: {
  placeholder: string;
  disabled?: boolean;
  onSelect: (code: Code) => void;
  addedCodes: ReadonlySet<string>;
  footerButton?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ValueSetSelect
      system="system-allergy-code"
      placeholder={placeholder}
      title={t("select_allergy")}
      onSelect={onSelect}
      addedCodes={addedCodes}
      drawerOnly
      mobileTrigger={
        footerButton ? (
          <AddAnotherButton label={placeholder} disabled={disabled} />
        ) : (
          <AddConditionTrigger
            label={placeholder}
            aria-label={placeholder}
            disabled={disabled}
          />
        )
      }
    />
  );
}

// gap-2 between the radio and its label on one line; a constant, so the
// check gives the same answer in either layout.
const INLINE_CHOICE_GAP = 8;

/**
 * Whether every choice label in the card fits on the line beside its radio.
 * Each label is measured on one line (set and reset before the browser
 * paints); as soon as one label doesn't fit, every radio group in the card
 * stacks, so all its choice cards share one layout.
 */
function useChoicesFitInline(choicesKey: string) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [inline, setInline] = useState(false);
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const check = () => {
      const fields = container.querySelectorAll<HTMLElement>(
        "[data-choice-field]",
      );
      const fits = Array.from(fields).every((field) => {
        const text = field.querySelector<HTMLElement>("[data-choice-label]");
        const radio = field.querySelector<HTMLElement>(
          "[data-slot=radio-group-item]",
        );
        if (!text || !radio) return true;
        const style = getComputedStyle(field);
        const room =
          field.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight) -
          radio.offsetWidth -
          INLINE_CHOICE_GAP;
        const { whiteSpace, width } = text.style;
        text.style.whiteSpace = "nowrap";
        text.style.width = "max-content";
        const needed = text.getBoundingClientRect().width;
        text.style.whiteSpace = whiteSpace;
        text.style.width = width;
        return needed <= room;
      });
      setInline(fits);
    };
    check();
    // Card widths follow the screen, label widths the loaded font.
    const observer = new ResizeObserver(check);
    observer.observe(container);
    document.fonts.addEventListener("loadingdone", check);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", check);
    };
  }, [choicesKey]);
  return { containerRef, inline };
}

/** One-tap choices laid out as radio cards: the radio beside its label
 *  when every label in the card fits (`inline`), otherwise above it. */
function ChoiceCards<T extends string>({
  ref,
  label,
  options,
  value,
  onChange,
  disabled,
  columns,
  render,
  invalid,
  error,
  inline,
}: {
  ref?: Ref<HTMLDivElement>;
  label: string;
  options: readonly T[];
  value?: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  columns: 2 | 3;
  render: (value: T) => ReactNode;
  invalid?: boolean;
  error?: string;
  inline: boolean;
}) {
  const id = useId();
  return (
    <div ref={ref} className="flex flex-col gap-2 border-t px-1 pt-3 pb-4">
      <span id={`${id}-label`} className="text-sm text-muted-foreground">
        {label}
      </span>
      <RadioGroup
        data-layout={inline ? "inline" : "stacked"}
        aria-labelledby={`${id}-label`}
        aria-invalid={invalid || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        disabled={disabled}
        className={cn("gap-2", columns === 2 ? "grid-cols-2" : "grid-cols-3")}
        value={value ?? ""}
        onValueChange={(next: T) => onChange(next)}
      >
        {options.map((option) => (
          <FieldLabel
            key={option}
            htmlFor={`${id}-${option}`}
            // Stacked cards are top-aligned so a label that wraps ("Unable
            // to Assess") keeps its radio in line with the other cards.
            className={cn(
              "w-full justify-start!",
              invalid && "border-destructive",
            )}
          >
            <Field
              data-choice-field
              orientation="horizontal"
              data-disabled={disabled}
              className={cn(
                inline
                  ? "items-center! gap-2"
                  : "flex-col items-start! gap-1.5",
              )}
            >
              <RadioGroupItem value={option} id={`${id}-${option}`} />
              <span data-choice-label className="min-w-0 text-base font-medium">
                {render(option)}
              </span>
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function AllergyCard({
  allergy,
  position,
  total,
  onStep,
  disabled,
  categoryMissing,
  searchDisabled,
  addPlaceholder,
  addedCodes,
  onAdd,
  onClose,
  onUpdate,
  onRemove,
  leaveRef,
}: {
  allergy: AllergyIntoleranceRequest;
  position: number;
  total: number;
  onStep: (step: -1 | 1) => void;
  disabled: boolean;
  categoryMissing: boolean;
  searchDisabled?: boolean;
  addPlaceholder: string;
  addedCodes: ReadonlySet<string>;
  onAdd: (code: Code) => void;
  onClose: () => void;
  onUpdate: (updates: Partial<AllergyIntoleranceRequest>) => void;
  onRemove: () => void;
  /** Receives the card's leave guard, so a swipe or Esc close is held too. */
  leaveRef: Ref<(leave: () => void) => () => void>;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const saved = !!allergy.id;
  const enteredInError = allergy.verification_status === "entered_in_error";
  const categoryLocked = saved && !!allergy.category;
  // Labels change with the fields shown (a locked category, "entered in
  // error" on a saved record) and the language.
  const { containerRef: choicesRef, inline } = useChoicesFitInline(
    `${categoryLocked}|${saved}|${i18n.language}`,
  );
  const categoryRef = useRef<HTMLDivElement>(null);
  const [warned, setWarned] = useState(false);
  const [occurrenceOpen, setOccurrenceOpen] = useState(false);
  const occurrence = parseLocalDate(allergy.last_occurrence);
  const formatDate = useDateLabel();
  const showCategoryError = (categoryMissing || warned) && !allergy.category;
  // The first try to leave a new allergy without a category keeps the card
  // open and points at the field; a second try leaves (submit still checks).
  const holdForCategory =
    !saved && !allergy.category && !enteredInError && !disabled && !warned;
  const guard = (leave: () => void) => () => {
    if (!holdForCategory) return leave();
    setWarned(true);
    const group = categoryRef.current;
    group?.scrollIntoView({ block: "center", behavior: "smooth" });
    group?.querySelector<HTMLElement>('[role="radio"]')?.focus({
      preventScroll: true,
    });
  };
  useImperativeHandle(leaveRef, () => guard, [holdForCategory]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="@container flex shrink-0 items-center gap-0.5 border-b px-2 pb-1">
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="me-auto min-w-0 shrink"
          onClick={guard(onClose)}
        >
          <ChevronLeft aria-hidden="true" data-icon="inline-start" />
          <span className="truncate">{t("all_allergies")}</span>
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
          onClick={guard(() => onStep(-1))}
        >
          <ChevronUp aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          aria-label={t("next")}
          disabled={position >= total}
          onClick={guard(() => onStep(1))}
        >
          <ChevronDown aria-hidden="true" />
        </Button>
        <ConditionActionsMenu
          saved={saved}
          enteredInError={enteredInError}
          disabled={disabled}
          label={t("more_actions")}
          removeLabel={t("remove_allergy")}
          onMarkInError={() =>
            onUpdate({ verification_status: "entered_in_error" })
          }
          onRemove={onRemove}
          size="icon-lg"
        />
      </div>

      <div
        ref={choicesRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-6"
      >
        <div className="mb-3 flex flex-col items-start gap-1">
          <DrawerTitle
            className={cn(
              "text-lg leading-snug font-bold wrap-anywhere",
              enteredInError && "text-muted-foreground line-through",
            )}
          >
            {allergy.code.display}
          </DrawerTitle>
          {enteredInError && (
            <Badge variant="destructive" size="sm">
              {t("entered_in_error")}
            </Badge>
          )}
        </div>

        {saved && allergy.category ? (
          // A saved category can't change, so this is text, not a field.
          <div className="flex min-h-16 items-center gap-3 border-t px-1 py-2">
            <span className="w-24 shrink-0 text-sm text-muted-foreground">
              {t("category")}
            </span>
            <span className="min-w-0 flex-1 text-right text-base font-medium">
              <CategoryLabel category={allergy.category} />
              <span className="sr-only">, {t("allergy_category_locked")}</span>
            </span>
            <Lock
              aria-hidden="true"
              className="size-5 shrink-0 text-muted-foreground"
            />
          </div>
        ) : (
          <ChoiceCards
            ref={categoryRef}
            label={t("category")}
            options={ALLERGY_CATEGORY}
            columns={2}
            value={allergy.category}
            onChange={(category) => onUpdate({ category })}
            disabled={disabled}
            inline={inline}
            render={(category) => <CategoryLabel category={category} />}
            invalid={showCategoryError}
            error={
              showCategoryError ? t("allergy_category_required") : undefined
            }
          />
        )}

        <ChoiceCards
          label={t("status")}
          options={ALLERGY_CLINICAL_STATUS}
          columns={3}
          value={allergy.clinical_status}
          onChange={(clinical_status) => onUpdate({ clinical_status })}
          disabled={disabled}
          inline={inline}
          render={(status) => t(status)}
        />

        <ChoiceCards
          label={t("criticality")}
          options={ALLERGY_CRITICALITY}
          columns={3}
          value={allergy.criticality as (typeof ALLERGY_CRITICALITY)[number]}
          onChange={(criticality) => onUpdate({ criticality })}
          disabled={disabled}
          inline={inline}
          render={(criticality) => t(criticality)}
        />

        {/* A saved record offers "entered in error" here too, so a mark
            made from the actions menu can be taken back. */}
        <ChoiceCards
          label={t("verification")}
          options={
            saved
              ? [...ALLERGY_VERIFICATION_ORDER, "entered_in_error" as const]
              : ALLERGY_VERIFICATION_ORDER
          }
          columns={2}
          value={allergy.verification_status}
          onChange={(verification_status) => onUpdate({ verification_status })}
          disabled={disabled}
          inline={inline}
          render={(status) => t(status)}
        />

        <div className="flex flex-col gap-1.5 border-t px-1 pt-3 pb-4">
          <span
            id={`${id}-occurrence`}
            className="text-sm text-muted-foreground"
          >
            {t("occurrence")}
          </span>
          {/* Looks like the date field; the picker opens in a nested drawer. */}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-labelledby={`${id}-occurrence ${id}-occurrence-value`}
            disabled={disabled}
            onClick={() => setOccurrenceOpen(true)}
            className={cn(
              fieldTriggerLayout,
              fieldTriggerSurface,
              triggerFocus,
              "w-full justify-start font-normal",
              !occurrence && "text-placeholder-foreground",
            )}
          >
            <CalendarIcon aria-hidden="true" className="size-4 shrink-0" />
            <span id={`${id}-occurrence-value`} className="truncate">
              {occurrence ? formatDate(occurrence) : t("select_date")}
            </span>
          </button>
        </div>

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
            value={allergy.note || ""}
            onChange={(e) => onUpdate({ note: e.target.value })}
            disabled={disabled}
          />
        </div>
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-2 border-t bg-background px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {holdForCategory ? (
          <AddAnotherButton
            label={addPlaceholder}
            disabled={searchDisabled}
            onClick={guard(() => {})}
          />
        ) : (
          <AddAllergySearch
            footerButton
            placeholder={addPlaceholder}
            addedCodes={addedCodes}
            disabled={searchDisabled}
            onSelect={onAdd}
          />
        )}
        <Button type="button" size="xl" onClick={guard(onClose)}>
          {t("done")}
        </Button>
      </div>

      {/* Rendered inside the card's drawer, so it nests on top of it. */}
      <Drawer open={occurrenceOpen} onOpenChange={setOccurrenceOpen}>
        <DrawerContent>
          {/* Keyed by opening, so it starts on the quick picks each time. */}
          {occurrenceOpen && (
            <DatePresetPicker
              title={t("occurrence")}
              description={allergy.code.display ?? ""}
              value={allergy.last_occurrence}
              currentLabel={t("allergy_occurrence_current")}
              onPick={(last_occurrence) => {
                onUpdate({ last_occurrence });
                setOccurrenceOpen(false);
              }}
              onClear={() => onUpdate({ last_occurrence: undefined })}
              onClose={() => setOccurrenceOpen(false)}
            />
          )}
        </DrawerContent>
      </Drawer>
    </div>
  );
}
