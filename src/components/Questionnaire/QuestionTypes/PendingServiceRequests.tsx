import { ChevronDown, ClipboardList } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { EyebrowTitle, Muted } from "@/components/ui/typography";

import { formatDateTime, formatName, relativeTime } from "@/Utils/utils";
import { ENCOUNTER_CLASS_ICONS } from "@/types/emr/encounter/encounter";
import {
  Priority,
  SERVICE_REQUEST_PRIORITY_COLORS,
  ServiceRequestReadSpec,
} from "@/types/emr/serviceRequest/serviceRequest";

interface PendingServiceRequestsProps {
  serviceRequests: ServiceRequestReadSpec[];
  currentEncounterId: string;
}

export function PendingServiceRequests({
  serviceRequests,
  currentEncounterId,
}: PendingServiceRequestsProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  if (!serviceRequests.length) return null;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-lg border border-border bg-card shadow-xs"
      data-cy="pending-service-requests"
    >
      <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-muted">
        <div className="flex items-center gap-2">
          <ClipboardList className="size-4 text-muted-foreground" />
          <EyebrowTitle>{t("pending_service_requests")}</EyebrowTitle>
          <Badge variant="secondary" size="sm" counter>
            {serviceRequests.length}
          </Badge>
        </div>
        <ChevronDown
          className={cn(
            "size-4 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="max-h-64 divide-y divide-soft-border overflow-y-auto border-t border-soft-border">
          {serviceRequests.map((serviceRequest) => {
            const { encounter } = serviceRequest;
            const ClassIcon = ENCOUNTER_CLASS_ICONS[encounter.encounter_class];
            const encounterStart =
              encounter.period.start ?? encounter.created_date;
            return (
              <li
                key={serviceRequest.id}
                className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                <div className="min-w-0">
                  <p
                    className="truncate text-sm font-medium text-foreground"
                    title={serviceRequest.title}
                  >
                    {serviceRequest.title}
                  </p>
                  <Muted className="text-xs leading-4">
                    {[
                      t("ordered_time_ago", {
                        time: relativeTime(serviceRequest.created_date),
                      }),
                      serviceRequest.requester &&
                        formatName(serviceRequest.requester),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Muted>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs leading-4 text-soft-foreground">
                    <ClassIcon className="size-3 shrink-0" aria-hidden="true" />
                    <time dateTime={encounterStart}>
                      {formatDateTime(encounterStart, "dd MMM yyyy")}
                    </time>
                    <span
                      aria-hidden="true"
                      className="text-disabled-foreground"
                    >
                      ·
                    </span>
                    <span>
                      {t(`encounter_class__${encounter.encounter_class}`)}
                    </span>
                    {encounter.id === currentEncounterId && (
                      <Badge variant="primary" size="xs" className="rounded-sm">
                        {t("current_encounter")}
                      </Badge>
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1">
                  {serviceRequest.priority !== Priority.routine && (
                    <Badge
                      variant={
                        SERVICE_REQUEST_PRIORITY_COLORS[serviceRequest.priority]
                      }
                      size="sm"
                    >
                      {t(serviceRequest.priority)}
                    </Badge>
                  )}
                  <Badge variant="secondary" size="sm">
                    {t(serviceRequest.category)}
                  </Badge>
                </div>
              </li>
            );
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
