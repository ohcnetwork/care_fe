import { Check, Lock } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Indicator } from "@/components/ui/indicator";
import {
  popoverListLabel,
  popoverListRowHeight,
} from "@/components/ui/popover-list-styles";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

import { BodySiteSelect } from "@/components/Questionnaire/BodySiteSelect";
import { AssignCodeButton } from "@/components/Questionnaire/QuestionTypes/AssignCodeButton";
import { OnsetDateField } from "@/components/Questionnaire/QuestionTypes/condition/OnsetDateField";
import { useDateLabel } from "@/components/ui/date-picker-parts";

import { dateQueryString } from "@/Utils/utils";
import { cn } from "@/lib/utils";
import type { Code } from "@/types/base/code/code";

import { ConditionActionsMenu } from "./ConditionActionsMenu";
import {
  CONDITION_KINDS,
  CONDITION_SEVERITY_ORDER,
  CONDITION_STATUS_GROUPS,
  CONDITION_STATUS_TONE,
  CONDITION_VERIFICATION_ORDER,
  ConditionClinicalStatus,
  ConditionKind,
  ConditionRequest,
  ConditionSeverity,
  ConditionUpdate,
  ConditionVerificationStatus,
  conditionKey,
  onsetDate,
} from "./conditionDisplay";

interface ConditionQuestionTableProps {
  kind: ConditionKind;
  conditions: ConditionRequest[];
  rowDisabled: (index: number) => boolean;
  /** Key of a just-added row. It becomes the active row (outlined, its note
   *  a field) while focus stays where the pick was made. */
  highlightKey: string | null;
  /** Called once the table has taken `highlightKey`, so the host can clear
   *  it and the same key can be highlighted again later. */
  onHighlightHandled: () => void;
  onUpdate: (index: number, updates: ConditionUpdate) => void;
  onRemove: (index: number) => void;
  onReplaceCode: (index: number, code: Code) => boolean;
  isAssigned: (condition: ConditionRequest) => boolean;
  /** Esc, or removing the last row, hands focus back, e.g. to the search. */
  onLeave: () => void;
}

/** A cell's column, marked on the cell as `data-col`. */
type Column =
  | "site"
  | "status"
  | "onset"
  | "severity"
  | "verification"
  | "actions"
  | "note";

const FOCUSABLE = "button:not(:disabled), textarea:not(:disabled), input";

/** The popups a row's fields open: pickers, Selects, the ⋯ menu, and a
 *  picker's confirmation. They render in portals, outside the table, but a
 *  press or focus in one still belongs to the row. Only these count: pages
 *  mark other containers "-content" too, such as the tab panel holding the
 *  whole form. */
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

/** The row key of the diagnosis or symptom an element sits in. */
function rowKeyOf(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey
    : undefined;
}

/**
 * Desktop diagnoses or symptoms: one table row each, with its note on a
 * second row. The name takes the space the fixed-width columns leave; in a
 * container under 64rem (where it would get less than about 13rem) each row
 * stacks into a bordered card with a two-column grid.
 *
 * Focus works on rows: focusing or clicking any part of a row makes it the
 * active row (tinted and outlined), whose note becomes a field. A row just
 * added is active too, until focus or a click goes elsewhere.
 * Alt+↑/↓ moves to the same field in the row above or below, Alt+Backspace
 * removes the row, and Esc leaves the table.
 */
export function ConditionQuestionTable({
  kind,
  conditions,
  rowDisabled,
  highlightKey,
  onHighlightHandled,
  onUpdate,
  onRemove,
  onReplaceCode,
  isAssigned,
  onLeave,
}: ConditionQuestionTableProps) {
  const { t } = useTranslation();
  const gridRef = useRef<HTMLDivElement>(null);
  // The table mounts with the first row added, already active.
  const [activeKey, setActiveKey] = useState<string | null>(highlightKey);
  const [focusTarget, setFocusTarget] = useState<{
    key: string;
    col: Column;
  } | null>(null);
  const lastColRef = useRef<Column>("site");

  // A just-added row is the active one.
  const [addedKey, setAddedKey] = useState(highlightKey);
  if (highlightKey !== addedKey) {
    setAddedKey(highlightKey);
    if (highlightKey) setActiveKey(highlightKey);
  }
  // Taken; the host clears it, so adding the same code again (after
  // removing it) highlights its row again.
  useEffect(() => {
    if (highlightKey) onHighlightHandled();
  }, [highlightKey, onHighlightHandled]);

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
          ) ??
          row?.querySelector<HTMLElement>(
            `[data-col="site"] :is(${FOCUSABLE})`,
          );
        control?.focus();
        control?.scrollIntoView({ block: "nearest" });
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [focusTarget]);

  // Changing the active row shows or hides note lines, moving the rows below.
  // While a pointer is down, the change waits for its release, so the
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
        // A click that closes a popup keeps its row active.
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
      // A pending move into a row must not pull focus back.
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

  /** The nearest editable row from `index` in `step`'s direction. */
  const editableFrom = (index: number, step: 1 | -1) => {
    for (let at = index + step; at >= 0 && at < conditions.length; at += step) {
      if (!rowDisabled(at)) return conditions[at];
    }
    return undefined;
  };

  const remove = (index: number) => {
    const target = editableFrom(index, 1) ?? editableFrom(index, -1);
    onRemove(index);
    // A saved record stays as entered in error, so focus moves on to the
    // same field of the next row, as it does when a new one is deleted.
    if (!target) {
      setActiveKey(null);
      onLeave();
      return;
    }
    const key = conditionKey(target);
    setActiveKey(key);
    setFocusTarget({
      key,
      col: lastColRef.current === "note" ? "actions" : lastColRef.current,
    });
  };

  const replaceCode = (index: number, code: Code) => {
    const condition = conditions[index];
    if (!onReplaceCode(index, code)) return;
    // An unsaved row is keyed by its code: keep it active. The
    // button goes once coded, so focus moves to the next field.
    const nextKey = condition.id ?? conditionKey({ code });
    setActiveKey(nextKey);
    setFocusTarget({ key: nextKey, col: "site" });
  };

  // Both question hosts close over the current list. Keep one set of event
  // handlers for all rows, forwarding edits to the latest committed render.
  const latest = useRef({ onUpdate, remove, replaceCode });
  useLayoutEffect(() => {
    latest.current = { onUpdate, remove, replaceCode };
  });
  const actions = useMemo(
    () => ({
      activate: setActiveKey,
      update: (index: number, updates: ConditionUpdate) =>
        latest.current.onUpdate(index, updates),
      remove: (index: number) => latest.current.remove(index),
      replaceCode: (index: number, code: Code) =>
        latest.current.replaceCode(index, code),
    }),
    [],
  );

  // Refresh onset labels and date bounds if the tab crosses midnight or changes zones.
  const dateContext = [
    dateQueryString(new Date()),
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  ].join("/");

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
      // Capture: a Select opens on Alt+Arrow before a bubbling handler runs.
      onKeyDownCapture={(event) => {
        const key = rowKeyOf(event.target);
        const index = conditions.findIndex((c) => conditionKey(c) === key);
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
              ?.dataset.col ?? "site";
          setActiveKey(conditionKey(target));
          setFocusTarget({ key: conditionKey(target), col: col as Column });
        } else if (
          event.key === "Backspace" &&
          !isTypingTarget(event.target) &&
          !rowDisabled(index)
        ) {
          event.preventDefault();
          event.stopPropagation();
          // Holding the keys down removes one row, not one per repeat.
          if (!event.repeat) remove(index);
        }
      }}
      onKeyDown={(event) => {
        // Popups render in portals; their keys still bubble here through React.
        if (!gridRef.current?.contains(event.target as Node)) return;
        if (event.key === "Escape" && !event.defaultPrevented) {
          setActiveKey(null);
          onLeave();
        }
      }}
      onClick={(event) => {
        // A click on a cell's padding focuses its field. The number and the
        // name take focus themselves, so the next Tab reaches the body site.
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
      <Table className="table-fixed @max-4xl:block">
        <TableHeader className="@max-4xl:hidden">
          <TableRow>
            {/* Below a 72rem table the number moves in front of the name,
                leaving the name room from a 960px screen up. */}
            <TableHead className="w-10 border-r text-center @max-6xl:hidden">
              {t("sl_no")}
            </TableHead>
            <TableHead className="border-r">
              {t(CONDITION_KINDS[kind].label)}
            </TableHead>
            <TableHead className="w-40 border-r @6xl:w-44">
              {t("body_site")}
            </TableHead>
            {/* Room for "Recurrence" beside its dot. */}
            <TableHead className="w-38 border-r">{t("status")}</TableHead>
            <TableHead className="w-32 border-r @5xl:w-40">
              {t("onset")}
            </TableHead>
            <TableHead className="w-30 border-r">{t("severity")}</TableHead>
            <TableHead className="w-32 border-r @6xl:w-36">
              {t("verification")}
            </TableHead>
            <TableHead className="w-14">
              <span className="sr-only">{t("actions")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        {conditions.map((condition, index) => {
          const key = conditionKey(condition);
          return (
            <ConditionTableRow
              key={key}
              kind={kind}
              rowKey={key}
              number={index + 1}
              condition={condition}
              disabled={rowDisabled(index)}
              active={activeKey === key}
              actions={actions}
              assigned={isAssigned(condition)}
              dateContext={dateContext}
            />
          );
        })}
      </Table>
    </div>
  );
}

/** A cell's field name, shown only when the row stacks and the header hides.
 *  Its id also names the cell's trigger, with the value: "Status Active". */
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

/** Cells are bordered between columns; stacked, they lose the borders. */
const cellClassName =
  "border-r align-top @max-4xl:block @max-4xl:border-r-0 @max-4xl:p-0";

const ConditionTableRow = memo(function ConditionTableRow({
  kind,
  rowKey,
  number,
  condition,
  disabled,
  active,
  actions,
  assigned,
}: {
  kind: ConditionKind;
  rowKey: string;
  number: number;
  condition: ConditionRequest;
  disabled: boolean;
  /** The row being worked on: tinted, outlined, its note a field. */
  active: boolean;
  dateContext: string;
  actions: {
    activate: (key: string) => void;
    update: ConditionQuestionTableProps["onUpdate"];
    remove: ConditionQuestionTableProps["onRemove"];
    replaceCode: (index: number, code: Code) => void;
  };
  assigned: boolean;
}) {
  const { t } = useTranslation();
  const index = number - 1;
  const onUpdate = (updates: ConditionUpdate) => actions.update(index, updates);
  const formatDate = useDateLabel();
  const id = useId();
  // Controlled, so Tab in the open picker can close it (see below).
  const [siteOpen, setSiteOpen] = useState(false);
  const siteCellRef = useRef<HTMLTableCellElement>(null);
  const saved = !!condition.id;
  const onset = onsetDate(condition);
  // The note is a field on the active row and text on others; a row without
  // one has no second line until it's active.
  const showNote = active || !!condition.note;

  return (
    <TableBody
      data-row-key={rowKey}
      data-active={active || undefined}
      className={cn(
        "not-last:border-b @max-4xl:relative @max-4xl:block @max-4xl:rounded-lg @max-4xl:border @max-4xl:not-last:mb-3",
        "data-active:bg-primary-50 data-active:outline-2 data-active:-outline-offset-3 data-active:outline-primary",
        disabled && "pointer-events-none opacity-40",
      )}
    >
      <TableRow className="@max-4xl:grid @max-4xl:grid-cols-2 @max-4xl:gap-3 @max-4xl:border-0 @max-4xl:p-3">
        {/* The number and the name span the note row below them. */}
        <TableCell
          data-row-head
          // Focusable by click only; the row's outline shows the focus.
          tabIndex={-1}
          rowSpan={showNote ? 2 : undefined}
          className={cn(
            cellClassName,
            // Hidden at every width below 72rem: the cell's own
            // `@max-4xl:block` would otherwise show it again in the cards.
            "cursor-pointer outline-none py-3 text-center text-muted-foreground tabular-nums @max-6xl:hidden @max-4xl:hidden",
          )}
        >
          {number}.
        </TableCell>
        <TableCell
          data-row-head
          // Focusable by click only; the row's outline shows the focus.
          tabIndex={-1}
          rowSpan={showNote ? 2 : undefined}
          className={cn(
            cellClassName,
            "cursor-pointer outline-none whitespace-normal @max-4xl:col-span-full @max-4xl:pr-12",
          )}
        >
          <p className="py-1 font-semibold wrap-anywhere">
            <span className="me-1.5 hidden font-normal text-muted-foreground tabular-nums @max-6xl:inline">
              {number}.
            </span>
            <span>{condition.code.display}</span>
          </p>
          <AssignCodeButton
            system={CONDITION_KINDS[kind].system}
            code={condition.code}
            onSelect={(code) => actions.replaceCode(index, code)}
            disabled={
              disabled || condition.verification_status === "entered_in_error"
            }
            className="mt-1 mb-1"
          />
          {assigned && (
            <Badge variant="success" size="sm" className="mt-1 mb-1">
              <Check aria-hidden="true" data-icon="inline-start" />
              {t("assigned")}
            </Badge>
          )}
        </TableCell>

        <TableCell
          ref={siteCellRef}
          data-col="site"
          className={cn(cellClassName, "@max-4xl:col-span-full")}
          // The picker renders in a portal; its keys still pass through here.
          // Tab in it moves from the search to its Clear (an unsaved site),
          // then closes it and focuses the field, as Esc does, instead of
          // moving through the picker's other buttons or out of the page.
          onKeyDownCapture={(event) => {
            if (
              event.key !== "Tab" ||
              !siteOpen ||
              siteCellRef.current?.contains(event.target as Node)
            ) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            const clear = (event.target as Element)
              .closest('[data-slot="popover-content"]')
              ?.querySelector<HTMLElement>('[data-slot="body-site-clear"]');
            if (clear && !event.shiftKey && event.target !== clear) {
              clear.focus();
              return;
            }
            setSiteOpen(false);
            requestAnimationFrame(() =>
              siteCellRef.current
                ?.querySelector<HTMLElement>(FOCUSABLE)
                ?.focus(),
            );
          }}
        >
          <StackedLabel>{t("body_site")}</StackedLabel>
          <BodySiteSelect
            field
            value={condition.body_site}
            clearable={!saved}
            onChange={(body_site) => onUpdate({ body_site })}
            disabled={disabled}
            modal={false}
            open={siteOpen}
            onOpenChange={setSiteOpen}
          />
        </TableCell>

        <TableCell data-col="status" className={cellClassName}>
          <StackedLabel id={`${id}-status`}>{t("status")}</StackedLabel>
          <Select
            modal={false}
            value={condition.clinical_status}
            onValueChange={(value: ConditionClinicalStatus) =>
              onUpdate({ clinical_status: value })
            }
            disabled={disabled}
          >
            <SelectTrigger
              className="w-full"
              aria-labelledby={`${id}-status ${id}-status-value`}
            >
              <SelectValue id={`${id}-status-value`} />
            </SelectTrigger>
            <SelectContent>
              {CONDITION_STATUS_GROUPS.map(({ label, statuses }) => (
                <SelectGroup key={label}>
                  <SelectLabel className={popoverListLabel}>
                    {t(label)}
                  </SelectLabel>
                  {statuses.map((status) => (
                    <SelectItem
                      key={status}
                      value={status}
                      textValue={t(status)}
                      description={t(`condition_status_${status}_description`)}
                      className={popoverListRowHeight}
                    >
                      <Indicator
                        variant="outlined"
                        tone={CONDITION_STATUS_TONE[status]}
                        className="self-center"
                      />
                      {t(status)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </TableCell>

        <TableCell data-col="onset" className={cellClassName}>
          <StackedLabel id={`${id}-onset`}>{t("onset")}</StackedLabel>
          {saved ? (
            // Saved onsets can't change, so this is text rather than a field.
            <p className="flex h-10 min-w-0 items-center gap-2 px-1 text-sm text-muted-foreground">
              <Lock aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">
                {onset ? formatDate(onset) : "-"}
                <span className="sr-only">, {t("condition_onset_locked")}</span>
              </span>
            </p>
          ) : (
            <OnsetDateField
              value={onset}
              onChange={(date) =>
                onUpdate({ onset: { onset_datetime: dateQueryString(date) } })
              }
              disabled={disabled}
              labelId={`${id}-onset`}
            />
          )}
        </TableCell>

        <TableCell data-col="severity" className={cellClassName}>
          <StackedLabel id={`${id}-severity`}>{t("severity")}</StackedLabel>
          <Select
            modal={false}
            value={condition.severity ?? ""}
            onValueChange={(value: ConditionSeverity) =>
              onUpdate({ severity: value })
            }
            disabled={disabled}
          >
            <SelectTrigger
              className="w-full"
              aria-labelledby={`${id}-severity ${id}-severity-value`}
            >
              <SelectValue
                id={`${id}-severity-value`}
                placeholder={t("choose_severity")}
              />
            </SelectTrigger>
            <SelectContent>
              {/* The group insets the rows from the popup's edges. */}
              <SelectGroup>
                {CONDITION_SEVERITY_ORDER.map((severity) => (
                  <SelectItem
                    key={severity}
                    value={severity}
                    className={popoverListRowHeight}
                  >
                    {t(severity)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </TableCell>

        <TableCell data-col="verification" className={cellClassName}>
          <StackedLabel id={`${id}-verification`}>
            {t("verification")}
          </StackedLabel>
          <Select
            modal={false}
            value={condition.verification_status}
            onValueChange={(value: ConditionVerificationStatus) =>
              onUpdate({ verification_status: value })
            }
            disabled={disabled}
          >
            <SelectTrigger
              className="w-full"
              aria-labelledby={`${id}-verification ${id}-verification-value`}
            >
              <SelectValue id={`${id}-verification-value`} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {CONDITION_VERIFICATION_ORDER.map((status) => (
                  <SelectItem
                    key={status}
                    value={status}
                    textValue={t(status)}
                    description={t(
                      `condition_verification_${status}_description`,
                    )}
                    className={popoverListRowHeight}
                  >
                    {t(status)}
                  </SelectItem>
                ))}
              </SelectGroup>
              {/* Only a saved record can be marked entered in error: a group
                  of its own, set apart by the group's border. */}
              {saved && (
                <SelectGroup>
                  <SelectItem
                    value="entered_in_error"
                    textValue={t("entered_in_error")}
                    description={t(
                      "condition_verification_entered_in_error_description",
                    )}
                    className={cn(
                      popoverListRowHeight,
                      "text-destructive focus:text-destructive **:data-[slot=select-item-description]:text-destructive",
                    )}
                  >
                    {t("entered_in_error")}
                  </SelectItem>
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
        </TableCell>

        <TableCell
          data-col="actions"
          className="text-center align-top @max-4xl:absolute @max-4xl:top-2 @max-4xl:right-2 @max-4xl:p-0"
        >
          <ConditionActionsMenu
            saved={saved}
            enteredInError={
              condition.verification_status === "entered_in_error"
            }
            disabled={disabled}
            label={t("actions")}
            removeLabel={t(CONDITION_KINDS[kind].removeLabel)}
            onMarkInError={() =>
              onUpdate({ verification_status: "entered_in_error" })
            }
            onRemove={() => actions.remove(index)}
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
              name={condition.code.display ?? ""}
              note={condition.note}
              active={active}
              disabled={disabled}
              onActivate={() => actions.activate(rowKey)}
              onChange={(note) => onUpdate({ note })}
            />
          </TableCell>
        </TableRow>
      )}
    </TableBody>
  );
});

/** The active row's note is a field; other rows show it as "Note: …" text,
 *  which opens the field with the caret at the end. */
function NoteField({
  name,
  note,
  active,
  disabled,
  onActivate,
  onChange,
}: {
  name: string;
  note?: string;
  active: boolean;
  disabled: boolean;
  onActivate: () => void;
  onChange: (note: string) => void;
}) {
  const { t } = useTranslation();
  const [focusOnMount, setFocusOnMount] = useState(false);
  const focusAtEnd = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  if (!active && note) {
    return (
      <button
        type="button"
        data-note-preview
        disabled={disabled}
        className="flex w-full cursor-text items-center rounded-sm px-2.5 py-0.5 text-left text-sm whitespace-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        onClick={() => {
          setFocusOnMount(true);
          onActivate();
        }}
      >
        <span className="flex-1 wrap-anywhere">
          <span className="font-medium">{t("note")}:</span> {note}
        </span>
        <span className="sr-only">{t("note_for", { name })}</span>
      </button>
    );
  }

  return (
    <Textarea
      rows={1}
      aria-label={t("note_for", { name })}
      placeholder={t("add_note")}
      value={note || ""}
      ref={focusOnMount ? focusAtEnd : undefined}
      onBlur={() => setFocusOnMount(false)}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      className="min-h-10 resize-none bg-background"
    />
  );
}
