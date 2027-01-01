import { InputHTMLAttributes, KeyboardEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";

import {
  DoseMode,
  DoseModeTabs,
} from "@/components/Questionnaire/QuestionTypes/DoseModeTabs";
import {
  doseUnitOptions,
  matchDoseUnit,
  parseDoseText,
  shortDoseUnit,
  unitsMatching,
} from "@/components/Questionnaire/QuestionTypes/doseUnits";
import { isDoseRangeReversed } from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";

import { Code } from "@/types/base/code/code";
import {
  DOSAGE_UNITS_CODES,
  DosageQuantity,
  DoseRange,
} from "@/types/emr/medicationRequest/medicationRequest";

interface MedicationDoseInputProps extends Pick<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "aria-label" | "aria-describedby" | "aria-invalid"
> {
  quantity?: Partial<DosageQuantity> | null;
  /** An amount with its unit; the amount is empty once it is cleared. */
  onChange: (quantity: DosageQuantity) => void;
  /** The range the field holds, when it holds one. */
  range?: Partial<DoseRange> | null;
  /**
   * Takes ranges too: the list opens with a Single dose / Dose range switch,
   * as the mobile form has, and Dose range shows a minimum and a maximum
   * above the same unit list. Without it the field takes one amount.
   */
  onRangeChange?: (range: DoseRange) => void;
  /**
   * For a form with its own range fields (the mobile drawer): "10-12" typed
   * here is a range, its ends handed over as they are typed.
   */
  onRangeTyped?: (low: string, high: string) => void;
  /** Backspace in the empty field, as in a range's maximum: back a step. */
  onBackspaceEmpty?: () => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

/** Only an amount: digits and one decimal point. */
const AMOUNT = /^\d*\.?\d*$/;

/** A range typed in the field, as it is written: "10-12", "10–", "1.5 - 2". */
const TYPED_RANGE = /^(\d+\.?\d*|\.\d+)\s*[-–—]\s*(\d*\.?\d*)$/;

/**
 * A dose amount and its unit in one field. Typing an amount lists it in every
 * unit ("1 tablets", "1 gram", …) to pick from, and a click on the field or
 * its unit lists them again, so the unit can change at any time. A unit
 * typed after the amount ("5 ml", "500mg") narrows the list and is taken as
 * it is typed; an amount typed without one keeps the field's unit, or
 * tablets. With onRangeChange, a switch atop the list turns it into a range
 * (1–2 tablets) in the same popup: only what is under the switch changes.
 */
export function MedicationDoseInput({
  quantity,
  onChange,
  range,
  onRangeChange,
  onRangeTyped,
  onBackspaceEmpty,
  disabled,
  placeholder,
  className,
  ...inputProps
}: MedicationDoseInputProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const id = inputProps.id ?? "dose";
  const minId = `${id}-min`;
  const maxId = `${id}-max`;
  const [open, setOpen] = useState(false);
  const hasRange = !!onRangeChange && !!range?.low?.value;
  const [mode, setMode] = useState<DoseMode>(hasRange ? "range" : "single");
  // The range's ends as they are typed; saved once both are there.
  const [draft, setDraft] = useState({ low: "", high: "" });
  // What is being typed ("5 ml"), while the field has focus. Otherwise it
  // shows the dose it holds, however that was set.
  const [typed, setTyped] = useState<string | null>(null);
  const shown = hasRange
    ? `${range?.low?.value}–${range?.high?.value ?? ""}`
    : (quantity?.value ?? "");
  const text = typed ?? shown;
  // The unit stays while the amount is cleared and typed again.
  const [ownUnit, setOwnUnit] = useState<Code | undefined>(
    range?.low?.unit ?? quantity?.unit,
  );
  // The unit of the dose the field holds now: after a step above is removed,
  // that can be another dose than the one ownUnit was kept for.
  const heldUnit = hasRange ? range?.low?.unit : quantity?.unit;
  const unit = heldUnit ?? ownUnit;
  // The range editor's unit: the held dose's when it opens, then the one
  // picked in it, kept while an end is still empty.
  const [draftUnit, setDraftUnit] = useState<Code | undefined>();
  const units = doseUnitOptions(unit);
  // A range ("1–2") isn't an amount: only typing over it is.
  const parsed = parseDoseText(text);
  const amount = parsed?.value ?? "";
  const inRange = mode === "range";
  const selectedUnit = inRange ? (draftUnit ?? unit) : unit;
  // The field's unit first: the list highlights its first row, so Enter
  // after an amount keeps the unit rather than switching to tablets.
  const listed = [
    ...unitsMatching(inRange ? "" : (parsed?.unitText ?? ""), units),
  ].sort(
    (left, right) =>
      Number(right.code === selectedUnit?.code) -
      Number(left.code === selectedUnit?.code),
  );
  const reversed = inRange && isDoseRangeReversed(asRange(draft, selectedUnit));

  const emit = (value: string, next: Code | undefined) => {
    const chosen = next ?? DOSAGE_UNITS_CODES[0];
    setOwnUnit(chosen);
    onChange({ value, unit: chosen });
  };

  /** The range typed so far; with both ends, it is the dose. */
  const emitRange = (next: { low: string; high: string }, nextUnit?: Code) => {
    // A unit picked while one end was still empty stays for the range.
    const chosen = nextUnit ?? draftUnit ?? unit ?? DOSAGE_UNITS_CODES[0];
    setDraftUnit(chosen);
    if (next.low && next.high) {
      onRangeChange?.(asRange(next, chosen) as DoseRange);
    }
  };

  /** Opens the popup on the dose the field holds: a range, or one amount. */
  const openPopup = () => {
    if (open) return;
    setMode(hasRange ? "range" : "single");
    setDraftUnit(heldUnit);
    setDraft({
      low: (hasRange ? range?.low?.value : quantity?.value) ?? "",
      high: hasRange ? (range?.high?.value ?? "") : "",
    });
    setOpen(true);
  };

  const focusById = (target: string, select = false) =>
    requestAnimationFrame(() => {
      const field = document.getElementById(target);
      if (!(field instanceof HTMLInputElement)) return;
      field.focus();
      if (select) field.select();
      else field.setSelectionRange(field.value.length, field.value.length);
    });

  /** The switch: only what is under it changes, the popup stays put. */
  const switchMode = (next: DoseMode, selectAmount = true) => {
    setMode(next);
    if (next === "range") {
      const low = amount || draft.low;
      setDraft({ low, high: "" });
      // A unit typed or picked as one amount is the held dose's by now.
      setDraftUnit(heldUnit ?? draftUnit);
      // One number to go: the maximum, once there is a minimum.
      focusById(low ? maxId : minId);
      return;
    }
    // Back to one amount, the range's minimum, selected: a new amount
    // replaces it and Enter keeps it.
    if (hasRange && range?.low?.value) {
      emit(range.low.value, unit);
      setTyped(range.low.value);
    } else if (draft.low) {
      // The minimum is now the dose, kept once the field loses focus.
      emit(draft.low, draftUnit ?? unit);
      setTyped(draft.low);
    }
    focusById(id, selectAmount);
  };

  const handleText = (next: string) => {
    // "10-12" is a range: the field's amount is its minimum, and what
    // follows the dash goes on in the maximum.
    const typedRange =
      onRangeChange || onRangeTyped ? next.trim().match(TYPED_RANGE) : null;
    // A lone "." after the dash isn't a number yet: "0.", as changeEnd has it.
    const typedHigh = typedRange?.[2] === "." ? "0." : typedRange?.[2];
    if (typedRange && !disabled && onRangeTyped) {
      setTyped(null);
      setOpen(false);
      onRangeTyped(typedRange[1], typedHigh ?? "");
      return;
    }
    if (typedRange && !disabled) {
      const ends = { low: typedRange[1], high: typedHigh ?? "" };
      setMode("range");
      setDraft(ends);
      setTyped(null);
      setOpen(true);
      // Typed straight into the field, the range takes the held dose's unit;
      // in a range already open, the one picked there.
      emitRange(ends, inRange ? undefined : unit);
      focusById(maxId);
      return;
    }
    const nextParsed = parseDoseText(next);
    if (disabled || !nextParsed) return;
    // Typing in the field is one amount.
    setMode("single");
    setTyped(next);
    setOpen(true);
    emit(nextParsed.value, matchDoseUnit(nextParsed.unitText, units) ?? unit);
  };

  const openList = () => {
    if (disabled) return;
    inputRef.current?.focus();
    openPopup();
  };

  const closeToField = () => {
    setOpen(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace" && !text && onBackspaceEmpty) {
      event.preventDefault();
      onBackspaceEmpty();
      return;
    }
    // With the list closed, Enter never submits a form around the field; it
    // settles "5 ml" to "5", its unit showing at the end.
    if (event.key === "Enter" && !open) {
      event.preventDefault();
      setTyped(parsed ? parsed.value : null);
    }
  };

  const changeEnd = (end: "low" | "high", value: string) => {
    if (!AMOUNT.test(value)) return;
    // A lone "." isn't a number yet: "0.", as parseDoseText reads it.
    const next = { ...draft, [end]: value === "." ? "0." : value };
    setDraft(next);
    emitRange(next);
  };

  /** A key for the list, which takes them from the field only. */
  const passToList = (key: string) =>
    inputRef.current?.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      }),
    );

  /**
   * As in the field: ↑ ↓ move through the units below and Enter picks the
   * highlighted one, completing the range. Enter on the minimum goes on to
   * the maximum; Escape closes, back to the field.
   */
  const handleEndKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const take = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (event.key === "Escape") {
      take();
      closeToField();
    } else if (
      event.key === "Backspace" &&
      event.currentTarget.id === maxId &&
      !draft.high
    ) {
      // As deleting the dash of "10-": back to one amount.
      take();
      switchMode("single", false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      take();
      passToList(event.key);
    } else if (event.key === "Enter") {
      take();
      if (event.currentTarget.id === minId) {
        document.getElementById(maxId)?.focus();
      } else if (popupRef.current?.querySelector("[data-highlighted]")) {
        passToList("Enter");
      } else if (draft.low && draft.high) {
        closeToField();
      }
    }
  };

  const rowLabel = (display?: string) => {
    if (inRange) {
      return `${draft.low || "…"}–${draft.high || "…"} ${display}`;
    }
    return amount ? `${amount} ${display}` : display;
  };

  return (
    <div ref={fieldRef} className={cn("w-full min-w-0", className)}>
      <Combobox<string>
        items={listed.map((entry) => entry.code)}
        value={selectedUnit?.code ?? null}
        inputValue={text}
        open={open}
        onOpenChange={(next, details) => {
          if (next) {
            // Typing opens it after the text is handled: a range typed or
            // pasted into the closed field ("2-4") has set the popup up
            // already, and openPopup would put it back to one amount.
            if (details.reason === "input-change") setOpen(true);
            else openPopup();
            return;
          }
          // Focus going to the range's inputs keeps the popup open.
          const to =
            details.event instanceof FocusEvent
              ? details.event.relatedTarget
              : null;
          if (to instanceof Node && popupRef.current?.contains(to)) return;
          setOpen(false);
        }}
        disabled={disabled}
        filter={null}
        autoHighlight
        onInputValueChange={(value, details) => {
          if (
            details.reason === "input-change" ||
            details.reason === "input-clear"
          ) {
            handleText(value);
          }
        }}
        onValueChange={(code, details) => {
          // Escape with the list closed would clear the unit, which this
          // field ignores: let it reach the drawer or dialog around it.
          if (details.reason === "escape-key") {
            details.allowPropagation();
            return;
          }
          const next = units.find((entry) => entry.code === code);
          if (!next) return;
          if (inRange) {
            emitRange(draft, next);
            // A complete range is done; else the maximum is still to come.
            if (draft.low && draft.high) closeToField();
            else focusById(draft.low ? maxId : minId);
            return;
          }
          setOpen(false);
          // "5 ml" settles to "5": the unit now shows at the end.
          if (typed !== null) setTyped(amount);
          emit(amount, next);
          inputRef.current?.focus();
        }}
      >
        <ComboboxInput
          {...inputProps}
          ref={inputRef}
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder ?? t("enter_a_number")}
          disabled={disabled}
          showTrigger={false}
          className="w-full"
          inputClassName="tabular-nums"
          onFocus={(event) => {
            setTyped(shown);
            // A range is replaced, not edited, by typing in the field.
            if (hasRange) event.currentTarget.select();
          }}
          onBlur={() => setTyped(null)}
          onClick={openList}
          onKeyDown={handleKeyDown}
        >
          {unit && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                // Out of the Tab order: ↓ or a click in the field lists the
                // units too, so Tab goes on to the next field.
                tabIndex={-1}
                size="sm"
                disabled={disabled}
                aria-label={`${t("unit")}: ${unit.display}`}
                className="max-w-32 font-normal text-muted-foreground"
                // Keeps the field focused, so the list doesn't close first.
                onMouseDown={(event) => event.preventDefault()}
                onClick={openList}
              >
                <span className="truncate">{shortDoseUnit(unit)}</span>
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </ComboboxInput>
        <ComboboxContent
          ref={popupRef}
          // As wide as the whole field, its unit included, not just the input.
          anchor={fieldRef}
          // At least 18rem, so a narrow dose column still fits the switch
          // and the range's two ends. A column, so the list fits the room
          // on screen.
          className="flex min-w-72 flex-col data-[chips=true]:min-w-72"
        >
          {onRangeChange && (
            <DoseModeTabs value={mode} inField onChange={switchMode} />
          )}
          {inRange && (
            <div className="flex flex-col gap-1.5 border-b p-1.5 pb-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor={minId} className="text-xs">
                    {t("minimum_dose")}
                  </Label>
                  <Input
                    id={minId}
                    inputMode="decimal"
                    autoComplete="off"
                    value={draft.low}
                    disabled={disabled}
                    className="tabular-nums"
                    onChange={(event) => changeEnd("low", event.target.value)}
                    onKeyDown={handleEndKeyDown}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={maxId} className="text-xs">
                    {t("maximum_dose")}
                  </Label>
                  <Input
                    id={maxId}
                    inputMode="decimal"
                    autoComplete="off"
                    value={draft.high}
                    disabled={disabled}
                    aria-invalid={reversed || undefined}
                    aria-describedby={reversed ? `${id}-reversed` : undefined}
                    className="tabular-nums"
                    onChange={(event) => changeEnd("high", event.target.value)}
                    onKeyDown={handleEndKeyDown}
                  />
                </div>
              </div>
              {reversed && (
                <FieldError id={`${id}-reversed`}>
                  {t("dose_range_reversed")}
                </FieldError>
              )}
            </div>
          )}
          <ComboboxEmpty>{t("no_results_found")}</ComboboxEmpty>
          <ComboboxList
            // Every unit at once: it scrolls only on a short screen.
            className="max-h-none min-h-0"
          >
            {(code: string) => {
              const entry = units.find((option) => option.code === code);
              return (
                <ComboboxItem
                  key={code}
                  value={code}
                  // The default list row: 48px to tap on a phone, 40px from md.
                  className="min-h-12 tabular-nums md:min-h-10"
                >
                  {rowLabel(entry?.display)}
                </ComboboxItem>
              );
            }}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}

/** A range's two ends in one unit, for checking and saving. */
function asRange(ends: { low: string; high: string }, unit?: Code) {
  return {
    low: { value: ends.low, unit } as DosageQuantity,
    high: { value: ends.high, unit } as DosageQuantity,
  };
}
