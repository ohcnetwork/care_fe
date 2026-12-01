import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, RotateCcw, Settings } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { getPermissions } from "@/common/Permissions";
import { usePermissions } from "@/context/PermissionContext";
import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";
import { MarkEncounterAsCompletedDialog } from "@/pages/Encounters/MarkEncounterAsCompletedDialog";
import {
  encounterRequiresDischarge,
  refreshEncounterViews,
} from "@/pages/Encounters/utils/useEncounterProgressController";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import {
  EncounterListRead,
  EncounterRead,
  EncounterStatus,
  inactiveEncounterStatus,
} from "@/types/emr/encounter/encounter";
import encounterApi from "@/types/emr/encounter/encounterApi";
import { AppointmentFinalStatuses } from "@/types/scheduling/schedule";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";

export interface EncounterActionsProps {
  encounter: EncounterRead | EncounterListRead;
  /**
   * The gear button's size: "compact" (32px, the default) for cards and
   * headers, or "default", the standard icon button.
   */
  triggerSize?: "compact" | "default";
}

export function EncounterActions({
  encounter,
  triggerSize = "compact",
}: EncounterActionsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const { facilityId, facility } = useCurrentFacilitySilently();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCompleteDialogOpen, setIsCompleteDialogOpen] = useState(false);

  const isCompleted = encounter.status === EncounterStatus.COMPLETED;
  const { canWriteEncounter } = getPermissions(
    hasPermission,
    facility?.permissions ?? [],
  );
  // As on the encounter page, only an active encounter of the facility in
  // view can be completed, here by a user who can write its encounters.
  const canComplete =
    canWriteEncounter &&
    !inactiveEncounterStatus.includes(encounter.status) &&
    facilityId === encounter.facility.id;

  // The cards hold the list response; completing needs the full encounter
  // (its appointment and token). Load it while the menu is open so the
  // dialog opens without a wait, and so a click uses the encounter as it is
  // now. Scoped to the facility, like the encounter page's query under the
  // same key.
  const {
    data: fullEncounter,
    isFetching: isLoadingEncounter,
    isError: loadFailed,
    refetch: loadEncounter,
  } = useQuery({
    queryKey: ["encounter", encounter.id],
    queryFn: query(encounterApi.get, {
      pathParams: { id: encounter.id },
      queryParams: { facility: encounter.facility.id },
    }),
    enabled: canComplete && (isMenuOpen || isCompleteDialogOpen),
  });
  // The loaded encounter can be newer than the card's.
  const requiresDischarge = encounterRequiresDischarge(
    fullEncounter ?? encounter,
  );

  const { mutate: restartEncounter, isPending: isRestarting } = useMutation({
    mutationFn: mutate(encounterApi.restart, {
      pathParams: { id: encounter.id },
    }),
    onSuccess: () => {
      toast.success(t("encounter_restarted_successfully"));
      queryClient.invalidateQueries({ queryKey: ["encounters"] });
      queryClient.invalidateQueries({ queryKey: ["encounter", encounter.id] });
      navigate({
        to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab",
        params: {
          facilityId: encounter.facility.id,
          patientId: encounter.patient.id,
          encounterId: encounter.id,
          tab: "updates",
        },
      });
    },
    onError: () => {
      toast.error(t("failed_to_restart_encounter"));
    },
  });

  const handleRestart = () => {
    restartEncounter({});
  };

  const handleComplete = async () => {
    // Act only on a successful load. If loading failed (the error shows as a
    // toast), the query can still hold an older copy, so the item stays
    // enabled and clicking it loads the encounter again.
    const loaded =
      fullEncounter && !loadFailed
        ? fullEncounter
        : await loadEncounter().then((result) =>
            result.isSuccess ? result.data : undefined,
          );
    if (!loaded) return;
    // The card can be older than the encounter. If it is no longer active
    // (completed elsewhere), refresh the cards instead of completing it.
    if (inactiveEncounterStatus.includes(loaded.status)) {
      refreshEncounterViews(queryClient, encounter.facility.id);
      return;
    }
    // An inpatient encounter is completed through the discharge form.
    if (encounterRequiresDischarge(loaded)) {
      navigate({
        to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/questionnaire/$questionnaireId",
        params: {
          facilityId: encounter.facility.id,
          patientId: encounter.patient.id,
          encounterId: encounter.id,
          questionnaireId: "encounter",
        },
        search: { toDischarge: "true" },
      });
      return;
    }
    setIsCompleteDialogOpen(true);
  };

  // Only show actions dropdown if there are any actions available
  if (!isCompleted && !canComplete) {
    return null;
  }

  return (
    <>
      <DropdownMenu open={isMenuOpen} onOpenChange={setIsMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              triggerSize === "compact" && "size-8",
              "text-gray-500 hover:text-gray-700",
            )}
            aria-label={t("encounter_actions")}
            disabled={isRestarting}
          >
            <Settings className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {isCompleted && (
            <DropdownMenuItem
              onClick={handleRestart}
              disabled={isRestarting}
              className="cursor-pointer"
            >
              <RotateCcw className="mr-2 size-4" />
              {t("restart_encounter")}
            </DropdownMenuItem>
          )}
          {canComplete && (
            <DropdownMenuItem
              onClick={handleComplete}
              disabled={isLoadingEncounter}
              className="cursor-pointer"
            >
              <CircleCheck className="mr-2 size-4" />
              {requiresDischarge
                ? t("mark_for_discharge")
                : t("complete_encounter")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Mounted only while open: one card's dialog at a time. */}
      {isCompleteDialogOpen && fullEncounter && (
        <MarkEncounterAsCompletedDialog
          open
          onOpenChange={setIsCompleteDialogOpen}
          encounter={fullEncounter}
          completeEverythingToMark={hasOpenAppointment(fullEncounter)}
        />
      )}
    </>
  );
}

/**
 * Completing from a card also closes the encounter's open appointment and
 * token, as Complete does in the encounter's appointment bar; the dialog says
 * so when there is one. Without an appointment the API sends `{}`.
 */
const hasOpenAppointment = ({ appointment }: EncounterRead) =>
  !!appointment?.id && !AppointmentFinalStatuses.includes(appointment.status);
