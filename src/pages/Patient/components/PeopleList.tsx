import { Radio } from "@base-ui/react/radio";
import { Check, UserPlus } from "lucide-react";
import { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { RadioGroup } from "@/components/ui/radio-group";
import { SidebarUserAvatar } from "@/components/ui/sidebar/sidebar-user-avatar";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { PatientAge } from "@/components/Patient/PatientAge";

import {
  BloodGroupChoices,
  PublicPatientRead,
} from "@/types/emr/patient/patient";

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
  const hasBloodGroup =
    patient.blood_group && patient.blood_group !== BloodGroupChoices.Unknown;
  return (
    <Radio.Root
      value={patient.id}
      onClick={onPick}
      className={cn(
        "flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected
          ? "border-[1.5px] border-primary-700 bg-primary-50"
          : "border border-gray-200 bg-white hover:border-gray-300",
      )}
    >
      <SidebarUserAvatar name={patient.name} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="wrap-break-word text-base font-bold text-gray-900">
          {patient.name}
        </span>
        <span className="text-xs text-gray-600">
          <PatientAge patient={patient} /> · {t(`GENDER__${patient.gender}`)}
          {hasBloodGroup &&
            ` · ${t(`BLOOD_GROUP_LONG__${patient.blood_group}`)}`}
        </span>
      </div>
      {selected && (
        <span className="flex size-5.5 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white">
          <Check className="size-3.5" strokeWidth={3.2} />
        </span>
      )}
    </Radio.Root>
  );
}

export function PeopleList({
  patients,
  selectedId,
  onSelect,
  onPick,
  addAction,
  onAdd,
}: {
  patients: PublicPatientRead[];
  selectedId?: string;
  onSelect: (patient: PublicPatientRead) => void;
  onPick?: (patient: PublicPatientRead) => void;
  addAction?: ReactNode;
  onAdd?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <RadioGroup
        aria-label={t("switch_patient")}
        className="gap-2"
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
      {addAction ?? (
        <ButtonLink
          onClick={onAdd}
          variant="outline"
          className="h-auto w-full rounded-2xl border-dashed p-3.5 font-semibold text-primary-700 hover:border-primary-700 hover:bg-primary-50"
          to="/patient/profile/add"
        >
          <UserPlus />
          <span>{t("add_a_family_member")}</span>
        </ButtonLink>
      )}
    </div>
  );
}
