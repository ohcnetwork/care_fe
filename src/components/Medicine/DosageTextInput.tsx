import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import Autocomplete from "@/components/ui/autocomplete";

import { getFrequencyOptions } from "@/components/Medicine/frequencyOptions";

interface DosageTextInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  hasError?: boolean;
  className?: string;
}

/**
 * A dosage picker for records that keep the dosage as plain text. It suggests
 * the same frequencies as `DosageFrequencyInput` ("1-0-1", SOS, Q6H), and also
 * takes whatever the user types as it is.
 */
export function DosageTextInput({
  value,
  onChange,
  disabled = false,
  hasError = false,
  className,
}: DosageTextInputProps) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");

  const typed = searchQuery.trim();
  const options = getFrequencyOptions(searchQuery).map(({ label }) => ({
    value: label,
    label,
  }));
  // The typed text comes first, so Enter keeps it as it is. The current value
  // is always an option, so the field can show it.
  for (const text of [value, typed]) {
    if (text && !options.some((option) => option.value === text)) {
      options.unshift({ value: text, label: text });
    }
  }

  return (
    <Autocomplete
      options={options}
      value={value}
      onChange={onChange}
      onSearch={(text) => {
        setSearchQuery(text);
        // Typed text is kept as it is typed: it does not need to be picked
        // from the list. Deleting all of it clears the value. With
        // resetSearchOnClose off, the list calls this only for what the
        // user types, so closing it keeps the value.
        onChange(text.trim());
      }}
      resetSearchOnClose={false}
      // The suggestions start over at the next opening.
      onOpenChange={(open) => !open && setSearchQuery("")}
      placeholder={t("frequency_placeholder")}
      inputPlaceholder={t("dosage_input_placeholder")}
      disabled={disabled}
      className={cn("text-sm", hasError && "border-red-500", className)}
      popoverContentClassName="w-80"
      showClearButton={false}
    />
  );
}
