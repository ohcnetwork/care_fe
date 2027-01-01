import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { QuestionHeaderAction } from "@/components/Questionnaire/QuestionHeaderAction";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import useBreakpoints from "@/hooks/useBreakpoints";
import { useUncodedEntries } from "@/hooks/useUncodedEntries";

import { type Code, isOtherCode } from "@/types/base/code/code";

import { AddConditionField } from "./AddConditionTrigger";
import { ConditionQuestionMobile } from "./ConditionQuestionMobile";
import { ConditionQuestionTable } from "./ConditionQuestionTable";
import {
  CONDITION_KINDS,
  type ConditionKind,
  type ConditionRequest,
  type ConditionUpdate,
  conditionKey,
  newConditionKey,
} from "./conditionDisplay";

interface ConditionQuestionLayoutProps {
  kind: ConditionKind;
  /** The question's rows, in the order they show. */
  conditions: ConditionRequest[];
  /** The encounter's saved records, once loaded (never in preview). */
  saved:
    | readonly Pick<ConditionRequest, "id" | "verification_status" | "code">[]
    | undefined;
  disabled?: boolean;
  isPreview: boolean;
  /**
   * Opens the add picker when the question first shows with no rows, on
   * desktop, saving the click. The host sets it where that is the next
   * step, such as a diagnosis form being filled.
   */
  autoOpenAdd?: boolean;
  addPlaceholder: string;
  /** The history button: in the question's title row on desktop, beside
   *  the add field on mobile, where it is `compact`. */
  history: (compact: boolean) => ReactNode;
  /** Adds a row for `code`. Returns false when it wasn't added, e.g. a
   *  duplicate. */
  onAdd: (code: Code) => boolean;
  onUpdate: (index: number, updates: ConditionUpdate) => void;
  onRemove: (index: number) => void;
  /** Swaps a typed-in term for the code the clinician picks. Returns false
   *  when it wasn't swapped, e.g. a duplicate. */
  onReplaceCode: (index: number, code: Code) => boolean;
}

/** Focus in a field, or in an open dialog or popup: someone is busy there. */
export function isBusyElsewhere() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  // A popup that is closing (such as the questionnaire picker that just
  // added this form) is done with.
  if (active.closest("[data-closed], [data-ending-style]")) return false;
  return (
    active.isContentEditable ||
    active.matches("input, textarea, select") ||
    !!active.closest('[role="dialog"], [role="alertdialog"]')
  );
}

/**
 * The Diagnosis and Symptom questions' layout, shared so both look and work
 * the same: on desktop a table of rows above an add field that is also the
 * search; on mobile a list whose rows open as cards.
 */
export function ConditionQuestionLayout({
  kind,
  conditions,
  saved,
  disabled,
  isPreview,
  autoOpenAdd,
  addPlaceholder,
  history,
  onAdd,
  onUpdate,
  onRemove,
  onReplaceCode,
}: ConditionQuestionLayoutProps) {
  const isMobile = useBreakpoints({ default: true, md: false });
  const uncodedEntriesEnabled = useUncodedEntries();
  // On desktop, a row just added: the table makes it the active row while
  // focus stays in the add field, ready for the next one.
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const clearHighlight = useCallback(() => setHighlightKey(null), []);
  // On mobile, the row open in the card drawer; adding one opens it.
  const [cardKey, setCardKey] = useState<string | null>(null);
  const addSearchId = useId();
  const [addOpen, setAddOpen] = useState(false);

  // The add picker marks these "Already added": the codes a pick would
  // duplicate (a record entered in error can be added again).
  const addedCodes = useMemo(
    () =>
      new Set(
        conditions
          .filter((c) => c.verification_status !== "entered_in_error")
          .map((c) => c.code.code),
      ),
    [conditions],
  );

  // Decided once, when the encounter's records have loaded: an empty
  // question opens its add picker, unless someone is busy elsewhere.
  const autoOpenDecided = useRef(false);
  const autoOpen = useEffectEvent(() => {
    if (autoOpenDecided.current || !saved) return;
    autoOpenDecided.current = true;
    if (!autoOpenAdd || disabled || isMobile || isPreview) return;
    if (saved.length > 0 || conditions.length > 0) return;
    if (isBusyElsewhere()) return;
    const trigger = document.getElementById(addSearchId);
    if (!trigger) return;
    // A form added at the end of the page may be out of view.
    const { top, bottom } = trigger.getBoundingClientRect();
    if (top < 0 || bottom > window.innerHeight) {
      trigger.scrollIntoView({ block: "center" });
    }
    setAddOpen(true);
  });
  useEffect(() => {
    // After this frame, so a picker that just added the form has let go.
    const frame = requestAnimationFrame(() => autoOpen());
    return () => cancelAnimationFrame(frame);
  }, [saved]);

  // Unsaved rows whose typed-in term was given a code. A saved row needs
  // no record: its saved code is still the typed one until it is saved.
  const [assignedKeys, setAssignedKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const forgetAssigned = (key: string) =>
    setAssignedKeys((keys) => {
      if (!keys.has(key)) return keys;
      const next = new Set(keys);
      next.delete(key);
      return next;
    });
  const handleReplaceCode = (index: number, code: Code) => {
    if (!onReplaceCode(index, code)) return false;
    if (!conditions[index].id) {
      setAssignedKeys((keys) => new Set(keys).add(newConditionKey(code)));
    }
    return true;
  };
  const handleRemove = (index: number) => {
    const condition = conditions[index];
    if (condition && !condition.id) forgetAssigned(conditionKey(condition));
    onRemove(index);
  };
  const isAssigned = (condition: ConditionRequest) => {
    if (condition.verification_status === "entered_in_error") return false;
    if (!condition.id) return assignedKeys.has(conditionKey(condition));
    const savedCode = saved?.find((record) => record.id === condition.id)?.code;
    return isOtherCode(savedCode) && !isOtherCode(condition.code);
  };

  const handleAdd = (code: Code) => {
    if (!onAdd(code)) return;
    // Mobile opens the new row's card; desktop highlights its row.
    const key = newConditionKey(code);
    if (isMobile) {
      setCardKey(key);
    } else {
      setHighlightKey(key);
    }
  };

  // Rows may be sorted, so a row finds its saved record by id.
  const rowDisabled = (index: number) => {
    if (disabled) return true;
    const id = conditions[index]?.id;
    return (
      !!id &&
      saved?.find((record) => record.id === id)?.verification_status ===
        "entered_in_error"
    );
  };

  return (
    <div className="min-w-0 w-full space-y-4">
      {!isMobile && (
        <QuestionHeaderAction>{history(false)}</QuestionHeaderAction>
      )}

      {isMobile ? (
        <ConditionQuestionMobile
          kind={kind}
          conditions={conditions}
          rowDisabled={rowDisabled}
          disabled={disabled}
          openKey={cardKey}
          onOpenKeyChange={setCardKey}
          onUpdate={onUpdate}
          onRemove={handleRemove}
          onReplaceCode={handleReplaceCode}
          isAssigned={isAssigned}
          addPlaceholder={addPlaceholder}
          addAction={history(true)}
          addedCodes={addedCodes}
          onAdd={handleAdd}
        />
      ) : (
        <>
          {conditions.length > 0 && (
            <ConditionQuestionTable
              kind={kind}
              conditions={conditions}
              rowDisabled={rowDisabled}
              highlightKey={highlightKey}
              onHighlightHandled={clearHighlight}
              onUpdate={onUpdate}
              onRemove={handleRemove}
              onReplaceCode={handleReplaceCode}
              isAssigned={isAssigned}
              onLeave={() =>
                document
                  .getElementById(addSearchId)
                  ?.querySelector("input")
                  ?.focus()
              }
            />
          )}
          <ValueSetSelect
            system={CONDITION_KINDS[kind].system}
            placeholder={addPlaceholder}
            onSelect={handleAdd}
            allowOther={uncodedEntriesEnabled}
            open={addOpen}
            onOpenChange={setAddOpen}
            disabled={disabled}
            // The add field is the search: typing in it lists the matches
            // under it.
            searchField={(input) => (
              <AddConditionField id={addSearchId}>{input}</AddConditionField>
            )}
            addedCodes={addedCodes}
            enterHintKey="condition_add_enter_hint"
          />
        </>
      )}
    </div>
  );
}
