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
import { useValueSetCodes } from "@/hooks/useValueSetCodes";
import { cn } from "@/lib/utils";
import { ValueSetSystem } from "@/types/base/code/code";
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
  /** The unit a typed number takes until one is picked; the first unit if unset. */
  defaultUnitCode?: string;
  className?: string;
}

export function ComboboxQuantityInput({
  quantity,
  onChange,
  disabled,
  placeholder,
  autoFocus,
  unitValueSet = "system-dosage-units",
  defaultUnitCode,
  className,
  ...inputProps
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const [inputValue, setInputValue] = React.useState(quantity?.value || "");
  const [selectedUnit, setSelectedUnit] = React.useState(quantity?.unit);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const { codes, isLoading } = useValueSetCodes(unitValueSet);
  const defaultUnit =
    codes.find(({ code }) => code === defaultUnitCode) ?? codes[0];
  const currentUnit = selectedUnit ?? defaultUnit;
  // The first option is highlighted, so Enter picks it: list the unit the
  // number has first, so that Enter keeps it. A saved unit stays on offer
  // even when the valueset no longer lists it.
  const units = currentUnit
    ? [currentUnit, ...codes.filter(({ code }) => code !== currentUnit.code)]
    : codes;
  const showDropdown = /^\d*\.?\d*$/.test(inputValue) && inputValue !== ".";

  const handleInputChange = (value: string) => {
    if (disabled || (value !== "" && !/^\d*\.?\d*$/.test(value))) return;
    const nextValue = value === "." ? "0." : value;
    setInputValue(nextValue);
    setOpen(true);
    // Until the units load there is no unit to give the number: it is kept
    // in the input and saved once a unit is picked.
    if (nextValue === "" || !currentUnit) onChange(null);
    else onChange({ value: nextValue, unit: currentUnit });
  };

  React.useEffect(() => {
    setInputValue(quantity?.value?.toString() || "");
  }, [quantity?.value]);
  React.useEffect(() => setSelectedUnit(quantity?.unit), [quantity?.unit]);

  return (
    <div className={cn("w-full", className)}>
      <Combobox<string>
        items={units.map((unit) => unit.code)}
        value={selectedUnit?.code ?? null}
        inputValue={inputValue}
        open={open && showDropdown}
        onOpenChange={setOpen}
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
        onValueChange={(code) => {
          const unit = units.find((unit) => unit.code === code);
          if (!unit) return;
          setSelectedUnit(unit);
          setOpen(false);
          inputRef.current?.focus();
          if (inputValue.trim() !== "") onChange({ value: inputValue, unit });
        }}
      >
        <ComboboxInput
          {...inputProps}
          ref={inputRef}
          inputMode="decimal"
          pattern="\d*\.?\d*"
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
            {isLoading ? t("loading") : t("no_results_found")}
          </ComboboxEmpty>
          <ComboboxList>
            {(code: string) => (
              <ComboboxItem key={code} value={code}>
                {inputValue} {units.find((unit) => unit.code === code)?.display}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}

export default ComboboxQuantityInput;
