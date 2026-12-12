import { TFunction } from "i18next";

import {
  formatAdditionalInstructions,
  formatDosage,
  formatDuration,
} from "@/components/Medicine/utils";

import {
  INACTIVE_MEDICATION_STATUSES,
  MedicationRequestDosageInstruction,
  getFrequencyDisplayLabel,
} from "@/types/emr/medicationRequest/medicationRequest";
import {
  PublicMedicationPrescriptionRetrieve,
  PublicPrescribedMedication,
} from "@/types/otp/records";

const INACTIVE_STATUSES: readonly string[] = INACTIVE_MEDICATION_STATUSES;

interface Dosage {
  dose: string;
  when: string;
  duration: string;
  notes: string;
}

function describeDosage(
  instruction: MedicationRequestDosageInstruction,
  t: TFunction,
): Dosage {
  const reason = instruction.as_needed_for?.display;
  const when = instruction.as_needed_boolean
    ? reason
      ? t("when_needed_for", { reason })
      : t("when_needed")
    : getFrequencyDisplayLabel(instruction);
  return {
    dose: formatDosage(instruction),
    when,
    duration: formatDuration(instruction),
    notes: [
      instruction.route?.display,
      instruction.method?.display,
      instruction.site?.display,
      formatAdditionalInstructions(instruction),
      instruction.patient_instruction,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

export interface MedicationView {
  id: string;
  name: string;
  inactiveStatus?: string;
  dosages: Dosage[];
}

function toView(
  medication: PublicPrescribedMedication,
  t: TFunction,
): MedicationView {
  const inactive =
    !!medication.status && INACTIVE_STATUSES.includes(medication.status);
  return {
    id: medication.id,
    name:
      medication.medication?.display ??
      medication.requested_product?.name ??
      t("medication"),
    inactiveStatus: inactive
      ? t(`medication_status__${medication.status}`)
      : undefined,
    dosages: [...medication.dosage_instruction]
      .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0))
      .map((instruction) => describeDosage(instruction, t)),
  };
}

// Leaves out orders not to give a drug and ones entered by mistake.
export function prescribedMedicines(
  prescription: PublicMedicationPrescriptionRetrieve,
  t: TFunction,
) {
  return prescription.medications
    .filter(
      (medication) =>
        !medication.do_not_perform && medication.status !== "entered_in_error",
    )
    .map((medication) => toView(medication, t));
}
