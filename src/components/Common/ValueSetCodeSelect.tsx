import { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { useValueSetCodes } from "@/hooks/useValueSetCodes";

import {
  Code,
  codeKey,
  isSameCode,
  ValueSetSystem,
} from "@/types/base/code/code";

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

/**
 * A select that offers every code of a short valueset, such as a unit list.
 * A valueset too long to list, such as a whole hierarchy of units, is
 * searched instead.
 */
export function ValueSetCodeSelect({
  valueSet,
  value,
  onChange,
  placeholder,
  disabled,
  className,
  formatLabel = (code) => code.display,
  ...triggerProps
}: Props) {
  const { codes, isComplete } = useValueSetCodes(valueSet);

  if (!isComplete) {
    return (
      <ValueSetSelect
        system={valueSet}
        value={value}
        onSelect={onChange}
        placeholder={placeholder}
        disabled={disabled}
        id={triggerProps.id}
        aria-label={triggerProps["aria-label"]}
        aria-describedby={triggerProps["aria-describedby"]}
        aria-invalid={triggerProps["aria-invalid"]}
        className={cn(
          "flex justify-between truncate font-normal border-gray-300 shadow-xs",
          !value?.display && "text-gray-500 hover:bg-white",
          className,
        )}
      />
    );
  }

  // A saved code stays on offer even when the valueset no longer lists it.
  const options =
    value && !codes.some((code) => isSameCode(code, value))
      ? [value, ...codes]
      : codes;

  return (
    <Select
      value={value ? codeKey(value) : ""}
      onValueChange={(key) => {
        const selected = options.find((option) => codeKey(option) === key);
        if (selected) onChange(selected);
      }}
      disabled={disabled}
    >
      <SelectTrigger className={className} {...triggerProps}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={codeKey(option)} value={codeKey(option)}>
            {formatLabel(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
