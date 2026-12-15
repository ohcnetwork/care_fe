import { ComponentProps, ReactNode } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { useValueSetCodes } from "@/hooks/useValueSetCodes";

import { Code, ValueSetSystem } from "@/types/base/code/code";

interface Props extends Omit<
  ComponentProps<typeof SelectTrigger>,
  "value" | "onChange" | "children"
> {
  /** A short valueset: every code is listed, in the valueset's order. */
  valueSet: ValueSetSystem;
  value?: Code | null;
  onChange: (code: Code) => void;
  placeholder?: string;
  /** Label of a code in the list and on the trigger; its display by default. */
  formatLabel?: (code: Code) => ReactNode;
}

/** A select that offers every code of a short valueset, such as a unit list. */
export function ValueSetCodeSelect({
  valueSet,
  value,
  onChange,
  placeholder,
  disabled,
  formatLabel = (code) => code.display,
  ...triggerProps
}: Props) {
  const { codes } = useValueSetCodes(valueSet);
  // A saved code stays on offer even when the valueset no longer lists it.
  const options =
    value && !codes.some(({ code }) => code === value.code)
      ? [value, ...codes]
      : codes;

  return (
    <Select
      value={value?.code ?? ""}
      onValueChange={(code) => {
        const selected = options.find((option) => option.code === code);
        if (selected) onChange(selected);
      }}
      disabled={disabled}
    >
      <SelectTrigger {...triggerProps}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.code} value={option.code}>
            {formatLabel(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
