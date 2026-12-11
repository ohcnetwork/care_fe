import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import Autocomplete from "@/components/ui/autocomplete";

import {
  getFrequencyOptions,
  shortFrequencyLabel,
} from "@/components/Medicine/frequencyOptions";

import {
  fhirDosageToFrequencyValue,
  getTimingBounds,
  MAN_FREQUENCY_PRESETS,
  manToFhirTiming,
  MedicationRequestDosageInstruction,
  timingBoundsToRepeat,
} from "@/types/emr/medicationRequest/medicationRequest";

interface DosageFrequencyInputProps {
  dosageInstruction: MedicationRequestDosageInstruction;
  onDosageInstructionChange: (
    updates: Partial<MedicationRequestDosageInstruction>,
  ) => void;
  disabled?: boolean;
  hasError?: boolean;
  className?: string;
  /**
   * Names the field for assistive tech, as "Frequency, Paracetamol". The
   * field reads it with its value: a combobox takes no name from its text.
   */
  label?: string;
  /** Give a dose without a duration the frequency's default (1 day). Off
   *  for a taper's later doses, whose duration continues the dose before. */
  defaultDuration?: boolean;
}

/**
 * The dosage instruction changes for a frequency value ("1-0-1", "SOS",
 * "Q6H", or free text; "" clears it). Shared by the frequency field and the
 * mobile frequency picker so both map values to FHIR timing the same way.
 * Without `defaultDuration`, a dose with no duration is left without one.
 */
export function frequencyValueToUpdates(
  value: string,
  dosageInstruction: MedicationRequestDosageInstruction,
  defaultDuration = true,
): Partial<MedicationRequestDosageInstruction> {
  if (!value) {
    // Cleared
    return {
      timing: undefined,
      as_needed_boolean: false,
      as_needed_for: undefined,
      text: undefined,
    };
  }

  // Try to map to FHIR timing
  const fhirMapping = manToFhirTiming(value);

  if (!fhirMapping) {
    // Non-standard M-A-N or freeform -- store as text
    return {
      text: value,
      as_needed_boolean: false,
      as_needed_for: undefined,
      timing: undefined,
    };
  }

  if (fhirMapping.asNeeded) {
    // SOS / PRN
    return {
      timing: undefined,
      as_needed_boolean: true,
      text: "SOS",
    };
  }

  // Standard FHIR timing (from M-A-N preset or direct FHIR code).
  // Preserve any scheduling bounds already chosen in the Duration field
  // (duration / range / period) — only fall back to the preset's default
  // bounds_duration when no bounds were set yet.
  const preset = MAN_FREQUENCY_PRESETS.find((p) => p.man === value);
  // Only preserve a *meaningful* bound — getTimingBounds ignores the
  // empty/"0" sentinel, so an unset duration falls back to the preset's
  // default instead of clobbering it with a cleared value.
  const existingBounds = getTimingBounds(dosageInstruction.timing?.repeat);
  const timing =
    existingBounds || !defaultDuration
      ? {
          ...fhirMapping.timing,
          repeat: {
            ...fhirMapping.timing.repeat,
            ...timingBoundsToRepeat(existingBounds),
          },
        }
      : fhirMapping.timing;
  return {
    timing,
    as_needed_boolean: false,
    as_needed_for: undefined,
    text: preset ? preset.man : undefined,
  };
}

/**
 * Smart single-field frequency autocomplete.
 *
 * Doctors type naturally -- "1-0-1", "1/2-0-1", "SOS", "Q6H" -- and the
 * system dynamically generates suggestions. Under the hood it maps to FHIR
 * Timing structures where possible, and falls back to dosageInstruction.text
 * for freeform patterns.
 */
export function DosageFrequencyInput({
  dosageInstruction,
  onDosageInstructionChange,
  disabled = false,
  hasError = false,
  className,
  defaultDuration = true,
  label,
}: DosageFrequencyInputProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const [searchQuery, setSearchQuery] = useState("");

  // Derive current value from existing dosage instruction (reverse mapping)
  // Only the fields read by fhirDosageToFrequencyValue are listed as deps
  // to avoid recomputing when unrelated dosageInstruction fields change.
  const currentValue = useMemo(
    () => fhirDosageToFrequencyValue(dosageInstruction),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      dosageInstruction?.text,
      dosageInstruction?.timing,
      dosageInstruction?.as_needed_boolean,
    ],
  );

  // Dynamically generate options based on what the user is typing
  const options = useMemo(
    () => getFrequencyOptions(searchQuery, currentValue),
    [searchQuery, currentValue],
  );

  const handleChange = (value: string) =>
    onDosageInstructionChange(
      frequencyValueToUpdates(value, dosageInstruction, defaultDuration),
    );

  const selected = options.find((option) => option.value === currentValue);

  return (
    <>
      {label && (
        // Hidden: read only as the field's name, not again as text.
        <span id={labelId} hidden>
          {`${label}: ${selected?.label || t("select_frequency")}`}
        </span>
      )}
      <Autocomplete
        aria-labelledby={label ? labelId : undefined}
        options={options}
        value={currentValue}
        onChange={handleChange}
        onSearch={setSearchQuery}
        // Every opening starts from the whole list, not the last search.
        onOpenChange={(open) => open && setSearchQuery("")}
        placeholder={t("frequency_placeholder")}
        inputPlaceholder={t("frequency_input_placeholder")}
        noOptionsMessage={t("no_frequency_found")}
        disabled={disabled}
        className={cn("text-sm", hasError && "border-red-500", className)}
        popoverContentClassName="w-80"
        showClearButton={false}
        selectedLabel={(option) => shortFrequencyLabel(option.label)}
        autoHighlight
        // "1" or "s" on the closed field starts a search, never a silent pick.
        typeToSearch
        // CareUI's menu rows, as the duration list beside it.
        itemClassName="min-h-11 md:min-h-10"
      />
    </>
  );
}
