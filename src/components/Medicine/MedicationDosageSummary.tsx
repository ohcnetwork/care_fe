import { DosageInstructionList } from "@/components/Medicine/DosageInstructionList";
import { FormattedDosage } from "@/components/Medicine/FormattedDosage";
import {
  formatDuration,
  formatFrequency,
  formatSig,
} from "@/components/Medicine/utils";

import { MedicationRequestRead } from "@/types/emr/medicationRequest/medicationRequest";

/**
 * The dose, schedule and duration of a medication, with its instructions and
 * its note below.
 */
export function MedicationDosageSummary({
  medication,
}: {
  medication: MedicationRequestRead;
}) {
  return (
    <>
      <DosageInstructionList
        instructions={medication.dosage_instruction}
        gap="sm"
        itemClassName="text-sm font-medium text-gray-950 flex items-center gap-1 capitalize"
        renderItem={(di) => {
          const rest = [formatFrequency(di), formatDuration(di)]
            .filter(Boolean)
            .join(" × ");
          const instructions = [
            ...(di.additional_instruction ?? []).map(({ display }) => display),
            formatSig(di),
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <>
              <FormattedDosage instruction={di} fallback="-" />
              {rest && <span> × {rest}</span>}
              {instructions && (
                <span className="block font-normal normal-case text-gray-700">
                  {instructions}
                </span>
              )}
            </>
          );
        }}
      />
      {medication.note && (
        <span className="text-sm font-medium text-gray-700">
          {medication.note}
        </span>
      )}
    </>
  );
}
