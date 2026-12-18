import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { CareTeamSheet } from "@/components/CareTeam/CareTeamSheet";
import { LocationSheet } from "@/components/Location/LocationSheet";
import LinkDepartmentsSheet from "@/components/Patient/LinkDepartmentsSheet";

import { getPermissions, Permissions } from "@/common/Permissions";

import { DispenseButton } from "@/components/Consumable/DispenseButton";
import { usePermissions } from "@/context/PermissionContext";
import { navigate } from "@/lib/router/navigate";
import { useQueryParams } from "@/lib/router/queryParams";
import { encounterShowSearch } from "@/lib/router/search/encounter";
import { MarkEncounterAsCompletedDialog } from "@/pages/Encounters/MarkEncounterAsCompletedDialog";
import { encounterRequiresDischarge } from "@/pages/Encounters/utils/useEncounterProgressController";
import {
  completedEncounterStatus,
  EncounterRead,
  inactiveEncounterStatus,
} from "@/types/emr/encounter/encounter";
import encounterApi from "@/types/emr/encounter/encounterApi";
import { PatientRead } from "@/types/emr/patient/patient";
import patientApi from "@/types/emr/patient/patientApi";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";

type EncounterContextType = {
  facilityId?: string;
  patientId: string;
  primaryEncounterId: string;
  selectedEncounterId: string;

  patient: PatientRead | undefined;
  primaryEncounter: EncounterRead | undefined;
  selectedEncounter: EncounterRead | undefined;
  isPatientLoading: boolean;
  isPrimaryEncounterLoading: boolean;
  isSelectedEncounterLoading: boolean;
  setSelectedEncounter: (encounterId: string | null) => void;
  primaryEncounterPermissions: Permissions;
  selectedEncounterPermissions: Permissions;
  patientPermissions: Permissions;

  canReadPrimaryEncounter: boolean;
  canReadSelectedEncounter: boolean;
  canReadClinicalData: boolean;
  canReadPatientHistory: boolean;

  canWritePrimaryEncounter: boolean;
  canWriteSelectedEncounter: boolean;
  canRestartSelectedEncounter: boolean;
  canWriteClinicalData: boolean;

  actions: {
    assignLocation: () => void;
    markAsCompleted: (completeEverything?: boolean) => void;
    viewLocationHistory: () => void;
    manageCareTeam: () => void;
    manageDepartments: () => void;
    dispenseMedicine: () => void;
    dispense: () => void;
    restartEncounter: () => void;
  };
};

enum EncounterAction {
  MarkAsCompleted,
  ConfirmMarkAsCompleted,
  AssignLocation,
  LocationHistory,
  ManageCareTeam,
  ManageDepartments,
  DispenseMedicine,
  Dispense,
}

const encounterContext = createContext<EncounterContextType | undefined>(
  undefined,
);

export function EncounterProvider({
  children,
  encounterId: primaryEncounterId,
  facilityId,
  patientId,
}: {
  children: React.ReactNode;
  encounterId: string;
  facilityId?: string;
  patientId: string;
}) {
  const [
    { selectedEncounter: selectedEncounterId = primaryEncounterId },
    setQParams,
  ] = useQueryParams(encounterShowSearch);

  const { data: patient, isLoading: isPatientLoading } = useQuery({
    queryKey: ["patient", patientId, facilityId],
    queryFn: query(patientApi.get, {
      pathParams: { id: patientId },
      queryParams: { facility: facilityId },
      silent: true,
    }),
  });

  const { data: primaryEncounter, isLoading: isPrimaryEncounterLoading } =
    useQuery({
      queryKey: ["encounter", primaryEncounterId],
      queryFn: query(encounterApi.get, {
        pathParams: { id: primaryEncounterId },
        queryParams: facilityId
          ? { facility: facilityId }
          : { patient: patientId },
      }),
    });

  const { data: selectedEncounter, isLoading: isSelectedEncounterLoading } =
    useQuery({
      queryKey: ["encounter", selectedEncounterId],
      queryFn: query(encounterApi.get, {
        pathParams: { id: selectedEncounterId },
        queryParams: facilityId
          ? { facility: facilityId }
          : { patient: patientId },
      }),
    });

  const setSelectedEncounter = useCallback(
    (encounterId: string | null) => {
      setQParams(
        { selectedEncounter: encounterId },
        { replace: false, overwrite: false },
      );
    },
    [setQParams],
  );

  const { hasPermission } = usePermissions();

  // Memoized so the context value below stays stable across the provider's
  // re-renders (it re-renders on every URL change via useQueryParams).
  const primaryEncounterPermissions = useMemo(
    () => getPermissions(hasPermission, primaryEncounter?.permissions ?? []),
    [hasPermission, primaryEncounter?.permissions],
  );

  const selectedEncounterPermissions = useMemo(
    () => getPermissions(hasPermission, selectedEncounter?.permissions ?? []),
    [hasPermission, selectedEncounter?.permissions],
  );

  const patientPermissions = useMemo(
    () => getPermissions(hasPermission, patient?.permissions ?? []),
    [hasPermission, patient?.permissions],
  );

  // User can access the selected encounter if they have read encounter
  const canReadSelectedEncounter =
    selectedEncounterPermissions.canReadEncounter;

  // User can access clinical data if they have canViewClinicalData permission or canViewEncounter permission
  const canReadClinicalData =
    patientPermissions.canViewClinicalData ||
    selectedEncounterPermissions.canReadEncounterClinicalData;

  // User can edit the selected encounter if it was accessed via facility scope, is the same as the primary encounter in view, and is active
  const canWriteSelectedEncounter =
    !!facilityId &&
    selectedEncounterId === primaryEncounterId &&
    !!selectedEncounter &&
    !inactiveEncounterStatus.includes(selectedEncounter.status);

  // User can restart the selected encounter if it was accessed via facility scope, is the same as the primary encounter in view, and is completed
  const canRestartSelectedEncounter =
    !!facilityId &&
    selectedEncounterId === primaryEncounterId &&
    !!selectedEncounter &&
    completedEncounterStatus.includes(selectedEncounter.status);

  // User can access the current encounter if they have canReadEncounter permission
  const canReadPrimaryEncounter = primaryEncounterPermissions.canReadEncounter;
  // User can edit the current encounter if it was accessed via facility scope and is active
  const canWritePrimaryEncounter =
    canReadPrimaryEncounter &&
    !!facilityId &&
    !!primaryEncounter &&
    !inactiveEncounterStatus.includes(primaryEncounter.status);

  // User can write clinical data if they have canViewClinicalData permission and can write the selected encounter
  const canWriteClinicalData = canReadClinicalData && canWriteSelectedEncounter;

  const [activeAction, setActiveAction] = useState<EncounterAction | null>(
    null,
  );
  const [completeEverything, setCompleteEverything] = useState(false);

  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const { mutate: restartEncounterMutation } = useMutation({
    mutationFn: mutate(encounterApi.restart, {
      pathParams: { id: selectedEncounter?.id ?? "" },
    }),
    onSuccess: () => {
      toast.success(t("encounter_restarted_successfully"));
      queryClient.invalidateQueries({ queryKey: ["encounters"] });
      queryClient.invalidateQueries({
        queryKey: ["encounter", selectedEncounter?.id],
      });
      if (selectedEncounter) {
        navigate({
          to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab",
          params: {
            facilityId: selectedEncounter.facility.id,
            patientId: selectedEncounter.patient.id,
            encounterId: selectedEncounter.id,
            tab: "updates",
          },
        });
      }
    },
    onError: () => {
      toast.error(t("failed_to_restart_encounter"));
    },
  });

  const actions = useMemo<EncounterContextType["actions"]>(
    () => ({
      markAsCompleted: (completeEverythingToMark = false) => {
        if (!selectedEncounter) {
          toast.error(t("encounter_not_found"));
          return;
        }
        if (encounterRequiresDischarge(selectedEncounter)) {
          navigate({
            to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/questionnaire/$questionnaireId",
            params: {
              facilityId: selectedEncounter.facility.id,
              patientId: selectedEncounter.patient.id,
              encounterId: selectedEncounter.id,
              questionnaireId: "encounter",
            },
            search: { toDischarge: "true" },
          });
          return;
        }
        setCompleteEverything(completeEverythingToMark);
        setActiveAction(EncounterAction.MarkAsCompleted);
      },
      assignLocation: () => {
        setActiveAction(EncounterAction.AssignLocation);
      },
      viewLocationHistory: () => {
        setActiveAction(EncounterAction.LocationHistory);
      },
      manageCareTeam: () => {
        setActiveAction(EncounterAction.ManageCareTeam);
      },
      manageDepartments: () => {
        setActiveAction(EncounterAction.ManageDepartments);
      },
      dispenseMedicine: () => {
        setActiveAction(EncounterAction.DispenseMedicine);
      },
      dispense: () => {
        setActiveAction(EncounterAction.Dispense);
      },
      restartEncounter: () => {
        restartEncounterMutation({});
      },
    }),
    [selectedEncounter, t, restartEncounterMutation],
  );

  const value = useMemo<EncounterContextType>(
    () => ({
      facilityId,
      patientId,
      primaryEncounterId,
      selectedEncounterId,
      patient: patient ?? primaryEncounter?.patient,
      primaryEncounter,
      selectedEncounter,
      isPatientLoading,
      isPrimaryEncounterLoading,
      isSelectedEncounterLoading,
      setSelectedEncounter,
      primaryEncounterPermissions,
      selectedEncounterPermissions,
      patientPermissions,
      canReadSelectedEncounter,
      canWriteSelectedEncounter,
      canRestartSelectedEncounter,
      canReadPrimaryEncounter,
      canWritePrimaryEncounter,
      canReadClinicalData,
      canReadPatientHistory: patientPermissions.canViewClinicalData,
      canWriteClinicalData,
      actions,
    }),
    [
      facilityId,
      patientId,
      primaryEncounterId,
      selectedEncounterId,
      patient,
      primaryEncounter,
      selectedEncounter,
      isPatientLoading,
      isPrimaryEncounterLoading,
      isSelectedEncounterLoading,
      setSelectedEncounter,
      primaryEncounterPermissions,
      selectedEncounterPermissions,
      patientPermissions,
      canReadSelectedEncounter,
      canWriteSelectedEncounter,
      canRestartSelectedEncounter,
      canReadPrimaryEncounter,
      canWritePrimaryEncounter,
      canReadClinicalData,
      canWriteClinicalData,
      actions,
    ],
  );

  return (
    <encounterContext.Provider value={value}>
      {children}

      {selectedEncounter && (
        <>
          <MarkEncounterAsCompletedDialog
            open={activeAction === EncounterAction.MarkAsCompleted}
            onOpenChange={(open) => {
              setActiveAction(open ? EncounterAction.MarkAsCompleted : null);
              if (!open) setCompleteEverything(false);
            }}
            encounter={selectedEncounter}
            completeEverythingToMark={completeEverything}
          />
          <LocationSheet
            readOnly={!canWriteSelectedEncounter}
            open={
              activeAction === EncounterAction.AssignLocation ||
              activeAction === EncounterAction.LocationHistory
            }
            onOpenChange={(open) => {
              setActiveAction(open ? EncounterAction.AssignLocation : null);
            }}
            facilityId={selectedEncounter.facility.id}
            history={selectedEncounter.location_history}
            encounter={selectedEncounter}
            defaultTab={
              activeAction === EncounterAction.LocationHistory
                ? "history"
                : "assign"
            }
          />
          <CareTeamSheet
            open={activeAction === EncounterAction.ManageCareTeam}
            setOpen={(open) => {
              setActiveAction(open ? EncounterAction.ManageCareTeam : null);
            }}
            encounter={selectedEncounter}
            canWrite={canWriteSelectedEncounter}
          />
          <LinkDepartmentsSheet
            entityType="encounter"
            entityId={selectedEncounter.id}
            currentOrganizations={selectedEncounter.organizations}
            facilityId={selectedEncounter.facility.id}
            open={activeAction === EncounterAction.ManageDepartments}
            setOpen={(open) => {
              setActiveAction(open ? EncounterAction.ManageDepartments : null);
            }}
            trigger={<span />}
          />
        </>
      )}

      {facilityId && (
        <DispenseButton
          open={activeAction === EncounterAction.Dispense}
          setOpen={(open) => {
            setActiveAction(open ? EncounterAction.Dispense : null);
          }}
          facilityId={facilityId}
        />
      )}
    </encounterContext.Provider>
  );
}

export function useEncounter() {
  const context = useContext(encounterContext);
  if (!context) {
    throw new Error("useEncounter must be used within an EncounterProvider");
  }
  return context;
}

/** Encounter context when rendered inside an EncounterProvider, otherwise undefined. */
export function useEncounterSilently() {
  return useContext(encounterContext);
}
