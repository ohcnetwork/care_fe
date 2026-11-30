import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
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
  const today = dateQueryString(new Date());

  const { data, isLoading } = useQuery({
    queryKey: ["patient-upcoming-appointments", patientId, facilityId, today],
    queryFn: query.paginated(scheduleApi.appointments.getAppointments, {
      pathParams: { patientId },
      queryParams: {
        facility: facilityId,
        date_after: today,
        status: UpcomingAppointmentStatuses.join(","),
      },
    }),
  });

  // In the order the API returns them: the latest appointment first.
  const appointments = (data?.results ?? []).filter(
    (appointment) => appointment.id !== excludeAppointmentId,
  );

  return (
    <div data-slot="upcoming-appointments" className="space-y-2">
      <h5 className="font-semibold text-gray-900">
        {t("upcoming_appointments")}
      </h5>
      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : appointments.length === 0 ? (
        <p role="status" className="text-sm text-gray-500">
          {t("no_other_upcoming_appointments")}
        </p>
      ) : (
        appointments.map((appointment) => (
          <UpcomingAppointmentRow
            key={appointment.id}
            appointment={appointment}
          />
        ))
      )}
    </div>
  );
}

function UpcomingAppointmentRow({ appointment }: { appointment: Appointment }) {
  const { t } = useTranslation();
  const { start_datetime, end_datetime, availability } = appointment.token_slot;

  return (
    <Card className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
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
    </Card>
  );
}
