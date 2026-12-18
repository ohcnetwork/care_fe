import { useQuery } from "@tanstack/react-query";
import { areIntervalsOverlapping } from "date-fns";
import { CircleAlert } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import { DenseTitle, Muted } from "@/components/ui/typography";

import { ScheduleResourceIcon } from "@/components/Schedule/ScheduleResourceIcon";

import {
  formatSchedulingTimeRange,
  getAppointmentsSchedulingTimeZone,
  getClinicTodayYmd,
} from "@/pages/Appointments/schedulingTimeZone";
import {
  Appointment,
  APPOINTMENT_STATUS_COLORS,
  formatScheduleResourceName,
  TokenSlot,
  UpcomingAppointmentStatuses,
} from "@/types/scheduling/schedule";
import scheduleApi from "@/types/scheduling/scheduleApi";
import query from "@/Utils/request/query";
import { formatDateTimeInZone } from "@/Utils/utils";

const PAGE_SIZE = 5;

type SlotTimes = Pick<TokenSlot, "start_datetime" | "end_datetime">;

interface PatientUpcomingAppointmentsProps {
  patientId: string;
  facilityId: string;
  /** The slot being picked. Appointments that overlap it are flagged. */
  selectedSlot?: SlotTimes;
}

export function PatientUpcomingAppointments({
  patientId,
  facilityId,
  selectedSlot,
}: PatientUpcomingAppointmentsProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const today = getClinicTodayYmd();
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Fetches every upcoming appointment (the backend caps a patient at
  // MAX_APPOINTMENTS_PER_PATIENT, 10 by default), so an appointment that
  // overlaps the selected slot is found even when it is not on the first page.
  const { data, isLoading, isError, refetch } = useQuery({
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
  const appointments = data?.results ?? [];
  const overlaps = (appointment: Appointment) =>
    !!selectedSlot && slotsOverlap(appointment.token_slot, selectedSlot);
  // A clash with the selected slot is shown even beyond the visible page.
  const shown = appointments.filter(
    (appointment, index) => index < visibleCount || overlaps(appointment),
  );

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <DenseTitle id={headingId}>{t("upcoming_appointments")}</DenseTitle>
      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : isError ? (
        // Staff read this list to avoid a clash, so a failed load must not
        // read as "no upcoming appointments".
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>
            {t("failed_to_load_upcoming_appointments")}
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              {t("retry")}
            </Button>
          </AlertAction>
        </Alert>
      ) : appointments.length === 0 ? (
        <Muted role="status">{t("no_upcoming_appointments")}</Muted>
      ) : (
        <>
          <ItemGroup className="gap-2">
            {shown.map((appointment) => (
              <UpcomingAppointmentItem
                key={appointment.id}
                appointment={appointment}
                overlapsSelectedSlot={overlaps(appointment)}
              />
            ))}
          </ItemGroup>
          {shown.length < appointments.length && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
            >
              {t("load_more")}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

function slotsOverlap(a: SlotTimes, b: SlotTimes) {
  return areIntervalsOverlapping(
    { start: new Date(a.start_datetime), end: new Date(a.end_datetime) },
    { start: new Date(b.start_datetime), end: new Date(b.end_datetime) },
  );
}

function UpcomingAppointmentItem({
  appointment,
  overlapsSelectedSlot,
}: {
  appointment: Appointment;
  overlapsSelectedSlot: boolean;
}) {
  const { t } = useTranslation();
  const { start_datetime, end_datetime, availability } = appointment.token_slot;

  return (
    <Item role="listitem" variant="outline" size="sm">
      <ItemMedia>
        <ScheduleResourceIcon resource={appointment} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        {/* Inline text, so a narrow row wraps before the time range, not in it. */}
        <ItemTitle className="line-clamp-none block">
          {formatDateTimeInZone(
            start_datetime,
            getAppointmentsSchedulingTimeZone(),
            "EEE, dd MMM yyyy",
          )}
          {" · "}
          <span className="whitespace-nowrap">
            {formatSchedulingTimeRange(start_datetime, end_datetime, "hh:mm a")}
          </span>
        </ItemTitle>
        <ItemDescription className="break-words">
          {formatScheduleResourceName(appointment)} · {availability.name}
        </ItemDescription>
      </ItemContent>
      {/* On a phone the badges get their own line, so the date isn't squeezed. */}
      <ItemActions className="basis-full flex-wrap sm:basis-auto">
        {overlapsSelectedSlot && (
          <Badge variant="warning" size="sm">
            {t("overlaps_selected_slot")}
          </Badge>
        )}
        <Badge
          variant={APPOINTMENT_STATUS_COLORS[appointment.status]}
          size="sm"
        >
          {t(appointment.status)}
        </Badge>
      </ItemActions>
    </Item>
  );
}
