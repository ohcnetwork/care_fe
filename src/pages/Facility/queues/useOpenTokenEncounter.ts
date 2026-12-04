import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addDays, isWithinInterval, subDays } from "date-fns";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  canCreateEncounterFromSchedule,
  createEncounterWithCareTeam,
  getScheduleEncounterRequest,
} from "@/components/Encounter/scheduleEncounter";

import { navigate } from "@/lib/router/navigate";
import { EncounterStatus } from "@/types/emr/encounter/encounter";
import { AppointmentStatus } from "@/types/scheduling/schedule";
import scheduleApi from "@/types/scheduling/scheduleApi";
import tokenApi from "@/types/tokens/token/tokenApi";
import { handleHttpError } from "@/Utils/request/errorHandler";
import mutate from "@/Utils/request/mutate";
import { callApi } from "@/Utils/request/query";

interface TokenRef {
  queueId: string;
  tokenId: string;
}

/**
 * The requests that move a token in-service and open its encounter, which
 * `TokenEncounterProgress` blocks the page for.
 */
export const tokenEncounterMutationKey = ["token-encounter"];

/**
 * Opens a token's encounter. A booked token without one gets it created here,
 * from its schedule's defaults, when they name an encounter type and a
 * department; the consultation starts, as with "Start consultation" on the
 * appointment page. Otherwise the token page takes over: it opens the
 * appointment with the encounter form, or the patient search.
 */
export function useOpenTokenEncounter(facilityId: string) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // `isPending` reaches the next render a tick late; without this a fast
  // double click would create two encounters.
  const openingRef = useRef(false);

  const openTokenPage = ({ queueId, tokenId }: TokenRef) =>
    navigate({
      to: "/facility/$facilityId/queue/$queueId/token/$tokenId",
      params: { facilityId, queueId, tokenId },
    });

  const { mutate: openEncounter, isPending } = useMutation({
    mutationKey: tokenEncounterMutationKey,
    mutationFn: async ({ queueId, tokenId }: TokenRef) => {
      const token = await callApi(tokenApi.get, {
        pathParams: { facility_id: facilityId, queue_id: queueId, id: tokenId },
      });
      if (token.encounter) {
        return {
          patientId: token.encounter.patient.id,
          encounterId: token.encounter.id,
        };
      }
      if (!token.booking?.id || !token.patient) return null;

      const appointment = await callApi(scheduleApi.appointments.retrieve, {
        pathParams: { facilityId, id: token.booking.id },
      });
      const defaults = appointment.token_slot.availability.schedule;
      const slotStart = appointment.token_slot.start_datetime;
      if (
        ![AppointmentStatus.BOOKED, AppointmentStatus.CHECKED_IN].includes(
          appointment.status,
        ) ||
        // As with "Start consultation": only within a day of the slot.
        !isWithinInterval(new Date(), {
          start: subDays(slotStart, 1),
          end: addDays(slotStart, 1),
        }) ||
        !canCreateEncounterFromSchedule(defaults)
      ) {
        return null;
      }

      const encounter = await createEncounterWithCareTeam(
        getScheduleEncounterRequest({
          patientId: appointment.patient.id,
          facilityId,
          appointmentId: appointment.id,
          defaults,
          status: EncounterStatus.IN_PROGRESS,
        }),
        defaults.care_team,
      );
      toast.success(t("encounter_created"));
      queryClient.invalidateQueries({
        queryKey: ["encounters", appointment.patient.id],
      });
      // The encounter exists either way; a failed status change only warns.
      await mutate(scheduleApi.appointments.update, {
        pathParams: { facilityId, id: appointment.id },
      })({
        status: AppointmentStatus.IN_CONSULTATION,
        note: appointment.note,
      }).catch(handleHttpError);
      queryClient.invalidateQueries({
        queryKey: ["appointment", appointment.id],
      });
      return {
        patientId: appointment.patient.id,
        encounterId: encounter.id,
        questionnaireId: defaults.questionnaire_id,
      };
    },
    onSuccess: (encounter, token) => {
      if (!encounter) {
        openTokenPage(token);
        return;
      }
      const { questionnaireId, ...params } = encounter;
      // As with "Start consultation", a new encounter opens the schedule's form.
      if (questionnaireId) {
        navigate({
          to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/questionnaire/$questionnaireId",
          params: { facilityId, ...params, questionnaireId },
        });
        return;
      }
      navigate({
        to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab",
        params: { facilityId, ...params, tab: "updates" },
      });
    },
    // The token page fetches on its own and shows what it can.
    onError: (_, token) => openTokenPage(token),
    onSettled: () => {
      openingRef.current = false;
    },
  });

  const openTokenEncounter = (token: TokenRef) => {
    if (openingRef.current) return;
    openingRef.current = true;
    openEncounter(token);
  };

  return { openTokenEncounter, isPending };
}
