import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";

import { usePatientContext } from "@/hooks/usePatientUser";

import query from "@/Utils/request/query";
import PublicAppointmentApi from "@/types/scheduling/PublicAppointmentApi";
import {
  AppointmentFinalStatuses,
  PublicAppointment,
} from "@/types/scheduling/schedule";

function isScheduled(appointment: PublicAppointment) {
  const start = dayjs(appointment.token_slot.start_datetime);
  if (dayjs().isBefore(start)) return true;
  return (
    !AppointmentFinalStatuses.includes(appointment.status) &&
    dayjs().isBefore(start.endOf("day"))
  );
}

export function usePatientAppointments() {
  const patient = usePatientContext();
  const selectedPatient = patient?.selectedPatient;
  const tokenData = patient?.tokenData;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["appointment", tokenData?.phoneNumber],
    queryFn: query(PublicAppointmentApi.getAppointments, {
      headers: {
        Authorization: `Bearer ${tokenData?.token}`,
      },
    }),
    enabled: !!tokenData?.token,
  });

  const appointments = data?.results
    .filter((appointment) => appointment?.patient.id == selectedPatient?.id)
    .sort(
      (a, b) =>
        new Date(a.token_slot.start_datetime).getTime() -
        new Date(b.token_slot.start_datetime).getTime(),
    );

  return {
    isLoading,
    isError: isError && !data,
    refetch,
    selectedPatient,
    tokenData,
    // Most recent first.
    past: appointments?.filter((item) => !isScheduled(item)).reverse(),
    // Soonest first.
    scheduled: appointments?.filter(isScheduled),
  };
}

export function groupAppointmentsByMonth(appointments: PublicAppointment[]) {
  const groups: { label: string; items: PublicAppointment[] }[] = [];
  for (const appointment of appointments) {
    const label = dayjs(appointment.token_slot.start_datetime).format(
      "MMMM YYYY",
    );
    const group = groups.at(-1);
    if (group?.label === label) {
      group.items.push(appointment);
    } else {
      groups.push({ label, items: [appointment] });
    }
  }
  return groups;
}
