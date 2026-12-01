import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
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

import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";
import { MarkEncounterAsCompletedDialog } from "@/pages/Encounters/MarkEncounterAsCompletedDialog";
import { encounterRequiresDischarge } from "@/pages/Encounters/utils/useEncounterProgressController";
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
  const { facilityId } = useParams({ strict: false });
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCompleteDialogOpen, setIsCompleteDialogOpen] = useState(false);

  const isCompleted = encounter.status === EncounterStatus.COMPLETED;
  // As on the encounter page, only an active encounter opened from its own
  // facility can be completed.
  const canComplete =
    !inactiveEncounterStatus.includes(encounter.status) &&
    facilityId === encounter.facility.id;
  const requiresDischarge = encounterRequiresDischarge(encounter);

  // The cards hold the list response; completing needs the full encounter
  // (its appointment and token). Load it while the menu is open so the
  // dialog opens without a wait.
  const {
    data: fullEncounter,
    isFetching: isLoadingEncounter,
    refetch: loadEncounter,
  } = useQuery({
    queryKey: ["encounter", encounter.id],
    queryFn: query(encounterApi.get, { pathParams: { id: encounter.id } }),
    enabled:
      canComplete && !requiresDischarge && (isMenuOpen || isCompleteDialogOpen),
  });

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
    // An inpatient encounter is completed through the discharge form.
    if (requiresDischarge) {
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
    // If loading the encounter failed (the error shows as a toast), the item
    // stays enabled, and clicking it loads the encounter again.
    const loaded = fullEncounter ?? (await loadEncounter()).data;
    if (loaded) setIsCompleteDialogOpen(true);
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
              disabled={!fullEncounter && isLoadingEncounter}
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
      {fullEncounter && (
        <MarkEncounterAsCompletedDialog
          open={isCompleteDialogOpen}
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
