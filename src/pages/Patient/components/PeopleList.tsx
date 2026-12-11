import { Radio } from "@base-ui/react/radio";
import { Check, UserPlus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { RadioGroup } from "@/components/ui/radio-group";
import { SidebarUserAvatar } from "@/components/ui/sidebar/sidebar-user-avatar";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { PatientAge } from "@/components/Patient/PatientAge";

import { PublicPatientRead } from "@/types/emr/patient/patient";

function PersonOption({
  patient,
  selected,
  onPick,
}: {
  patient: PublicPatientRead;
  selected: boolean;
  onPick?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Radio.Root
      value={patient.id}
      onClick={onPick}
      className={cn(
        "flex w-full cursor-pointer items-center gap-3 rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
    </Radio.Root>
  );
}

export function PeopleList({
  patients,
  selectedId,
  onSelect,
  onPick,
}: {
  patients: PublicPatientRead[];
  selectedId?: string;
  onSelect: (patient: PublicPatientRead) => void;
  onPick?: (patient: PublicPatientRead) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <RadioGroup
        aria-label={t("switch_patient")}
        className="gap-0"
        value={selectedId ?? ""}
        onValueChange={(id) => {
          const patient = patients.find((item) => item.id === id);
          if (patient) onSelect(patient);
        }}
      >
        {patients.map((patient) => (
          <PersonOption
            key={patient.id}
            patient={patient}
            selected={patient.id === selectedId}
            onPick={onPick && (() => onPick(patient))}
          />
        ))}
      </RadioGroup>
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
