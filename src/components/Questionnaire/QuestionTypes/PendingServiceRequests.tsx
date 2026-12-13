import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  ChevronDown,
  CircleAlert,
  ClipboardList,
  MoreVertical,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EyebrowTitle, Muted } from "@/components/ui/typography";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";

import mutate from "@/Utils/request/mutate";
import { formatDateTime, formatName, relativeTime } from "@/Utils/utils";
import { ENCOUNTER_CLASS_ICONS } from "@/types/emr/encounter/encounter";
import {
  Priority,
  SERVICE_REQUEST_PRIORITY_COLORS,
  ServiceRequestReadSpec,
  Status,
} from "@/types/emr/serviceRequest/serviceRequest";
import serviceRequestApi from "@/types/emr/serviceRequest/serviceRequestApi";

type CancelStatus = Status.revoked | Status.entered_in_error;

interface CancelTarget {
  serviceRequest: ServiceRequestReadSpec;
  status: CancelStatus;
}

interface PendingServiceRequestsProps {
  facilityId: string;
  serviceRequests: ServiceRequestReadSpec[];
  currentEncounterId: string;
  disabled?: boolean;
}

export function PendingServiceRequests({
  facilityId,
  serviceRequests,
  currentEncounterId,
  disabled,
}: PendingServiceRequestsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<CancelTarget | null>(null);

  const {
    mutate: cancelServiceRequest,
    isPending: isCancelling,
    variables: cancelling,
  } = useMutation({
    mutationFn: ({ serviceRequest, status }: CancelTarget) =>
      mutate(serviceRequestApi.cancelServiceRequest, {
        pathParams: { facilityId, serviceRequestId: serviceRequest.id },
      })({ status }),
    onSuccess: (_, { serviceRequest }) => {
      toast.success(t("service_request_cancelled"));
      queryClient.invalidateQueries({
        queryKey: ["serviceRequests", facilityId],
      });
      queryClient.invalidateQueries({
        queryKey: ["serviceRequest", facilityId, serviceRequest.id],
      });
      // Cancelling also aborts the request's charge items
      queryClient.invalidateQueries({
        queryKey: ["chargeItems", facilityId, serviceRequest.id],
      });
    },
  });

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
            const ClassIcon = encounter
              ? ENCOUNTER_CLASS_ICONS[encounter.encounter_class]
              : null;
            const encounterStart =
              encounter?.period.start ?? encounter?.created_date;
            return (
              <li
                key={serviceRequest.id}
                className="flex items-center gap-1 py-2 pr-1 pl-3"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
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
                      {ClassIcon && (
                        <ClassIcon
                          className="size-3 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      {encounterStart && (
                        <time dateTime={encounterStart}>
                          {formatDateTime(encounterStart, "DD MMM YYYY")}
                        </time>
                      )}
                      <span
                        aria-hidden="true"
                        className="text-disabled-foreground"
                      >
                        ·
                      </span>
                      <span>
                        {encounter
                          ? t(`encounter_class__${encounter.encounter_class}`)
                          : t("service_request_no_encounter")}
                      </span>
                      {encounter?.id === currentEncounterId && (
                        <Badge
                          variant="primary"
                          size="xs"
                          className="rounded-sm"
                        >
                          {t("current_encounter")}
                        </Badge>
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    {serviceRequest.priority !== Priority.routine && (
                      <Badge
                        variant={
                          SERVICE_REQUEST_PRIORITY_COLORS[
                            serviceRequest.priority
                          ]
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
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0 text-soft-foreground"
                      aria-label={t("order_actions_for", {
                        title: serviceRequest.title,
                      })}
                      disabled={
                        disabled ||
                        (isCancelling &&
                          cancelling?.serviceRequest.id === serviceRequest.id)
                      }
                    >
                      <MoreVertical />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() =>
                        setCancelTarget({
                          serviceRequest,
                          status: Status.entered_in_error,
                        })
                      }
                    >
                      <CircleAlert className="size-4" />
                      {t("mark_as_entered_in_error")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() =>
                        setCancelTarget({
                          serviceRequest,
                          status: Status.revoked,
                        })
                      }
                    >
                      <Ban className="size-4" />
                      {t("cancel_order")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      </CollapsibleContent>
      <ConfirmActionDialog
        open={!!cancelTarget}
        onOpenChange={(isOpen) => !isOpen && setCancelTarget(null)}
        title={t(
          cancelTarget?.status === Status.entered_in_error
            ? "mark_as_entered_in_error_confirm_title"
            : "cancel_order_confirm_title",
        )}
        description={t(
          cancelTarget?.status === Status.entered_in_error
            ? "cancel_order_entered_in_error_description"
            : "cancel_order_revoked_description",
          { title: cancelTarget?.serviceRequest.title },
        )}
        cancelText={t("go_back")}
        confirmText={
          cancelTarget?.status === Status.entered_in_error
            ? t("mark_as_entered_in_error")
            : t("cancel_order")
        }
        variant="destructive"
        disabled={disabled}
        onConfirm={() => {
          if (cancelTarget && !disabled) cancelServiceRequest(cancelTarget);
          setCancelTarget(null);
        }}
      />
    </Collapsible>
  );
}
