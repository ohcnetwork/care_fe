import * as React from "react";
import { useTranslation } from "react-i18next";

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { InputGroupAddon, InputGroupText } from "@/components/ui/input-group";
import {
  useValueSetCodes,
  useValueSetCodeSearch,
} from "@/hooks/useValueSetCodes";
import { cn } from "@/lib/utils";
import {
  Code,
  codeKey,
  isSameCode,
  ValueSetSystem,
} from "@/types/base/code/code";
import { DosageQuantity } from "@/types/emr/medicationRequest/medicationRequest";
import { QuantitySpec } from "@/types/emr/specimenDefinition/specimenDefinition";

interface Props extends Pick<
  React.InputHTMLAttributes<HTMLInputElement>,
  "id" | "aria-describedby" | "aria-invalid"
> {
  quantity?: DosageQuantity | QuantitySpec | null;
  onChange: (quantity: DosageQuantity | QuantitySpec | null) => void;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  /** The valueset of the units on offer, listed in the valueset's order. */
  unitValueSet?: ValueSetSystem;
  /**
   * The unit a typed number takes until one is picked. In a valueset of
   * another terminology, its unit of the same name; else its first unit.
   * A valueset too long to list has no default: a unit has to be picked.
   */
  defaultUnit?: Code;
  className?: string;
}

const NUMBER = /^\d*\.?\d*$/;
// A number and the start of a unit's name, such as "2 tab".
const NUMBER_AND_UNIT = /^(\d*\.?\d*)([^\d.].*)?$/;

/** The number at the start of an input that may go on with a unit's name. */
function amountOf(input: string) {
  return NUMBER_AND_UNIT.exec(input)?.[1] ?? "";
}

export function ComboboxQuantityInput({
  quantity,
  onChange,
  disabled,
  placeholder,
  autoFocus,
  unitValueSet = "system-dosage-units",
  defaultUnit: preferredUnit,
  className,
  ...inputProps
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const [inputValue, setInputValue] = React.useState(quantity?.value || "");
  const [selectedUnit, setSelectedUnit] = React.useState(quantity?.unit);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const {
    codes,
    isLoading,
    isComplete,
    defaultCode: defaultUnit,
  } = useValueSetCodes(unitValueSet, preferredUnit);
  // A valueset too long to list, such as a whole hierarchy of units, is
  // searched: the text after the number is the search ("2 tab"). A short
  // one takes numbers only and lists all its units.
  const searchesUnits = !isComplete;
  const amount = searchesUnits ? amountOf(inputValue) : inputValue;
  const unitSearch = searchesUnits
    ? inputValue.slice(amount.length).trim()
    : "";
  const { codes: foundUnits, isSearching } = useValueSetCodeSearch(
    unitValueSet,
    unitSearch,
    searchesUnits,
  );
  const currentUnit = selectedUnit ?? defaultUnit;
  // The first option is highlighted, so Enter picks it: list the unit the
  // number has first, so that Enter keeps it. A saved unit stays on offer
  // even when the valueset no longer lists it.
  const units = unitSearch
    ? foundUnits
    : currentUnit
      ? [currentUnit, ...codes.filter((unit) => !isSameCode(unit, currentUnit))]
      : codes;
  const inputPattern = searchesUnits ? NUMBER_AND_UNIT : NUMBER;
  const showDropdown = inputPattern.test(inputValue) && inputValue !== ".";

  const handleInputChange = (value: string) => {
    if (disabled || !inputPattern.test(value)) return;
    const nextValue = value === "." ? "0." : value;
    const nextAmount = searchesUnits ? amountOf(nextValue) : nextValue;
    setInputValue(nextValue);
    setOpen(true);
    // Until the units load there is no unit to give the number: it is kept
    // in the input and saved once a unit is picked.
    if (nextAmount === "" || nextAmount === "." || !currentUnit) {
      onChange(null);
      return;
    }
    onChange({ value: nextAmount, unit: currentUnit });
  };

  React.useEffect(() => {
    setInputValue(quantity?.value?.toString() || "");
  }, [quantity?.value]);
  React.useEffect(() => setSelectedUnit(quantity?.unit), [quantity?.unit]);

  return (
    <div className={cn("w-full", className)}>
      <Combobox<string>
        items={units.map(codeKey)}
        value={selectedUnit ? codeKey(selectedUnit) : null}
        inputValue={inputValue}
        open={open && showDropdown}
        onOpenChange={(next) => {
          setOpen(next);
          // A search that picked nothing leaves the number alone.
          if (!next && unitSearch) setInputValue(amount);
        }}
        disabled={disabled}
        filter={null}
        autoHighlight
        onInputValueChange={(value, details) => {
          if (
            details.reason === "input-change" ||
            details.reason === "input-clear"
          )
            handleInputChange(value);
        }}
        onValueChange={(key) => {
          const unit = units.find((unit) => codeKey(unit) === key);
          if (!unit) return;
          setSelectedUnit(unit);
          setInputValue(amount);
          setOpen(false);
          inputRef.current?.focus();
          if (amount.trim() !== "") onChange({ value: amount, unit });
        }}
      >
        <ComboboxInput
          {...inputProps}
          ref={inputRef}
          inputMode={searchesUnits ? "text" : "decimal"}
          pattern={searchesUnits ? undefined : "\\d*\\.?\\d*"}
          placeholder={placeholder || t("enter_a_number")}
          disabled={disabled}
          autoFocus={autoFocus}
          showTrigger={false}
          className="w-full"
        >
          {selectedUnit && (
            <InputGroupAddon align="inline-end">
              <InputGroupText>{selectedUnit.display}</InputGroupText>
            </InputGroupAddon>
          )}
        </ComboboxInput>
        <ComboboxContent>
          <ComboboxEmpty>
            {isLoading || isSearching ? t("loading") : t("no_results_found")}
          </ComboboxEmpty>
          <ComboboxList>
            {(key: string) => (
              <ComboboxItem key={key} value={key}>
                {amount} {units.find((unit) => codeKey(unit) === key)?.display}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}

export default ComboboxQuantityInput;
