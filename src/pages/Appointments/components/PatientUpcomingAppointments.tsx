import { format } from "date-fns";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import { ScheduleResourceIcon } from "@/components/Schedule/ScheduleResourceIcon";
import { useInfiniteList } from "@/hooks/useInfiniteList";

import {
  Appointment,
  APPOINTMENT_STATUS_COLORS,
  formatScheduleResourceName,
  UpcomingAppointmentStatuses,
} from "@/types/scheduling/schedule";
import scheduleApi from "@/types/scheduling/scheduleApi";
import query from "@/Utils/request/query";
import { dateQueryString } from "@/Utils/utils";

const PAGE_SIZE = 5;

interface PatientUpcomingAppointmentsProps {
  patientId: string;
  facilityId: string;
}

export function PatientUpcomingAppointments({
  patientId,
  facilityId,
}: PatientUpcomingAppointmentsProps) {
  const { t } = useTranslation();
  const today = dateQueryString(new Date());

  // The next page loads from the "Load more" button, not on scroll, so the
  // list's `ref` stays unattached.
  const {
    data,
    isLoading,
    isError,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteList({
    queryKey: ["patient-upcoming-appointments", patientId, facilityId, today],
    ...query.infinite(scheduleApi.appointments.getAppointments, {
      pathParams: { patientId },
      queryParams: {
        facility: facilityId,
        date_after: today,
        status: UpcomingAppointmentStatuses.join(","),
      },
      pageSize: PAGE_SIZE,
    }),
  });

  // In the order the API returns them: the latest appointment first.
  const appointments = data?.results ?? [];

  return (
    <div data-slot="upcoming-appointments" className="space-y-2">
      <h5 className="font-semibold text-gray-900">
        {t("upcoming_appointments")}
      </h5>
      {/* On a failed load the global handler reports the error, so show no empty message. */}
      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : appointments.length > 0 ? (
        <>
          {appointments.map((appointment) => (
            <UpcomingAppointmentRow
              key={appointment.id}
              appointment={appointment}
            />
          ))}
          {hasNextPage && (
            <Button
              type="button"
              variant="ghost"
              className="font-semibold underline justify-start"
              disabled={isFetchingNextPage}
              onClick={() => void fetchNextPage()}
            >
              {isFetchingNextPage ? t("loading") : t("load_more")}
            </Button>
          )}
        </>
      ) : isError ? null : (
        <p role="status" className="text-sm text-gray-500">
          {t("no_upcoming_appointments")}
        </p>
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
          {/* Keeps a short resource name whole next to a long session name. */}
          <span className="max-w-[50%] shrink-0 truncate">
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
