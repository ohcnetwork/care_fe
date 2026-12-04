import { Ban, CircleMinus, Ellipsis, Lock } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Indicator } from "@/components/ui/indicator";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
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
import { OnsetDateField } from "@/components/Questionnaire/QuestionTypes/diagnosis/OnsetDateField";
import { useDateLabel } from "@/components/ui/date-picker-parts";

import { dateQueryString } from "@/Utils/utils";
import { cn } from "@/lib/utils";
import {
  DIAGNOSIS_VERIFICATION_STATUS,
  DiagnosisClinicalStatus,
  DiagnosisRequest,
  DiagnosisSeverity,
  DiagnosisVerificationStatus,
} from "@/types/emr/diagnosis/diagnosis";

import {
  DIAGNOSIS_SEVERITY_ORDER,
  DIAGNOSIS_STATUS_GROUPS,
  DIAGNOSIS_STATUS_TONE,
  diagnosisKey,
  onsetDate,
} from "./diagnosisDisplay";

interface DiagnosisQuestionTableProps {
  diagnoses: DiagnosisRequest[];
  rowDisabled: (index: number) => boolean;
  /** Key of a just-added row: its body site picker opens as it mounts. */
  openSiteFor: string | null;
  onSiteOpenHandled: () => void;
  onUpdate: (index: number, updates: Partial<DiagnosisRequest>) => void;
  onRemove: (index: number) => void;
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

function isTypingTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target.tagName))
  );
}

/** The row key of the diagnosis an element sits in. */
function rowKeyOf(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey
    : undefined;
}

/**
 * Desktop diagnoses: one table row per diagnosis, with its note on a second
 * row. Diagnosis takes the space the fixed-width columns leave; in a container
 * under 64rem (where it would get less than about 13rem) each diagnosis
 * stacks into a bordered card with a two-column grid.
 *
 * Focus works on rows: focusing or clicking any part of a diagnosis makes it
 * the active row (tinted and outlined), whose note becomes a field.
 * Alt+↑/↓ moves to the same field in the row above or below, Alt+Backspace
 * removes the row, and Esc leaves the table.
 */
export function DiagnosisQuestionTable({
  diagnoses,
  rowDisabled,
  openSiteFor,
  onSiteOpenHandled,
  onUpdate,
  onRemove,
  onLeave,
}: DiagnosisQuestionTableProps) {
  const { t } = useTranslation();
  const gridRef = useRef<HTMLDivElement>(null);
  // The table mounts with the first diagnosis added, already active.
  const [activeKey, setActiveKey] = useState<string | null>(openSiteFor);
  const [focusTarget, setFocusTarget] = useState<{
    key: string;
    col: Column;
  } | null>(null);
  const lastColRef = useRef<Column>("site");

  // A just-added row is the active one.
  const [addedKey, setAddedKey] = useState(openSiteFor);
  if (openSiteFor !== addedKey) {
    setAddedKey(openSiteFor);
    if (openSiteFor) setActiveKey(openSiteFor);
  }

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
      !target.closest?.('[data-slot$="-content"]');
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
      if (isOutside(event.target as Element)) activate(null);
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

  const remove = (index: number) => {
    const target = diagnoses[index + 1] ?? diagnoses[index - 1];
    onRemove(index);
    // A saved diagnosis stays as entered in error, so focus moves on to the
    // same field of the next row, as it does when a new one is deleted.
    if (!target) {
      setActiveKey(null);
      onLeave();
      return;
    }
    const key = diagnosisKey(target);
    setActiveKey(key);
    setFocusTarget({
      key,
      col: lastColRef.current === "note" ? "actions" : lastColRef.current,
    });
  };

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
        const index = diagnoses.findIndex((d) => diagnosisKey(d) === key);
        if (index < 0 || !event.altKey || event.metaKey || event.ctrlKey) {
          return;
        }
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          event.stopPropagation();
          const target = diagnoses[index + (event.key === "ArrowUp" ? -1 : 1)];
          if (!target) return;
          const col =
            (event.target as Element).closest<HTMLElement>("[data-col]")
              ?.dataset.col ?? "site";
          setActiveKey(diagnosisKey(target));
          setFocusTarget({ key: diagnosisKey(target), col: col as Column });
        } else if (
          event.key === "Backspace" &&
          !isTypingTarget(event.target) &&
          !rowDisabled(index)
        ) {
          event.preventDefault();
          event.stopPropagation();
          remove(index);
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
                leaving the diagnosis room from a 960px screen up. */}
            <TableHead className="w-10 border-r text-center @max-6xl:hidden">
              {t("sl_no")}
            </TableHead>
            <TableHead className="border-r">{t("diagnosis")}</TableHead>
            <TableHead className="w-40 border-r @6xl:w-44">
              {t("body_site")}
            </TableHead>
            {/* Room for "Recurrence" beside its dot. */}
            <TableHead className="w-38 border-r">{t("status")}</TableHead>
            <TableHead className="w-32 border-r @6xl:w-34">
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
        {diagnoses.map((diagnosis, index) => {
          const key = diagnosisKey(diagnosis);
          return (
            <DiagnosisTableRow
              key={key}
              rowKey={key}
              number={index + 1}
              diagnosis={diagnosis}
              disabled={rowDisabled(index)}
              active={activeKey === key}
              onActivate={() => setActiveKey(key)}
              openSite={openSiteFor === key}
              onSiteClosed={() => {
                if (openSiteFor === key) onSiteOpenHandled();
              }}
              onUpdate={(updates) => onUpdate(index, updates)}
              onRemove={() => remove(index)}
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

function DiagnosisTableRow({
  rowKey,
  number,
  diagnosis,
  disabled,
  active,
  onActivate,
  openSite,
  onSiteClosed,
  onUpdate,
  onRemove,
}: {
  rowKey: string;
  number: number;
  diagnosis: DiagnosisRequest;
  disabled: boolean;
  /** The row being worked on: tinted, outlined, its note a field. */
  active: boolean;
  onActivate: () => void;
  openSite: boolean;
  onSiteClosed: () => void;
  onUpdate: (updates: Partial<DiagnosisRequest>) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const formatDate = useDateLabel();
  const id = useId();
  // A new row mounts with its body site picker open; Esc or a pick closes it.
  const [siteOpen, setSiteOpen] = useState(openSite);
  const siteCellRef = useRef<HTMLTableCellElement>(null);
  const saved = !!diagnosis.id;
  const onset = onsetDate(diagnosis);
  // A saved diagnosis can't be deleted, only marked entered in error; a new
  // one is removed. Once marked, the Verification field can take it back.
  const canMarkInError =
    saved && diagnosis.verification_status !== "entered_in_error";
  // The note is a field on the active row and text on others; a row without
  // one has no second line until it's active.
  const showNote = active || !!diagnosis.note;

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
            "cursor-pointer outline-none py-3 text-center text-muted-foreground tabular-nums @max-6xl:hidden",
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
            {diagnosis.code.display}
          </p>
        </TableCell>

        <TableCell
          ref={siteCellRef}
          data-col="site"
          className={cn(cellClassName, "@max-4xl:col-span-full")}
          // The picker renders in a portal; its keys still pass through here.
          // Tab in it closes it and focuses the field, as Esc does, instead of
          // moving into the picker's buttons or out of the page.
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
            setSiteOpen(false);
            onSiteClosed();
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
            value={diagnosis.body_site}
            clearable={!saved}
            onChange={(body_site) => onUpdate({ body_site })}
            disabled={disabled}
            modal={false}
            open={siteOpen}
            onOpenChange={(open) => {
              setSiteOpen(open);
              if (!open) onSiteClosed();
            }}
          />
        </TableCell>

        <TableCell data-col="status" className={cellClassName}>
          <StackedLabel id={`${id}-status`}>{t("status")}</StackedLabel>
          <Select
            modal={false}
            value={diagnosis.clinical_status}
            onValueChange={(value: DiagnosisClinicalStatus) =>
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
              {DIAGNOSIS_STATUS_GROUPS.map(({ label, statuses }) => (
                <SelectGroup key={label}>
                  <SelectLabel>{t(label)}</SelectLabel>
                  {statuses.map((status) => (
                    <SelectItem
                      key={status}
                      value={status}
                      textValue={t(status)}
                      description={t(`diagnosis_status_${status}_description`)}
                    >
                      <Indicator
                        variant="outlined"
                        tone={DIAGNOSIS_STATUS_TONE[status]}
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
                <span className="sr-only">, {t("diagnosis_onset_locked")}</span>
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
            value={diagnosis.severity ?? ""}
            onValueChange={(value: DiagnosisSeverity) =>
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
              {DIAGNOSIS_SEVERITY_ORDER.map((severity) => (
                <SelectItem key={severity} value={severity}>
                  {t(severity)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </TableCell>

        <TableCell data-col="verification" className={cellClassName}>
          <StackedLabel id={`${id}-verification`}>
            {t("verification")}
          </StackedLabel>
          <Select
            modal={false}
            value={diagnosis.verification_status}
            onValueChange={(value: DiagnosisVerificationStatus) =>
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
              {DIAGNOSIS_VERIFICATION_STATUS.filter(
                (status) => status !== "entered_in_error",
              ).map((status) => (
                <SelectItem
                  key={status}
                  value={status}
                  textValue={t(status)}
                  description={t(
                    `diagnosis_verification_${status}_description`,
                  )}
                >
                  {t(status)}
                </SelectItem>
              ))}
              {/* Only a saved diagnosis can be marked entered in error. */}
              {saved && (
                <>
                  <SelectSeparator />
                  <SelectItem
                    value="entered_in_error"
                    textValue={t("entered_in_error")}
                    description={t(
                      "diagnosis_verification_entered_in_error_description",
                    )}
                    className="text-destructive focus:text-destructive **:data-[slot=select-item-description]:text-destructive"
                  >
                    {t("entered_in_error")}
                  </SelectItem>
                </>
              )}
            </SelectContent>
          </Select>
        </TableCell>

        <TableCell
          data-col="actions"
          className="text-center align-top @max-4xl:absolute @max-4xl:top-2 @max-4xl:right-2 @max-4xl:p-0"
        >
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                disabled={disabled || (saved && !canMarkInError)}
                aria-label={t("actions")}
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {saved ? (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() =>
                    onUpdate({ verification_status: "entered_in_error" })
                  }
                >
                  <Ban aria-hidden="true" />
                  {t("mark_as_entered_in_error")}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem variant="destructive" onClick={onRemove}>
                  <CircleMinus aria-hidden="true" />
                  {t("remove_diagnosis")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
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
              name={diagnosis.code.display ?? ""}
              note={diagnosis.note}
              active={active}
              disabled={disabled}
              onActivate={onActivate}
              onChange={(note) => onUpdate({ note })}
            />
          </TableCell>
        </TableRow>
      )}
    </TableBody>
  );
}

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
