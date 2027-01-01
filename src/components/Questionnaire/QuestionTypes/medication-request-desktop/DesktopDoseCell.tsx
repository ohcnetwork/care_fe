import { useTranslation } from "react-i18next";

import { MedicationDoseInput } from "@/components/Questionnaire/QuestionTypes/MedicationDoseInput";

import { MedicationRequestDosageInstruction } from "@/types/emr/medicationRequest/medicationRequest";

interface DesktopDoseCellProps {
  id: string;
  label: string;
  dosageInstruction: MedicationRequestDosageInstruction;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (updates: Partial<MedicationRequestDosageInstruction>) => void;
}

/**
 * The dose of one dose line, as on mobile: a single dose typed in the field,
 * or a range (1–2 tablets each time) from the Single dose / Dose range switch
 * atop its list, in the same popup.
 */
export function DesktopDoseCell({
  id,
  label,
  dosageInstruction,
  disabled,
  invalid,
  onChange,
}: DesktopDoseCellProps) {
  const { t } = useTranslation();
  const doseAndRate = dosageInstruction.dose_and_rate;
  return (
    <MedicationDoseInput
      id={id}
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder={t("dose_placeholder")}
      quantity={doseAndRate?.dose_quantity}
      range={doseAndRate?.dose_range}
      disabled={disabled}
      onChange={(value) =>
        onChange({
          dose_and_rate: {
            type: "ordered",
            dose_quantity: value,
            dose_range: undefined,
          },
        })
      }
      onRangeChange={(next) =>
        onChange({
          dose_and_rate: {
            type: "ordered",
            dose_quantity: undefined,
            dose_range: next,
          },
        })
      }
    />
  );
}
