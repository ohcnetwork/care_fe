import { ChevronDown, Pill } from "lucide-react";
import {
  KeyboardEvent,
  ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { Avatar } from "@/components/Common/Avatar";
import UserSelector from "@/components/Common/UserSelector";
import {
  isNewMedicationRow,
  nextDosageStep,
  numberDosageSteps,
  sharedNewRowRequester,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";
import { StickyAddBar } from "@/components/Questionnaire/QuestionTypes/StickyAddBar";

import { Code } from "@/types/base/code/code";
import {
  INACTIVE_MEDICATION_STATUSES,
  MedicationRequestCreate,
} from "@/types/emr/medicationRequest/medicationRequest";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";
import { QuestionValidationError } from "@/types/questionnaire/batch";
import { UserReadMinimal } from "@/types/user/user";

import { formatName } from "@/Utils/utils";

import { DesktopMedicationPicker } from "./DesktopMedicationPicker";
import { DesktopMedicationRows } from "./DesktopMedicationRows";
import { DesktopOptionsSheet, OptionsTarget } from "./DesktopOptionsSheet";

/** The "Already in the list" toast, one at a time. */
const ALREADY_LISTED_TOAST = "medication-already-in-list";

/** How long "Already in the list" stays on a medicine picked again. */
const DUPLICATE_NOTICE_MS = 3500;

interface MedicationRequestDesktopProps {
  medications: MedicationRequestCreate[];
  questionId: string;
  errors?: QuestionValidationError[];
  disabled?: boolean;
  facilityId?: string;
  /** False while editing an existing prescription: nothing can be added. */
  canAdd: boolean;
  /** Open the add picker on load while nothing is prescribed. */
  autoOpenAdd?: boolean;
  addPlaceholder: string;
  /** The prescription's note. */
  note?: ReactNode;
  /** Left of the requester row: what opens the prescription note. */
  noteToggle?: ReactNode;
  /** A row the form added (from history or a template) to make active, with
   *  its first dose focused. A new object asks again for the same row. */
  focusRow?: { index: number } | null;
  /** Called once `focusRow` is taken, so it isn't taken again when the
   *  table is shown again (after the phone layout, say). */
  onFocusRowDone?: () => void;
  /** Adds a medicine and returns its index. */
  onAddProduct: (product: ProductKnowledgeBase) => number;
  onAddCode: (code: Code) => number;
  onUpdate: (index: number, updates: Partial<MedicationRequestCreate>) => void;
  /** Asks to remove (the form confirms first). */
  onRemove: (index: number) => void;
  onAddToTemplate?: (medication: MedicationRequestCreate) => void;
  onCopyRequesterToAll: (user: UserReadMinimal) => void;
}

const FOCUSABLE =
  "button:not(:disabled), textarea:not(:disabled), input:not(:disabled)";

function isTypingTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target.tagName))
  );
}

/** The nearest ancestor of `element` that scrolls vertically. */
function scrollParentOf(element: HTMLElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (
      /(auto|scroll)/.test(getComputedStyle(node).overflowY) &&
      node.scrollHeight > node.clientHeight
    ) {
      return node;
    }
  }
  return null;
}

/**
 * Scrolls `field` into view, then further up when the sticky add bar covers
 * its medicine, so the whole medicine shows above the bar where it fits.
 */
function revealField(field: HTMLElement, bar: HTMLElement | null) {
  field.scrollIntoView({ block: "nearest" });
  if (!bar) return;
  const parent = scrollParentOf(field);
  const row = (field.closest("tbody") ?? field).getBoundingClientRect();
  const top = parent?.getBoundingClientRect().top ?? 0;
  const gap = 12;
  // Keep the field itself on screen when its medicine is taller than the view.
  const overlap = Math.min(
    row.bottom - bar.getBoundingClientRect().top + gap,
    field.getBoundingClientRect().top - top - gap,
  );
  if (overlap <= 0) return;
  if (parent) parent.scrollBy({ top: overlap });
  else window.scrollBy({ top: overlap });
}

/** The index of the medicine an element sits in. */
function rowIndexOf(target: EventTarget | null) {
  const key =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey
      : undefined;
  return key === undefined ? undefined : Number(key);
}

/** What the medicine is: shared by two rows of the same medicine. */
const contentKey = (medication: MedicationRequestCreate) =>
  `${medication.id ?? ""}|${medication.requested_product ?? ""}|${medication.medication?.code ?? ""}`;

/**
 * Tells rows apart when the list shifts under the same index: by row key, so
 * a medicine added twice keeps two. A row without one yet goes by its content.
 */
const medicationKey = (medication?: MedicationRequestCreate) =>
  medication ? (medication.row_key ?? contentKey(medication)) : "";

/** Whether `medication` is the row `key` was taken from. */
const matchesKey = (medication: MedicationRequestCreate, key: string) =>
  medication.row_key === key || contentKey(medication) === key;

const isInactive = (medication: MedicationRequestCreate) =>
  INACTIVE_MEDICATION_STATUSES.includes(
    medication.status as (typeof INACTIVE_MEDICATION_STATUSES)[number],
  );

/**
 * The medication request form from md up: a table with a row per dose line,
 * a side sheet with the fields a prescription rarely needs, and the search
 * that adds a medicine below it.
 *
 * Medicine takes the space the fixed-width columns leave; in a container
 * under 64rem each medicine stacks into a bordered card with a two-column
 * grid, as Diagnosis does. Focusing any part of a medicine makes it the
 * active row. Alt+↑/↓ moves to the same field of the medicine above or below,
 * Alt+Backspace removes it (after the form confirms), and Esc goes back to
 * the search.
 */
export function MedicationRequestDesktop({
  medications,
  questionId,
  errors,
  disabled,
  facilityId,
  canAdd,
  autoOpenAdd,
  addPlaceholder,
  note,
  noteToggle,
  focusRow,
  onFocusRowDone,
  onAddProduct,
  onAddCode,
  onUpdate,
  onRemove,
  onAddToTemplate,
  onCopyRequesterToAll,
}: MedicationRequestDesktopProps) {
  const { t } = useTranslation();
  const baseId = useId();
  const searchId = `${baseId}-search`;
  const requesterLabelId = `${baseId}-requester`;
  const gridRef = useRef<HTMLDivElement>(null);
  const addBarRef = useRef<HTMLDivElement>(null);
  const idPrefix = (index: number) => `${baseId}-med-${index}`;
  const doseId = (index: number, step: number) =>
    `${idPrefix(index)}-${step}-dose`;

  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  // An active row shows its note field even when empty. A press elsewhere
  // moves focus before its click lands, so the row it leaves keeps an empty
  // note until the click is done: the rows below must not move under it.
  const activeRef = useRef<number | null>(null);
  const pointerDown = useRef(false);
  const [heldIndex, setHeldIndex] = useState<number | null>(null);
  const activate = useCallback((next: number | null) => {
    const previous = activeRef.current;
    activeRef.current = next;
    if (pointerDown.current && previous !== null && previous !== next) {
      setHeldIndex(previous);
    }
    setActiveIndex(next);
  }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const press = () => {
      pointerDown.current = true;
    };
    const release = () => {
      pointerDown.current = false;
      // After the click that follows the release.
      clearTimeout(timer);
      timer = setTimeout(() => setHeldIndex(null));
    };
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("pointerup", release, true);
    document.addEventListener("pointercancel", release, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("pointerup", release, true);
      document.removeEventListener("pointercancel", release, true);
    };
  }, []);
  // The duplicate notice and the options sheet follow a medicine, not its
  // index: removing one above it must not move them to another medicine.
  const [duplicateKey, setDuplicateKey] = useState<string | null>(null);
  const [optionsSelection, setOptionsSelection] = useState<{
    key: string;
    step: number;
  } | null>(null);
  const optionsIndex = optionsSelection
    ? medications.findIndex((medication) =>
        matchesKey(medication, optionsSelection.key),
      )
    : -1;
  // Closed once its medicine is gone from the list.
  const optionsTarget: OptionsTarget | null =
    optionsSelection && optionsIndex >= 0
      ? { index: optionsIndex, step: optionsSelection.step }
      : null;
  const optionsReturnRef = useRef<HTMLElement | null>(null);
  const duplicateTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The field to focus once the medicine or dose line it belongs to renders.
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingFocus.current) return;
    const field = document.getElementById(pendingFocus.current);
    if (!field) return;
    pendingFocus.current = null;
    field.focus();
    // A product starts with a dose: typing replaces it.
    if (field instanceof HTMLInputElement) field.select();
    revealField(field, addBarRef.current);
  });

  // The options button to return to, found once a removed dose line is gone.
  const pendingOptionsReturn = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingOptionsReturn.current) return;
    const button = document.querySelector<HTMLElement>(
      `[data-options-step="${pendingOptionsReturn.current}"]`,
    );
    if (!button) return;
    pendingOptionsReturn.current = null;
    optionsReturnRef.current = button;
  });

  useEffect(() => () => clearTimeout(duplicateTimer.current), []);

  const errorFor = (index: number) => (fieldKey: string) => {
    const error = errors?.find(
      (entry) =>
        entry.question_id === questionId &&
        entry.field_key === fieldKey &&
        entry.index === index,
    );
    return error ? error.error || error.msg || t("field_required") : undefined;
  };

  // ─── Adding ─────────────────────────────────────────────────────────────
  const isActive = (entry: MedicationRequestCreate) =>
    entry.status !== "entered_in_error";
  const productIndex = (product: ProductKnowledgeBase) =>
    medications.findIndex(
      (entry) => isActive(entry) && entry.requested_product === product.id,
    );
  const codeIndex = (code: Code) =>
    medications.findIndex(
      (entry) =>
        isActive(entry) &&
        !entry.requested_product &&
        entry.medication?.code === code.code,
    );

  const focusDose = (index: number, step: number) => {
    activate(index);
    pendingFocus.current = doseId(index, step);
  };
  const focusAddedRow = useEffectEvent((index: number) => {
    focusDose(index, 0);
    onFocusRowDone?.();
  });
  useEffect(() => {
    if (focusRow) focusAddedRow(focusRow.index);
  }, [focusRow]);

  // Checked again on adding: Add again runs from a toast, which can outlast
  // the form being enabled.
  const addProduct = (product: ProductKnowledgeBase) => {
    if (disabled || !canAdd) return;
    focusDose(onAddProduct(product), 0);
  };
  const addCode = (code: Code) => {
    if (disabled || !canAdd) return;
    focusDose(onAddCode(code), 0);
  };
  // For an Add again that runs after other edits: an adder from an earlier
  // render would write that render's list back.
  const latestAdd = useRef<{
    addProduct: typeof addProduct;
    addCode: typeof addCode;
  } | null>({ addProduct, addCode });
  useEffect(() => {
    latestAdd.current = { addProduct, addCode };
  });
  // Crossing the md breakpoint swaps this layout for the other, and its adders
  // stop following the list: close the toast and drop its Add again.
  useEffect(
    () => () => {
      toast.dismiss(ALREADY_LISTED_TOAST);
      latestAdd.current = null;
    },
    [],
  );

  const showExisting = (index: number, addAgain: () => void) => {
    toast.info(t("medication_already_in_list"), {
      id: ALREADY_LISTED_TOAST,
      action: { label: t("add_again"), onClick: addAgain },
    });
    clearTimeout(duplicateTimer.current);
    setDuplicateKey(medicationKey(medications[index]));
    duplicateTimer.current = setTimeout(
      () => setDuplicateKey(null),
      DUPLICATE_NOTICE_MS,
    );
    focusDose(index, 0);
  };

  const pickProduct = (product: ProductKnowledgeBase) => {
    const existing = productIndex(product);
    if (existing >= 0) {
      return showExisting(existing, () =>
        latestAdd.current?.addProduct(product),
      );
    }
    addProduct(product);
  };

  const pickCode = (code: Code) => {
    const existing = codeIndex(code);
    if (existing >= 0) {
      return showExisting(existing, () => latestAdd.current?.addCode(code));
    }
    addCode(code);
  };

  // ─── Dose lines ─────────────────────────────────────────────────────────
  const addStep = (index: number) => {
    const medication = medications[index];
    const step = medication.dosage_instruction.length;
    onUpdate(index, {
      dosage_instruction: numberDosageSteps([
        ...medication.dosage_instruction,
        nextDosageStep(medication.dosage_instruction.at(-1)),
      ]),
    });
    focusDose(index, step);
  };

  const removeStep = (index: number, step: number) => {
    const medication = medications[index];
    if (medication.dosage_instruction.length <= 1) return;
    onUpdate(index, {
      dosage_instruction: numberDosageSteps(
        medication.dosage_instruction.filter((_, i) => i !== step),
      ),
      // Keep the copied-dates markers pointing at the same instructions.
      unconfirmed_period_indexes: medication.unconfirmed_period_indexes
        ?.filter((i) => i !== step)
        .map((i) => (i > step ? i - 1 : i)),
    });
    if (optionsTarget?.index === index) {
      // The sheet stays on its line, which moves up when one above it goes;
      // the line before it when it is the one removed.
      const shown = optionsTarget.step;
      const next =
        step < shown
          ? shown - 1
          : step === shown
            ? Math.max(0, step - 1)
            : shown;
      setOptionsSelection({ key: medicationKey(medication), step: next });
      // Its button may have moved or gone: find it after rendering.
      pendingOptionsReturn.current = `${idPrefix(index)}-${next}`;
    }
    focusDose(index, Math.max(0, step - 1));
  };

  // ─── More options ───────────────────────────────────────────────────────
  const changeOptionsTarget = (target: OptionsTarget | null) => {
    setOptionsSelection(
      target && {
        key: medicationKey(medications[target.index]),
        step: target.step,
      },
    );
    if (!target) return;
    activate(target.index);
    // Closing the sheet returns to the options button of the line it shows.
    optionsReturnRef.current =
      document.querySelector<HTMLElement>(
        `[data-options-step="${idPrefix(target.index)}-${target.step}"]`,
      ) ?? optionsReturnRef.current;
  };

  // ─── Requester for all ──────────────────────────────────────────────────
  // Only medicines being prescribed now take it: saved orders keep theirs.
  const hasNewRows = medications.some(isNewMedicationRow);
  const sharedRequester = sharedNewRowRequester(medications);

  // ─── Row focus and keys ─────────────────────────────────────────────────
  const moveTo = (index: number, col: string, step?: string) => {
    activate(index);
    // After the row renders as active: its note preview becomes a field.
    requestAnimationFrame(() => {
      const row = gridRef.current?.querySelector(`[data-row-key="${index}"]`);
      const inColumn = `[data-col="${col}"] :is(${FOCUSABLE})`;
      // The same dose line where the medicine has one, else its first.
      const control =
        (step !== undefined
          ? row?.querySelector<HTMLElement>(`[data-step="${step}"] ${inColumn}`)
          : null) ??
        row?.querySelector<HTMLElement>(inColumn) ??
        row?.querySelector<HTMLElement>(
          `[data-col="dose"] :is(${FOCUSABLE})`,
        ) ??
        row?.querySelector<HTMLElement>(FOCUSABLE);
      if (!control) return;
      control.focus();
      revealField(control, addBarRef.current);
    });
  };

  // Focus outside the table and its popups ends the active row.
  useEffect(() => {
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target as Element | null;
      if (
        target &&
        !gridRef.current?.contains(target) &&
        !target.closest?.('[data-slot$="-content"]')
      ) {
        activate(null);
      }
    };
    document.addEventListener("focusin", handleFocusIn);
    return () => document.removeEventListener("focusin", handleFocusIn);
  }, [activate]);

  const handleKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.altKey || event.metaKey || event.ctrlKey) return;
    const index = rowIndexOf(event.target);
    if (index === undefined) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const next = index + (event.key === "ArrowUp" ? -1 : 1);
      if (next < 0 || next >= medications.length) return;
      const target = event.target as Element;
      const col =
        target.closest<HTMLElement>("[data-col]")?.dataset.col ?? "dose";
      const step = target.closest<HTMLElement>("[data-step]")?.dataset.step;
      moveTo(next, col, step);
    } else if (
      event.key === "Backspace" &&
      !isTypingTarget(event.target) &&
      !disabled &&
      !isInactive(medications[index])
    ) {
      event.preventDefault();
      event.stopPropagation();
      // The form asks before removing.
      onRemove(index);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Popups render in portals; their keys still bubble here through React.
    if (!gridRef.current?.contains(event.target as Node)) return;
    if (event.key === "Escape" && !event.defaultPrevented) {
      // Escape leaves the active row; only once none is active does it
      // reach the form, which it minimizes.
      if (activeIndex !== null) event.preventDefault();
      activate(null);
      document.getElementById(searchId)?.focus();
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p role="status" className="sr-only">
        {t("medicines_in_request", { count: medications.length })}
      </p>
      {medications.length > 0 && (
        <div
          ref={gridRef}
          className="@container @max-4xl:[&_[data-slot=table-container]]:overflow-visible @max-4xl:[&_[data-slot=table-container]]:border-0"
          onKeyDownCapture={handleKeyDownCapture}
          onKeyDown={handleKeyDown}
        >
          <Table className="table-fixed @max-4xl:block">
            <TableHeader className="@max-4xl:hidden">
              <TableRow>
                {/* Below a 72rem table the number moves in front of the
                    name, leaving the medicine room from a 960px screen up.
                    Its column stays, at no width: hidden, the footer's
                    span would add an empty column at the end instead. */}
                <TableHead className="w-10 border-e text-center @max-6xl:invisible @max-6xl:w-0 @max-6xl:overflow-hidden @max-6xl:border-e-0 @max-6xl:p-0">
                  {t("sl_no")}
                </TableHead>
                {/* From a 72rem table up, as in the template, the medicine
                    keeps a fifth and the instructions take what is left. */}
                <TableHead className="border-e @6xl:w-1/5">
                  {t("medicine")}
                </TableHead>
                {/* As narrow as a dose range, its short unit and the add
                    step button allow: "250–500 mg", "1–2 tablets". */}
                <TableHead className="w-48 border-e">
                  {t("dose")}
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                </TableHead>
                <TableHead className="w-40 border-e @6xl:w-44">
                  {t("frequency")}
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                </TableHead>
                {/* Fixed dates: "28 Nov – 2 Dec", and from a 72rem table
                    "28 Dec 2026 – 2 Jan 2027". */}
                <TableHead className="w-44 border-e @6xl:w-60">
                  {t("duration")}
                </TableHead>
                <TableHead className="w-36 border-e @6xl:w-auto">
                  {t("instructions")}
                </TableHead>
                <TableHead className="w-26">
                  <span className="sr-only">{t("actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            {medications.map((medication, index) => (
              <DesktopMedicationRows
                key={medication.row_key ?? medication.id ?? index}
                medication={medication}
                index={index}
                idPrefix={idPrefix(index)}
                active={activeIndex === index}
                duplicate={
                  duplicateKey !== null && matchesKey(medication, duplicateKey)
                }
                disabled={disabled}
                inactive={isInactive(medication)}
                errorFor={errorFor(index)}
                noteHeld={heldIndex === index}
                optionsStep={
                  optionsTarget?.index === index ? optionsTarget.step : null
                }
                onActivate={() => activate(index)}
                onUpdate={(updates) => onUpdate(index, updates)}
                onAddStep={() => addStep(index)}
                onRemoveStep={(step) => removeStep(index, step)}
                onOpenOptions={(step, trigger) => {
                  optionsReturnRef.current = trigger;
                  changeOptionsTarget({ index, step });
                }}
                onAddToTemplate={
                  onAddToTemplate
                    ? () => onAddToTemplate(medication)
                    : undefined
                }
                onRemove={() => onRemove(index)}
              />
            ))}
            {/* The requester sits with the medicines it applies to. */}
            <TableFooter className="font-normal @max-4xl:block @max-4xl:border-t-0 @max-4xl:bg-transparent">
              <TableRow className="hover:bg-transparent @max-4xl:block">
                <TableCell
                  colSpan={7}
                  className="p-2 @max-4xl:block @max-4xl:p-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    {noteToggle}
                    {hasNewRows && (
                      <div
                        role="group"
                        aria-labelledby={requesterLabelId}
                        className="ms-auto flex flex-wrap items-center gap-x-1 gap-y-2"
                      >
                        <span
                          id={requesterLabelId}
                          className="text-sm font-medium"
                        >
                          {t("requester_for_all_entries")}
                        </span>
                        {/* Just the person: a tertiary button that opens the list. */}
                        <UserSelector
                          selected={sharedRequester}
                          onChange={onCopyRequesterToAll}
                          placeholder={t("select_requester")}
                          facilityId={facilityId}
                          disabled={disabled}
                          contentClassName="w-72"
                          trigger={
                            <Button
                              type="button"
                              variant="tertiary"
                              size="sm"
                              disabled={disabled}
                              className="max-w-80 gap-2 px-2"
                            >
                              {sharedRequester ? (
                                <>
                                  <Avatar
                                    imageUrl={
                                      sharedRequester.profile_picture_url
                                    }
                                    name={formatName(sharedRequester, true)}
                                    className="size-6"
                                  />
                                  <span className="truncate font-medium">
                                    {formatName(sharedRequester)}
                                  </span>
                                </>
                              ) : (
                                <span className="text-placeholder-foreground">
                                  {t("select_requester")}
                                </span>
                              )}
                              <ChevronDown
                                aria-hidden="true"
                                data-icon="inline-end"
                                className="text-muted-foreground"
                              />
                            </Button>
                          }
                        />
                      </div>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
      {!medications.length && !canAdd && (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Pill aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{t("no_medications")}</EmptyTitle>
            <EmptyDescription>
              {t("no_medications_prescribed")}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {note}
      {/* As in the CareUI template, the add field stays at the bottom of
          the screen while the list scrolls past. */}
      {canAdd && (
        <StickyAddBar sticky={medications.length > 0} barRef={addBarRef}>
          <DesktopMedicationPicker
            id={searchId}
            placeholder={addPlaceholder}
            disabled={disabled}
            facilityId={facilityId}
            isProductListed={(product) => productIndex(product) >= 0}
            isCodeListed={(code) => codeIndex(code) >= 0}
            onPickProduct={pickProduct}
            onPickCode={pickCode}
            autoOpen={autoOpenAdd && !disabled && medications.length === 0}
          />
        </StickyAddBar>
      )}
      <DesktopOptionsSheet
        medications={medications}
        target={optionsTarget}
        onTargetChange={changeOptionsTarget}
        disabled={disabled}
        facilityId={facilityId}
        isInactive={isInactive}
        onUpdate={onUpdate}
        returnFocusRef={optionsReturnRef}
      />
    </div>
  );
}
