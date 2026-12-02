import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import Autocomplete from "@/components/ui/autocomplete";

import { getFrequencyOptions } from "@/components/Medicine/frequencyOptions";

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
}: DosageFrequencyInputProps) {
  const { t } = useTranslation();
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

  const handleChange = (value: string) => {
    if (!value) {
      // Cleared
      onDosageInstructionChange({
        timing: undefined,
        as_needed_boolean: false,
        as_needed_for: undefined,
        text: undefined,
      });
      return;
    }

    // Try to map to FHIR timing
    const fhirMapping = manToFhirTiming(value);

    if (fhirMapping) {
      if (fhirMapping.asNeeded) {
        // SOS / PRN
        onDosageInstructionChange({
          timing: undefined,
          as_needed_boolean: true,
          text: "SOS",
        });
      } else {
        // Standard FHIR timing (from M-A-N preset or direct FHIR code).
        // Preserve any scheduling bounds already chosen in the Duration field
        // (duration / range / period) — only fall back to the preset's default
        // bounds_duration when no bounds were set yet.
        const preset = MAN_FREQUENCY_PRESETS.find((p) => p.man === value);
        // Only preserve a *meaningful* bound — getTimingBounds ignores the
        // empty/"0" sentinel, so an unset duration falls back to the preset's
        // default instead of clobbering it with a cleared value.
        const existingBounds = getTimingBounds(
          dosageInstruction.timing?.repeat,
        );
        const timing = existingBounds
          ? {
              ...fhirMapping.timing,
              repeat: {
                ...fhirMapping.timing.repeat,
                ...timingBoundsToRepeat(existingBounds),
              },
            }
          : fhirMapping.timing;
        onDosageInstructionChange({
          timing,
          as_needed_boolean: false,
          as_needed_for: undefined,
          text: preset ? preset.man : undefined,
        });
      }
    } else {
      // Non-standard M-A-N or freeform -- store as text
      onDosageInstructionChange({
        text: value,
        as_needed_boolean: false,
        as_needed_for: undefined,
        timing: undefined,
      });
    }
  };

  return (
    <Autocomplete
      options={options}
      value={currentValue}
      onChange={handleChange}
      onSearch={setSearchQuery}
      placeholder={t("frequency_placeholder")}
      inputPlaceholder={t("frequency_input_placeholder")}
      noOptionsMessage={t("no_frequency_found")}
      disabled={disabled}
      className={cn("text-sm", hasError && "border-red-500", className)}
      popoverContentClassName="w-80"
      showClearButton={false}
    />
  );
}
