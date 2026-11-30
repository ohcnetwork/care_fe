import { UserPlus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import { PatientIdentifierFilter } from "@/components/Patient/PatientIdentifierFilter";

import {
  PartialPatientModel,
  PatientListRead,
  PatientRead,
} from "@/types/emr/patient/patient";

export interface PatientIdentifierSelectorProps {
  selectedPatient: PatientListRead | PartialPatientModel | null;
  onPatientSelect: (patient: PatientListRead | PartialPatientModel) => void;
  onClearPatient: () => void;
  onRegisterNewPatient?: () => void;
}

/**
 * Picks the patient a form is for, with the shared patient search: the
 * chosen patient shows as its chip until removed.
 */
export function PatientIdentifierSelector({
  selectedPatient,
  onPatientSelect,
  onClearPatient,
  onRegisterNewPatient,
}: PatientIdentifierSelectorProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-3">
      <PatientIdentifierFilter
        label={t("select_patient")}
        patientId={selectedPatient?.id}
        patientName={selectedPatient?.name}
        onSelect={(id, name, patient) => {
          if (!id) onClearPatient();
          // A scan gives only the patient's id.
          else onPatientSelect(patient ?? ({ id, name } as PatientRead));
        }}
        scanLabelClassName="hidden sm:inline"
      />
      {!selectedPatient && onRegisterNewPatient && (
        <Button
          variant="outline"
          className="w-full"
          onClick={onRegisterNewPatient}
        >
          <UserPlus className="size-4" />
          {t("add_new_patient")}
        </Button>
      )}
    </div>
  );
}
