import { Check, UserPlus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { SidebarUserAvatar } from "@/components/ui/sidebar/sidebar-user-avatar";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { PatientAge } from "@/components/Patient/PatientAge";

import { PublicPatientRead } from "@/types/emr/patient/patient";

function PersonOption({
  patient,
  selected,
  onSelect,
}: {
  patient: PublicPatientRead;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors",
        selected
          ? "border-primary-300 bg-primary-50/60"
          : "border-transparent hover:bg-muted",
      )}
    >
      <SidebarUserAvatar name={patient.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{patient.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          <PatientAge patient={patient} /> · {t(`GENDER__${patient.gender}`)}
        </p>
      </div>
      {selected && <Check className="size-4 shrink-0 text-primary-700" />}
    </button>
  );
}

export function PeopleList({
  patients,
  selectedId,
  onSelect,
}: {
  patients: PublicPatientRead[];
  selectedId?: string;
  onSelect: (patient: PublicPatientRead) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div role="radiogroup" aria-label={t("switch_patient")}>
        {patients.map((patient) => (
          <PersonOption
            key={patient.id}
            patient={patient}
            selected={patient.id === selectedId}
            onSelect={() => onSelect(patient)}
          />
        ))}
      </div>
      <ButtonLink
        variant="ghost"
        className="w-full justify-start text-primary-700"
        to="/patient/profile/add"
      >
        <UserPlus />
        <span>{t("add_a_person")}</span>
      </ButtonLink>
    </>
  );
}
