import { HasPermissionFn, getPermissions } from "@/common/Permissions";
import { PatientReferralsTab } from "./PatientReferrals";

import { PatientRead } from "@/types/emr/patient/patient";

import { Demography } from "@/components/Patient/PatientDetailsTab/Demography";
import EncounterHistory from "@/components/Patient/PatientDetailsTab/EncounterHistory";
import { ClinicalHistory } from "./ClinicalHistory";

import { BookingsList } from "@/pages/Appointments/BookAppointment/BookingsList";
import { Accounts } from "./Accounts";
import { PatientFilesTab } from "./PatientFiles";
import { PatientNotesTab } from "./PatientNotes";
import { PatientUsers } from "./PatientUsers";
import { ResourceRequests } from "./ResourceRequests";
import { Updates } from "./patientUpdates";

export interface PatientProps {
  facilityId?: string;
  patientId: string;
  patientData: PatientRead;
}

export interface Tab {
  route: string;
  component: (props: PatientProps) => React.ReactNode;
  visible?: boolean;
}

interface Tabs {
  getPatientTabs: Tab[];
}

export const BASE_PATIENT_TABS: Tab[] = [
  {
    route: "demography",
    component: Demography,
  },
  {
    route: "appointments",
    component: BookingsList,
  },
  {
    route: "encounters",
    component: EncounterHistory,
  },
  {
    route: "updates",
    component: Updates,
  },
  {
    route: "referrals",
    component: PatientReferralsTab,
  },
  {
    route: "resource_requests",
    component: ResourceRequests,
  },
  {
    route: "users",
    component: PatientUsers,
  },
  {
    route: "notes",
    component: PatientNotesTab,
  },
  {
    route: "files",
    component: PatientFilesTab,
  },
  {
    route: "accounts",
    component: Accounts,
  },
  {
    route: "clinical_history",
    component: ClinicalHistory,
  },
];

export function getTabs(
  permissions: string[],
  hasPermission: HasPermissionFn,
  facilityId?: string,
): Tabs {
  const {
    canViewAppointments,
    canReadEncounter,
    canViewClinicalData,
    canViewPatientQuestionnaireResponses,
    canListEncounters,
    canViewPatients,
    canReadReferral,
    canCreateReferral,
    canReadAccount,
  } = getPermissions(hasPermission, permissions);

  const getTabVisibility = (tab: Tab) => {
    switch (tab.route) {
      case "accounts":
        return { ...tab, visible: !!facilityId && canReadAccount };
      case "referrals":
        return { ...tab, visible: canReadReferral || canCreateReferral };
      case "appointments":
        return { ...tab, visible: canViewAppointments };
      case "encounters":
        return { ...tab, visible: canListEncounters || canViewPatients };
      case "files":
        return { ...tab, visible: canReadEncounter || canViewClinicalData };
      case "clinical_history":
      case "notes":
        return { ...tab, visible: canViewClinicalData };
      case "updates":
        return {
          ...tab,
          visible: canViewPatientQuestionnaireResponses,
        };
      default:
        return tab;
    }
  };

  return {
    getPatientTabs: BASE_PATIENT_TABS.map((tab) =>
      getTabVisibility(tab),
    ).filter((tab) => tab.visible ?? true),
  };
}

// For router types
export const patientTabs = BASE_PATIENT_TABS;
