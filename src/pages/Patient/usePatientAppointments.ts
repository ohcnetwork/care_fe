import { useQuery } from "@tanstack/react-query";
import { isFuture } from "date-fns";

import { usePatientContext } from "@/hooks/usePatientUser";

import { silentUnlessSignedOut } from "@/Utils/patientToken";
import query from "@/Utils/request/query";
import {
  clinicCalendarYmd,
  getClinicTodayYmd,
} from "@/pages/Appointments/schedulingTimeZone";
import { formatClinicDateTime } from "@/pages/Patient/appointmentUtils";
import PublicAppointmentApi from "@/types/scheduling/PublicAppointmentApi";
import {
  AppointmentFinalStatuses,
  AppointmentStatus,
  PublicAppointment,
} from "@/types/scheduling/schedule";

/** Upcoming until the end of its clinic day: clinics run late. */
function isScheduled(appointment: PublicAppointment) {
  if (AppointmentFinalStatuses.includes(appointment.status)) return false;
  return (
    getClinicTodayYmd() <=
    clinicCalendarYmd(appointment.token_slot.start_datetime)
  );
}

const CALLED_OFF_STATUSES: AppointmentStatus[] = [
  AppointmentStatus.CANCELLED,
  AppointmentStatus.RESCHEDULED,
  AppointmentStatus.ENTERED_IN_ERROR,
];

/** Called off before its day. A visit seen early stays a past visit. */
function isCancelledAhead(appointment: PublicAppointment) {
  return (
    CALLED_OFF_STATUSES.includes(appointment.status) &&
    isFuture(appointment.token_slot.start_datetime)
  );
}

export function useAllPatientAppointments() {
  const tokenData = usePatientContext()?.tokenData;
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["appointment", tokenData?.phoneNumber],
    queryFn: query(PublicAppointmentApi.getAppointments, {
      headers: {
        Authorization: `Bearer ${tokenData?.token}`,
      },
      silent: silentUnlessSignedOut,
    }),
    enabled: !!tokenData?.token,
  });
  return {
    data,
    appointments: data?.results,
    isLoading,
    isError,
    error,
    refetch,
  };
}

export function usePatientAppointments() {
  const patient = usePatientContext();
  const selectedPatient = patient?.selectedPatient;
  const tokenData = patient?.tokenData;

  const { data, isLoading, isError, refetch } = useAllPatientAppointments();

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
    past: appointments
      ?.filter((item) => !isScheduled(item) && !isCancelledAhead(item))
      .reverse(),
    cancelled: appointments?.filter(isCancelledAhead),
    // Soonest first.
    scheduled: appointments?.filter(isScheduled),
  };
}

export function groupAppointmentsByMonth(appointments: PublicAppointment[]) {
  const groups: { label: string; items: PublicAppointment[] }[] = [];
  for (const appointment of appointments) {
    const label = formatClinicDateTime(
      appointment.token_slot.start_datetime,
      "MMMM yyyy",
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
