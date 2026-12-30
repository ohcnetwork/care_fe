import { navigate } from "@/lib/router/navigate";
import {
  EncounterRead,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import encounterApi from "@/types/emr/encounter/encounterApi";
import {
  AppointmentFinalStatuses,
  AppointmentStatus,
} from "@/types/scheduling/schedule";
import scheduleApi from "@/types/scheduling/scheduleApi";
import { TokenActiveStatuses, TokenStatus } from "@/types/tokens/token/token";
import tokenApi from "@/types/tokens/token/tokenApi";
import { BatchRequestObject, useBatchRequest } from "@/Utils/request/batch";
import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

export const encounterRequiresDischarge = (
  encounter: Pick<EncounterRead, "encounter_class" | "status">,
) =>
  encounter.encounter_class === "imp" &&
  encounter.status !== EncounterStatus.DISCHARGED;

export const hasOpenAppointmentOrToken = (encounter: EncounterRead) =>
  appointmentAndTokenCloseRequests(encounter).length > 0;

export const navigateToDischarge = (
  encounter: Pick<EncounterRead, "id" | "facility" | "patient">,
) =>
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

/**
 * Writes a closed encounter's status and period into the cached encounter
 * lists. Their refetch can be refused: a user whose access to the patient
 * came through this encounter loses it once the encounter closes, and the
 * list would keep showing it as active.
 */
function patchCachedEncounterLists(
  queryClient: QueryClient,
  closed: Pick<EncounterRead, "id" | "status" | "period">,
) {
  for (const key of ["encounters", "encounterHistory"]) {
    queryClient.setQueriesData({ queryKey: [key] }, (data: unknown) => {
      const results = (data as { results?: unknown } | undefined)?.results;
      if (!Array.isArray(results)) return data;
      return {
        ...(data as object),
        results: results.map((item: { id?: string }) =>
          item.id === closed.id
            ? { ...item, status: closed.status, period: closed.period }
            : item,
        ),
      };
    });
  }
}

/**
 * Refreshes the encounter lists and cards that show an encounter's status,
 * including the bed board's tiles and booking sheet, which show the
 * encounter embedded in its facility's locations.
 */
export function refreshEncounterViews(
  queryClient: QueryClient,
  facilityId: string,
) {
  queryClient.invalidateQueries({ queryKey: ["encounters"] });
  queryClient.invalidateQueries({ queryKey: ["encounterHistory"] });
  for (const key of ["locations", "location", "location-associations"]) {
    queryClient.invalidateQueries({ queryKey: [key, facilityId] });
  }
}

export function useEncounterProgressController({
  encounter: defaultEncounter,
}: {
  encounter?: EncounterRead;
} = {}) {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const target = useRef<EncounterRead | undefined>(defaultEncounter);
  // `isPending` is stale between two clicks in the same render.
  const inFlight = useRef(false);

  const { mutate: executeBatch, isPending } = useBatchRequest({
    onSettled: () => {
      inFlight.current = false;
    },
    onSuccess: ({ results }) => {
      const encounter = target.current;
      if (!encounter) return;
      const closed = results.find((r) => r.reference_id === "encounter-closed");
      if (closed) {
        queryClient.invalidateQueries({
          queryKey: ["encounter", encounter.id],
        });
        const data = closed.data as EncounterRead | undefined;
        if (data?.id) patchCachedEncounterLists(queryClient, data);
        refreshEncounterViews(queryClient, encounter.facility.id);
        toast.success(t("encounter_marked_as_complete"));
      }

      if (results.some((r) => r.reference_id === "appointment-closed")) {
        queryClient.invalidateQueries({
          queryKey: ["encounter", encounter.id],
        });
        queryClient.invalidateQueries({ queryKey: ["appointment"] });
        queryClient.invalidateQueries({ queryKey: ["tokens"] });
        toast.success(t("appointment_closed_successfully"));
      }
    },
  });

  const run = (encounter: EncounterRead, requests: BatchRequestObject[]) => {
    if (!requests.length || inFlight.current) return;
    inFlight.current = true;
    target.current = encounter;
    executeBatch(requests);
  };

  const completeEverything = (encounter = defaultEncounter) => {
    if (!encounter) return;
    if (encounterRequiresDischarge(encounter)) {
      navigateToDischarge(encounter);
      return;
    }
    run(encounter, [
      encounterCloseRequest(encounter),
      ...appointmentAndTokenCloseRequests(encounter),
    ]);
  };

  const completeEncounter = (encounter = defaultEncounter) => {
    if (!encounter) return;
    if (encounterRequiresDischarge(encounter)) {
      navigateToDischarge(encounter);
      return;
    }
    run(encounter, [encounterCloseRequest(encounter)]);
  };

  const completeAppointment = (encounter = defaultEncounter) => {
    if (!encounter) return;
    run(encounter, appointmentAndTokenCloseRequests(encounter));
  };

  return {
    completeEverything,
    completeAppointment,
    completeEncounter,
    isPending,
  };
}

function encounterCloseRequest(encounter: EncounterRead): BatchRequestObject {
  return {
    api: encounterApi.update,
    referenceId: "encounter-closed",
    pathParams: { id: encounter.id },
    body: {
      ...encounter,
      status: EncounterStatus.COMPLETED,
      period: {
        start: encounter.period.start,
        end: encounter.period.end || new Date().toISOString(),
      },
    },
  };
}

function appointmentAndTokenCloseRequests(
  encounter: EncounterRead,
): BatchRequestObject[] {
  const requests: BatchRequestObject[] = [];
  const appointment = encounter.appointment;

  if (
    appointment?.id &&
    !AppointmentFinalStatuses.includes(appointment.status)
  ) {
    requests.push({
      api: scheduleApi.appointments.update,
      referenceId: "appointment-closed",
      pathParams: {
        facilityId: encounter.facility.id,
        id: appointment.id,
      },
      body: {
        status: AppointmentStatus.FULFILLED,
        note: appointment.note,
      },
    });
  }

  if (
    appointment?.token?.id &&
    TokenActiveStatuses.includes(appointment.token.status)
  ) {
    requests.push({
      api: tokenApi.update,
      referenceId: "token-closed",
      pathParams: {
        facility_id: encounter.facility.id,
        queue_id: appointment.token.queue.id,
        id: appointment.token.id,
      },
      body: {
        ...appointment.token,
        note: appointment.token.note,
        sub_queue: appointment.token.sub_queue?.id || null,
        status: TokenStatus.FULFILLED,
      },
    });
  }

  return requests;
}
