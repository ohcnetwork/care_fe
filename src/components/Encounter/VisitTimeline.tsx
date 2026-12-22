import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

import encounterApi from "@/types/emr/encounter/encounterApi";
import scheduleApis from "@/types/scheduling/scheduleApi";
import {
  VisitTimelineEvent,
  VisitTimelineEventType,
} from "@/types/visitTimeline/visitTimeline";
import query from "@/Utils/request/query";
import { formatDateTime, formatMinutes, formatName } from "@/Utils/utils";
import { HistoryIcon } from "lucide-react";

const EVENT_COLORS: Record<VisitTimelineEventType, string> = {
  appointment: "bg-blue-500",
  token: "bg-yellow-500",
  encounter: "bg-green-600",
  location: "bg-purple-500",
  service_request: "bg-orange-500",
  specimen: "bg-pink-500",
  diagnostic_report: "bg-indigo-500",
};

type Props =
  { encounterId: string } | { appointmentId: string; facilityId: string };

/**
 * The steps of a visit with their times, and the waiting and turnaround times.
 */
export function VisitTimeline(props: Props) {
  const { t } = useTranslation();
  const { data, isLoading, isError } = useQuery({
    queryKey:
      "encounterId" in props
        ? ["encounter", props.encounterId, "timeline"]
        : ["appointment", props.appointmentId, "timeline"],
    queryFn:
      "encounterId" in props
        ? query(encounterApi.timeline, {
            pathParams: { id: props.encounterId },
            silent: true,
          })
        : query(scheduleApis.appointments.timeline, {
            pathParams: {
              facilityId: props.facilityId,
              id: props.appointmentId,
            },
            silent: true,
          }),
  });

  if (isLoading) {
    return <Skeleton className="h-40 w-full" />;
  }

  if (isError || !data?.events.length) {
    return (
      <EmptyState
        icon={<HistoryIcon className="size-5 text-primary" />}
        title={t(isError ? "visit_timeline_error" : "no_visit_timeline")}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {data.durations.length > 0 && (
        <dl className="grid grid-cols-2 gap-2">
          {data.durations.map((duration, index) => (
            <div
              key={index}
              className="rounded-md border border-gray-200 bg-gray-50 p-2"
            >
              <dt className="text-xs text-gray-600">
                {t(`visit_duration__${duration.type}`)}
                {duration.detail && ` · ${duration.detail}`}
              </dt>
              <dd className="font-semibold text-gray-950">
                {formatMinutes(duration.minutes)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <ol className="ml-1.5 border-l border-gray-200">
        {data.events.map((event, index) => (
          <li key={index} className="relative pb-4 pl-4 last:pb-0">
            <span
              aria-hidden="true"
              className={cn(
                "absolute -left-1.5 top-1.5 size-3 rounded-full ring-2 ring-white",
                EVENT_COLORS[event.type],
              )}
            />
            <EventDetails event={event} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function EventDetails({ event }: { event: VisitTimelineEvent }) {
  const { t } = useTranslation();
  const statusLabels: Record<VisitTimelineEventType, string> = {
    appointment: t(event.status),
    token: t(`visit_event__token_${event.status}`),
    encounter: t(`encounter_status__${event.status}`),
    location: t(`visit_event__location_${event.status}`),
    service_request: t("ordered"),
    specimen: t(event.status),
    diagnostic_report: t(event.status),
  };

  return (
    <>
      <p className="text-sm">
        <span className="text-gray-600">{t(event.type)}: </span>
        <span className="font-medium text-gray-950">
          {statusLabels[event.type]}
        </span>
      </p>
      {event.detail && (
        <p className="text-sm wrap-anywhere text-gray-700">{event.detail}</p>
      )}
      <p className="text-xs text-gray-600">
        <time dateTime={event.at}>{formatDateTime(event.at)}</time>
        {event.user && ` · ${formatName(event.user)}`}
      </p>
    </>
  );
}
