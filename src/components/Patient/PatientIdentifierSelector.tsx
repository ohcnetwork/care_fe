import { useQueryClient } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import { PatientIdentifierFilter } from "@/components/Patient/PatientIdentifierFilter";

import query from "@/Utils/request/query";
import {
  PartialPatientModel,
  PatientListRead,
} from "@/types/emr/patient/patient";
import patientApi from "@/types/emr/patient/patientApi";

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
  const queryClient = useQueryClient();
  const selection = useRef(0);

  return (
    <div className="flex flex-col gap-3">
      <PatientIdentifierFilter
        label={t("select_patient")}
        patientId={selectedPatient?.id}
        patientName={selectedPatient?.name}
        onSelect={async (id, _name, patient) => {
          // A newer pick or clear supersedes a record still loading.
          const current = ++selection.current;
          if (!id) return onClearPatient();
          // A scan gives only the patient's id: load their record. A failed
          // load shows its error, rejects and selects no one.
          const record =
            patient ??
            (await queryClient.query({
              queryKey: ["patient", id],
              queryFn: query(patientApi.get, { pathParams: { id } }),
            }));
          if (record && current === selection.current) onPatientSelect(record);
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
