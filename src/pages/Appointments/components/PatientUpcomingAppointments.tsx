import { useQuery } from "@tanstack/react-query";
import { compareAsc, format } from "date-fns";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

import { ScheduleResourceIcon } from "@/components/Schedule/ScheduleResourceIcon";

import {
  Appointment,
  APPOINTMENT_STATUS_COLORS,
  formatScheduleResourceName,
  UpcomingAppointmentStatuses,
} from "@/types/scheduling/schedule";
import scheduleApi from "@/types/scheduling/scheduleApi";
import query from "@/Utils/request/query";
import { dateQueryString } from "@/Utils/utils";

interface PatientUpcomingAppointmentsProps {
  patientId: string;
  facilityId: string;
  /** An appointment to leave out of the list, such as the one being rescheduled. */
  excludeAppointmentId?: string;
}

export function PatientUpcomingAppointments({
  patientId,
  facilityId,
  excludeAppointmentId,
}: PatientUpcomingAppointmentsProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const today = dateQueryString(new Date());

  const { data, isLoading, isError } = useQuery({
    // `excludeAppointmentId` is applied below, not in the request, so the
    // appointments of one patient share this cache entry.
    queryKey: ["patient-upcoming-appointments", patientId, facilityId, today],
    // The API lists the latest appointment first, so fetch every page to have
    // the nearest ones. The sheet shows the error itself, so skip the toast.
    queryFn: query.paginated(scheduleApi.appointments.getAppointments, {
      pathParams: { patientId },
      queryParams: {
        facility: facilityId,
        date_after: today,
        status: UpcomingAppointmentStatuses.join(","),
      },
      silent: true,
    }),
  });

  // Show the nearest appointment first.
  const appointments = (data?.results ?? [])
    .filter((appointment) => appointment.id !== excludeAppointmentId)
    .sort((a, b) =>
      compareAsc(a.token_slot.start_datetime, b.token_slot.start_datetime),
    );

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h3 id={headingId} className="text-base font-semibold text-gray-950">
        {t("upcoming_appointments")}
      </h3>
      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : isError ? (
        <p className="text-sm text-gray-500">
          {t("could_not_load_upcoming_appointments")}
        </p>
      ) : appointments.length === 0 ? (
        <p className="text-sm text-gray-500">
          {t("no_other_upcoming_appointments")}
        </p>
      ) : (
        <ul className="space-y-2">
          {appointments.map((appointment) => (
            <UpcomingAppointmentItem
              key={appointment.id}
              appointment={appointment}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function UpcomingAppointmentItem({
  appointment,
}: {
  appointment: Appointment;
}) {
  const { t } = useTranslation();
  const { start_datetime, end_datetime, availability } = appointment.token_slot;

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-sm font-medium text-gray-950">
          {format(start_datetime, "EEE, dd MMM yyyy")}
          {", "}
          {format(start_datetime, "hh:mm a")} -{" "}
          {format(end_datetime, "hh:mm a")}
        </span>
        <div className="flex min-w-0 items-center gap-2 text-sm text-gray-600">
          {/* For a location or a service, the icon has its own padded tile. */}
          <span className="flex shrink-0">
            <ScheduleResourceIcon resource={appointment} className="size-4" />
          </span>
          <span className="truncate">
            {formatScheduleResourceName(appointment)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{availability.name}</span>
        </div>
      </div>
      <Badge
        variant={APPOINTMENT_STATUS_COLORS[appointment.status]}
        className="self-start sm:self-center"
      >
        {t(appointment.status)}
      </Badge>
    </li>
  );
}
