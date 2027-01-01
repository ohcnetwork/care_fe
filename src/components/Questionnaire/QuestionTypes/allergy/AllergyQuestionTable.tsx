import { Lock } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { DatePickerSingle } from "@/components/ui/date-picker-single";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { ConditionActionsMenu } from "@/components/Questionnaire/QuestionTypes/condition/ConditionActionsMenu";
import { NoteField } from "@/components/Questionnaire/QuestionTypes/condition/ConditionQuestionTable";

import { dateQueryString, parseLocalDate } from "@/Utils/utils";
import { cn } from "@/lib/utils";
import type { AllergyIntoleranceRequest } from "@/types/emr/allergyIntolerance/allergyIntolerance";

import {
  CategoryLabel,
  CategorySelect,
  CriticalitySelect,
  StatusSelect,
  VerificationSelect,
  allergyKey,
  useRowFlashClassName,
} from "./allergyFields";

type Column =
  | "category"
  | "status"
  | "criticality"
  | "verification"
  | "occurrence"
  | "actions"
  | "note";

const FOCUSABLE = "button:not(:disabled), textarea:not(:disabled), input";

/** Popups a row's fields open. They render in portals, outside the table,
 *  but a press or focus in one still belongs to the row. */
const ROW_POPUPS = [
  "popover-content",
  "select-content",
  "dropdown-menu-content",
  "alert-dialog-content",
]
  .map((slot) => `[data-slot="${slot}"]`)
  .join(", ");

function isTypingTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target.tagName))
  );
}

function rowKeyOf(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey
    : undefined;
}

interface AllergyQuestionTableProps {
  allergies: AllergyIntoleranceRequest[];
  rowDisabled: (index: number) => boolean;
  /** The row's category failed submit validation. */
  categoryMissing: (index: number) => boolean;
  /** Key of a row lit up because its allergy was picked again. */
  flashKey: string | null;
  /** Key of a just-added row: it becomes the active row and, still without
   *  a category, opens its category list. */
  highlightKey: string | null;
  onHighlightHandled: () => void;
  onUpdate: (
    index: number,
    updates: Partial<AllergyIntoleranceRequest>,
  ) => void;
  onRemove: (index: number) => void;
  /** Esc, removing the last row, or choosing a just-added row's category
   *  hands focus back to the search. */
  onLeave: () => void;
}

/**
 * Desktop allergies, worked as the diagnosis table is: one table row each,
 * its note on a second row. Focusing or clicking any part of a row makes it
 * the active row (tinted and outlined), whose note becomes a field; a row
 * just added is active too. Alt+↑/↓ moves to the same field in the row above
 * or below, Alt+Backspace removes the row, and Esc leaves the table. In a
 * container under 64rem each row stacks into a card.
 */
export function AllergyQuestionTable({
  allergies,
  rowDisabled,
  categoryMissing,
  flashKey,
  highlightKey,
  onHighlightHandled,
  onUpdate,
  onRemove,
  onLeave,
}: AllergyQuestionTableProps) {
  const { t } = useTranslation();
  const gridRef = useRef<HTMLDivElement>(null);
  const [activeKey, setActiveKey] = useState<string | null>(highlightKey);
  const [focusTarget, setFocusTarget] = useState<{
    key: string;
    col: Column;
  } | null>(null);
  const lastColRef = useRef<Column>("category");
  // The just-added row whose category list is open: choosing one returns
  // to the search, ready for the next allergy.
  const [categoryOpenKey, setCategoryOpenKey] = useState<string | null>(null);

  // A just-added row still without a category, whose list opens next.
  const [pendingCategoryKey, setPendingCategoryKey] = useState<string | null>(
    null,
  );
  const [addedKey, setAddedKey] = useState<string | null>(null);
  if (highlightKey !== addedKey) {
    setAddedKey(highlightKey);
    if (highlightKey) {
      setActiveKey(highlightKey);
      const added = allergies.find((a) => allergyKey(a) === highlightKey);
      if (added && !added.category) setPendingCategoryKey(highlightKey);
    }
  }
  useEffect(() => {
    if (highlightKey) onHighlightHandled();
  }, [highlightKey, onHighlightHandled]);

  // A new row left without a category is flagged at once, not only on save.
  const [leftWithoutCategory, setLeftWithoutCategory] = useState<
    ReadonlySet<string>
  >(new Set());
  const [previousActiveKey, setPreviousActiveKey] = useState(activeKey);
  if (activeKey !== previousActiveKey) {
    setPreviousActiveKey(activeKey);
    const left = allergies.find((a) => allergyKey(a) === previousActiveKey);
    if (left && !left.id && !left.category && previousActiveKey) {
      setLeftWithoutCategory(
        new Set(leftWithoutCategory).add(previousActiveKey),
      );
    }
  }
  useEffect(() => {
    if (!pendingCategoryKey) return;
    // After the search's popup has closed and let go of focus.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        setPendingCategoryKey(null);
        setCategoryOpenKey(pendingCategoryKey);
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [pendingCategoryKey]);

  // Wait two frames, so a closing popup doesn't take focus back.
  useEffect(() => {
    if (!focusTarget) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const row = gridRef.current?.querySelector(
          `[data-row-key="${CSS.escape(focusTarget.key)}"]`,
        );
        const control =
          row?.querySelector<HTMLElement>(
            `[data-col="${focusTarget.col}"] :is(${FOCUSABLE})`,
          ) ?? row?.querySelector<HTMLElement>(`[data-col] :is(${FOCUSABLE})`);
        control?.focus();
        control?.scrollIntoView({ block: "nearest" });
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [focusTarget]);

  // Changing the active row shows or hides note lines, moving the rows
  // below; while a pointer is down the change waits for its release, so the
  // layout doesn't move under a click.
  const pointerDownRef = useRef(false);
  const pendingKeyRef = useRef<string | null | undefined>(undefined);
  const activate = useCallback((key: string | null) => {
    if (pointerDownRef.current) pendingKeyRef.current = key;
    else setActiveKey(key);
  }, []);

  // Focus or a click outside the table and its popups ends the active row.
  useEffect(() => {
    const isOutside = (target: Element | null) =>
      !!target &&
      !gridRef.current?.contains(target) &&
      !target.closest?.(ROW_POPUPS);
    const handlePointerDown = (event: PointerEvent) => {
      pointerDownRef.current = true;
      pendingKeyRef.current = undefined;
      if (
        isOutside(event.target as Element) &&
        !gridRef.current?.querySelector('[aria-expanded="true"]')
      ) {
        pendingKeyRef.current = null;
      }
    };
    const handlePointerUp = () => {
      pointerDownRef.current = false;
      const pending = pendingKeyRef.current;
      pendingKeyRef.current = undefined;
      if (pending !== undefined) setActiveKey(pending);
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (!isOutside(event.target as Element)) return;
      activate(null);
      setFocusTarget(null);
    };
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("pointerup", handlePointerUp, true);
    window.addEventListener("pointercancel", handlePointerUp, true);
    document.addEventListener("focusin", handleFocusIn);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("pointerup", handlePointerUp, true);
      window.removeEventListener("pointercancel", handlePointerUp, true);
      document.removeEventListener("focusin", handleFocusIn);
    };
  }, [activate]);

  const editableFrom = (index: number, step: 1 | -1) => {
    for (let at = index + step; at >= 0 && at < allergies.length; at += step) {
      if (!rowDisabled(at)) return allergies[at];
    }
    return undefined;
  };

  const remove = (index: number) => {
    const target = editableFrom(index, 1) ?? editableFrom(index, -1);
    onRemove(index);
    if (!target) {
      setActiveKey(null);
      onLeave();
      return;
    }
    const key = allergyKey(target);
    setActiveKey(key);
    setFocusTarget({
      key,
      col: lastColRef.current === "note" ? "actions" : lastColRef.current,
    });
  };

  // Rows are memoised, so their callbacks stay the same across renders and
  // read the latest state from here: typing in one row's note re-renders
  // only that row.
  const latest = useRef({ categoryOpenKey, onUpdate, onLeave, remove });
  useLayoutEffect(() => {
    latest.current = { categoryOpenKey, onUpdate, onLeave, remove };
  });
  const handleCategoryOpenChange = useCallback(
    (key: string, open: boolean, escaped: boolean) => {
      if (open) return;
      const opened = latest.current.categoryOpenKey === key;
      // Closing the list a new row opened: back to the search once chosen,
      // the row staying active; otherwise left here.
      setCategoryOpenKey(null);
      // Esc on that list leaves the row even when the list never took
      // focus (still in the search), where the table's own Esc handling
      // doesn't see the key.
      if (opened && escaped) {
        setActiveKey(null);
        latest.current.onLeave();
      }
    },
    [],
  );
  const handleUpdate = useCallback(
    (
      index: number,
      key: string,
      updates: Partial<AllergyIntoleranceRequest>,
    ) => {
      const { onUpdate, onLeave, categoryOpenKey } = latest.current;
      onUpdate(index, updates);
      if (updates.category && categoryOpenKey === key) {
        setCategoryOpenKey(null);
        requestAnimationFrame(() => {
          onLeave();
          setActiveKey(key);
        });
      }
    },
    [],
  );
  const handleRemove = useCallback(
    (index: number) => latest.current.remove(index),
    [],
  );

  return (
    <div
      ref={gridRef}
      className="@container @max-4xl:[&_[data-slot=table-container]]:overflow-visible @max-4xl:[&_[data-slot=table-container]]:border-0"
      onFocusCapture={(event) => {
        const col = (event.target as Element).closest<HTMLElement>("[data-col]")
          ?.dataset.col as Column | undefined;
        if (col) lastColRef.current = col;
        if ((event.target as Element).closest("[data-note-preview]")) return;
        const key = rowKeyOf(event.target);
        if (key) activate(key);
      }}
      onKeyDownCapture={(event) => {
        const key = rowKeyOf(event.target);
        const index = allergies.findIndex((a) => allergyKey(a) === key);
        if (index < 0 || !event.altKey || event.metaKey || event.ctrlKey) {
          return;
        }
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          event.stopPropagation();
          const target = editableFrom(index, event.key === "ArrowUp" ? -1 : 1);
          if (!target) return;
          const col =
            (event.target as Element).closest<HTMLElement>("[data-col]")
              ?.dataset.col ?? "category";
          setActiveKey(allergyKey(target));
          setFocusTarget({ key: allergyKey(target), col: col as Column });
        } else if (
          event.key === "Backspace" &&
          !isTypingTarget(event.target) &&
          !rowDisabled(index)
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) remove(index);
        }
      }}
      onKeyDown={(event) => {
        if (!gridRef.current?.contains(event.target as Node)) return;
        if (event.key === "Escape" && !event.defaultPrevented) {
          setActiveKey(null);
          onLeave();
        }
      }}
      onClick={(event) => {
        // A click on a cell's padding focuses its field.
        const target = event.target as Element;
        const cell = target.closest("td");
        if (!cell || !event.currentTarget.contains(cell)) return;
        const key = rowKeyOf(cell);
        if (!key) return;
        setActiveKey(key);
        if (cell.hasAttribute("data-row-head")) return;
        if (target.closest(`${FOCUSABLE}, [role="combobox"], a`)) return;
        cell.querySelector<HTMLElement>(FOCUSABLE)?.focus();
      }}
    >
      <Table
        aria-label={t("allergy_intolerance")}
        className="table-fixed @max-4xl:block"
      >
        <TableHeader className="@max-4xl:hidden">
          <TableRow>
            <TableHead className="w-10 border-r text-center @max-6xl:hidden">
              {t("sl_no")}
            </TableHead>
            <TableHead className="border-r">{t("allergy")}</TableHead>
            <TableHead className="w-44 border-r">{t("category")}</TableHead>
            <TableHead className="w-32 border-r">{t("status")}</TableHead>
            <TableHead className="w-32 border-r">{t("criticality")}</TableHead>
            <TableHead className="w-32 border-r @6xl:w-36">
              {t("verification")}
            </TableHead>
            <TableHead className="w-36 border-r">{t("occurrence")}</TableHead>
            <TableHead className="w-14">
              <span className="sr-only">{t("actions")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        {allergies.map((allergy, index) => {
          const key = allergyKey(allergy);
          return (
            <AllergyTableRow
              key={key}
              rowKey={key}
              index={index}
              allergy={allergy}
              disabled={rowDisabled(index)}
              categoryMissing={
                categoryMissing(index) || leftWithoutCategory.has(key)
              }
              active={activeKey === key}
              flashing={flashKey === key}
              onActivate={setActiveKey}
              categoryOpen={categoryOpenKey === key}
              onCategoryOpenChange={handleCategoryOpenChange}
              onUpdate={handleUpdate}
              onRemove={handleRemove}
            />
          );
        })}
      </Table>
    </div>
  );
}

function StackedLabel({ id, children }: { id?: string; children: string }) {
  return (
    <span
      id={id}
      aria-hidden="true"
      className="mb-1 hidden text-xs font-medium text-muted-foreground @max-4xl:block"
    >
      {children}
    </span>
  );
}

const cellClassName =
  "border-r align-top @max-4xl:block @max-4xl:border-r-0 @max-4xl:p-0";
// Stacked as a card: category, status and criticality three to a line,
// verification and occurrence two; a narrow card puts two on every line.
const threeUpCell = "@max-4xl:col-span-2 @max-lg:col-span-3";
const twoUpCell = "@max-4xl:col-span-3";

const AllergyTableRow = memo(function AllergyTableRow({
  rowKey,
  index,
  allergy,
  disabled,
  categoryMissing,
  active,
  flashing,
  onActivate,
  categoryOpen,
  onCategoryOpenChange,
  onUpdate,
  onRemove,
}: {
  rowKey: string;
  index: number;
  allergy: AllergyIntoleranceRequest;
  disabled: boolean;
  categoryMissing: boolean;
  active: boolean;
  flashing: boolean;
  onActivate: (key: string) => void;
  categoryOpen: boolean;
  onCategoryOpenChange: (key: string, open: boolean, escaped: boolean) => void;
  onUpdate: (
    index: number,
    key: string,
    updates: Partial<AllergyIntoleranceRequest>,
  ) => void;
  onRemove: (index: number) => void;
}) {
  const { t } = useTranslation();
  const number = index + 1;
  const update = (updates: Partial<AllergyIntoleranceRequest>) =>
    onUpdate(index, rowKey, updates);
  const id = useId();
  const saved = !!allergy.id;
  const enteredInError = allergy.verification_status === "entered_in_error";
  const showNote = active || !!allergy.note;
  const [categoryListOpen, setCategoryListOpen] = useState(false);
  const flashClassName = useRowFlashClassName(flashing);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  useEffect(() => {
    if (flashing) bodyRef.current?.scrollIntoView({ block: "nearest" });
  }, [flashing]);

  return (
    <TableBody
      ref={bodyRef}
      data-row-key={rowKey}
      data-active={active || undefined}
      className={cn(
        "not-last:border-b @max-4xl:relative @max-4xl:block @max-4xl:rounded-lg @max-4xl:border @max-4xl:not-last:mb-3",
        "data-active:bg-primary-50 data-active:outline-2 data-active:-outline-offset-3 data-active:outline-primary",
        flashClassName,
        disabled && "pointer-events-none opacity-40",
      )}
    >
      <TableRow className="@max-4xl:grid @max-4xl:grid-cols-6 @max-4xl:gap-3 @max-4xl:border-0 @max-4xl:p-3">
        <TableCell
          data-row-head
          tabIndex={-1}
          rowSpan={showNote ? 2 : undefined}
          className={cn(
            cellClassName,
            "cursor-pointer py-3 text-center text-muted-foreground tabular-nums outline-none @max-6xl:hidden @max-4xl:hidden",
          )}
        >
          {number}.
        </TableCell>
        <TableCell
          data-row-head
          tabIndex={-1}
          rowSpan={showNote ? 2 : undefined}
          className={cn(
            cellClassName,
            "cursor-pointer whitespace-normal outline-none @max-4xl:col-span-full @max-4xl:pr-12",
          )}
        >
          <p
            className={cn(
              "py-1 font-semibold wrap-anywhere",
              enteredInError && "text-muted-foreground line-through",
            )}
          >
            <span className="me-1.5 hidden font-normal text-muted-foreground tabular-nums @max-6xl:inline">
              {number}.
            </span>
            <span>{allergy.code.display}</span>
          </p>
        </TableCell>

        <TableCell
          data-col="category"
          className={cn(cellClassName, threeUpCell)}
        >
          <StackedLabel>{t("category")}</StackedLabel>
          {saved && allergy.category ? (
            // A saved category can't change: text, not a field.
            <p className="flex h-10 min-w-0 items-center gap-2 px-1 text-sm">
              <CategoryLabel category={allergy.category} />
              <Lock
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
              <span className="sr-only">{t("allergy_category_locked")}</span>
            </p>
          ) : (
            <>
              <span id={`${id}-category`} className="sr-only">
                {t("category")}
              </span>
              <CategorySelect
                labelId={`${id}-category`}
                value={allergy.category}
                onChange={(category) => update({ category })}
                disabled={disabled}
                invalid={categoryMissing && !allergy.category}
                open={categoryOpen || categoryListOpen}
                onOpenChange={(open, escaped) => {
                  setCategoryListOpen(open);
                  if (!open) onCategoryOpenChange(rowKey, false, escaped);
                }}
              />
              {categoryMissing && !allergy.category && (
                <p className="mt-1 text-xs text-destructive">
                  {t("allergy_category_required")}
                </p>
              )}
            </>
          )}
        </TableCell>

        <TableCell data-col="status" className={cn(cellClassName, threeUpCell)}>
          <StackedLabel>{t("status")}</StackedLabel>
          <span id={`${id}-status`} className="sr-only">
            {t("status")}
          </span>
          <StatusSelect
            labelId={`${id}-status`}
            value={allergy.clinical_status}
            onChange={(clinical_status) => update({ clinical_status })}
            disabled={disabled}
          />
        </TableCell>

        <TableCell
          data-col="criticality"
          className={cn(cellClassName, threeUpCell)}
        >
          <StackedLabel>{t("criticality")}</StackedLabel>
          <span id={`${id}-criticality`} className="sr-only">
            {t("criticality")}
          </span>
          <CriticalitySelect
            labelId={`${id}-criticality`}
            value={allergy.criticality}
            onChange={(criticality) => update({ criticality })}
            disabled={disabled}
          />
        </TableCell>

        <TableCell
          data-col="verification"
          className={cn(cellClassName, twoUpCell)}
        >
          <StackedLabel>{t("verification")}</StackedLabel>
          <span id={`${id}-verification`} className="sr-only">
            {t("verification")}
          </span>
          <VerificationSelect
            labelId={`${id}-verification`}
            saved={saved}
            value={allergy.verification_status}
            onChange={(verification_status) => update({ verification_status })}
            disabled={disabled}
          />
        </TableCell>

        <TableCell
          data-col="occurrence"
          className={cn(cellClassName, twoUpCell)}
        >
          <StackedLabel>{t("occurrence")}</StackedLabel>
          <span id={`${id}-occurrence`} className="sr-only">
            {t("occurrence")}
          </span>
          <DatePickerSingle
            aria-labelledby={`${id}-occurrence`}
            value={parseLocalDate(allergy.last_occurrence)}
            onChange={(date) =>
              update({
                last_occurrence: date ? dateQueryString(date) : undefined,
              })
            }
            placeholder={t("select_date")}
            disableFuture
            disabled={disabled}
            className="w-full min-w-0"
          />
        </TableCell>

        <TableCell
          data-col="actions"
          className="text-center align-top @max-4xl:absolute @max-4xl:top-2 @max-4xl:right-2 @max-4xl:p-0"
        >
          <ConditionActionsMenu
            saved={saved}
            enteredInError={enteredInError}
            disabled={disabled}
            label={t("actions")}
            removeLabel={t("remove_allergy")}
            onMarkInError={() =>
              update({ verification_status: "entered_in_error" })
            }
            onRemove={() => onRemove(index)}
          />
        </TableCell>
      </TableRow>

      {showNote && (
        <TableRow className="border-0 @max-4xl:block @max-4xl:px-3 @max-4xl:pb-3">
          <TableCell
            data-col="note"
            colSpan={6}
            className="p-2 whitespace-normal @max-4xl:block @max-4xl:p-0"
          >
            <NoteField
              name={allergy.code.display ?? ""}
              note={allergy.note}
              active={active}
              disabled={disabled}
              onActivate={() => onActivate(rowKey)}
              onChange={(note) => update({ note })}
            />
          </TableCell>
        </TableRow>
      )}
    </TableBody>
  );
});
