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
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group";

import {
  doseUnitOptions,
  matchDoseUnit,
  parseDoseText,
  unitsMatching,
} from "@/components/Questionnaire/QuestionTypes/doseUnits";

import { Code } from "@/types/base/code/code";
import {
  DOSAGE_UNITS_CODES,
  DosageQuantity,
} from "@/types/emr/medicationRequest/medicationRequest";

interface MedicationDoseInputProps extends Pick<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "aria-label" | "aria-describedby" | "aria-invalid"
> {
  quantity?: Partial<DosageQuantity> | null;
  /** An amount with its unit; the amount is empty once it is cleared. */
  onChange: (quantity: DosageQuantity) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

/**
 * A dose amount and its unit in one field. Typing an amount lists it in every
 * unit ("1 tablets", "1 gram", …) to pick from, and a click on the field or
 * its unit lists them again, so the unit can change at any time. A unit
 * typed after the amount ("5 ml", "500mg") narrows the list and is taken as
 * it is typed; an amount typed without one keeps the field's unit, or
 * tablets.
 */
export function MedicationDoseInput({
  quantity,
  onChange,
  disabled,
  placeholder,
  className,
  ...inputProps
}: MedicationDoseInputProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // What is being typed ("5 ml"), while the field has focus. Otherwise it
  // shows the amount it holds, however that was set.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? quantity?.value ?? "";
  // The unit stays while the amount is cleared and typed again.
  const [ownUnit, setOwnUnit] = useState<Code | undefined>(quantity?.unit);
  const unit = quantity?.unit ?? ownUnit;
  const units = doseUnitOptions(unit);
  const parsed = parseDoseText(text);
  const amount = parsed?.value ?? "";
  // The field's unit first: the list highlights its first row, so Enter
  // after an amount keeps the unit rather than switching to tablets.
  const listed = [...unitsMatching(parsed?.unitText ?? "", units)].sort(
    (left, right) =>
      Number(right.code === unit?.code) - Number(left.code === unit?.code),
  );

  const emit = (value: string, next: Code | undefined) => {
    const chosen = next ?? DOSAGE_UNITS_CODES[0];
    setOwnUnit(chosen);
    onChange({ value, unit: chosen });
  };

  const handleText = (next: string) => {
    const nextParsed = parseDoseText(next);
    if (disabled || !nextParsed) return;
    setTyped(next);
    setOpen(true);
    emit(nextParsed.value, matchDoseUnit(nextParsed.unitText, units) ?? unit);
  };

  const openList = () => {
    if (disabled) return;
    inputRef.current?.focus();
    setOpen(true);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // With the list closed, Enter never submits a form around the field; it
    // settles "5 ml" to "5", its unit showing at the end.
    if (event.key === "Enter" && !open) {
      event.preventDefault();
      setTyped(parsed ? parsed.value : null);
    }
  };

  return (
    <div ref={fieldRef} className={cn("w-full min-w-0", className)}>
      <Combobox<string>
        items={listed.map((entry) => entry.code)}
        value={unit?.code ?? null}
        inputValue={text}
        open={open}
        onOpenChange={setOpen}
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
          onFocus={() => setTyped(quantity?.value ?? "")}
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
                <span className="truncate">{unit.display}</span>
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </ComboboxInput>
        <ComboboxContent
          // As wide as the whole field, its unit included, not just the input.
          anchor={fieldRef}
          className="min-w-(--anchor-width)"
        >
          <ComboboxEmpty>{t("no_results_found")}</ComboboxEmpty>
          <ComboboxList>
            {(code: string) => {
              const entry = units.find((option) => option.code === code);
              return (
                <ComboboxItem
                  key={code}
                  value={code}
                  // The default list row: 48px to tap on a phone, 40px from md.
                  className="min-h-12 md:min-h-10"
                >
                  {amount ? `${amount} ${entry?.display}` : entry?.display}
                </ComboboxItem>
              );
            }}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}
