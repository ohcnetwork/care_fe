import { TFunction } from "i18next";
import { CalendarDays, Home, Hospital } from "lucide-react";
import { useTranslation } from "react-i18next";

import { NavMain, NavigationLink } from "@/components/ui/sidebar/nav-main";

import { usePatientContext } from "@/hooks/usePatientUser";

import { PublicPatientRead } from "@/types/emr/patient/patient";

function generatePatientLinks(
  selectedUser: PublicPatientRead | null,
  t: TFunction,
): NavigationLink[] {
  if (!selectedUser) return [];

  return [
    {
      id: "patient.home",
      name: t("home"),
      url: "/patient/home",
      icon: <Home />,
    },
    {
      id: "patient.visits",
      name: t("visits"),
      url: "/patient/visits",
      icon: <CalendarDays />,
    },
    {
      id: "patient.nearby_facilities",
      name: t("nearby_facilities"),
      url: "/facilities",
      icon: <Hospital />,
    },
  ];
}

export function PatientNav() {
  const { t } = useTranslation();
  const patientUserContext = usePatientContext();
  const selectedPatient = patientUserContext?.selectedPatient;

  return (
    <NavMain
      label={t("patient_care")}
      links={generatePatientLinks(selectedPatient, t)}
    />
  );
}
