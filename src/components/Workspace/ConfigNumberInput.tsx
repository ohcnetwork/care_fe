import { useState } from "react";

import { Input } from "@/components/ui/input";

import { cn } from "@/lib/utils";

interface ConfigNumberInputProps {
  value?: number;
  onChange: (value: number | undefined) => void;
  id?: string;
  label: string;
  placeholder?: string;
  integer?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * A number field for widget settings. It keeps what is typed while it is not
 * yet a number ("-", "7."), and reports a number, or undefined when empty.
 */
export function ConfigNumberInput({
  value,
  onChange,
  id,
  label,
  placeholder,
  integer = false,
  disabled,
  className,
}: ConfigNumberInputProps) {
  const [draft, setDraft] = useState<string>();
  return (
    <Input
      id={id}
      type="text"
      inputMode={integer ? "numeric" : "decimal"}
      aria-label={label}
      placeholder={placeholder}
      disabled={disabled}
      value={draft ?? (value === undefined ? "" : String(value))}
      onChange={(event) => {
        const text = event.target.value.trim();
        setDraft(event.target.value);
        if (text === "") return onChange(undefined);
        const number = Number(text);
        if (Number.isFinite(number) && (!integer || Number.isInteger(number)))
          onChange(number);
      }}
      onBlur={() => setDraft(undefined)}
      className={cn("h-8 text-sm shadow-none", className)}
    />
  );
}
