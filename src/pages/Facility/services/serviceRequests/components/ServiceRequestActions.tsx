import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { navigate } from "@/lib/router/navigate";
import {
  EDITABLE_SERVICE_REQUEST_STATUSES,
  ServiceRequestReadSpec,
  Status,
} from "@/types/emr/serviceRequest/serviceRequest";
import serviceRequestApi from "@/types/emr/serviceRequest/serviceRequestApi";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import mutate from "@/Utils/request/mutate";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban, CircleAlert, CircleCheck, MoreVertical } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ServiceRequestCompleteDialog } from "./ServiceRequestCompleteDialog";

interface ServiceRequestActionsProps {
  request: ServiceRequestReadSpec;
  facilityId: string;
  serviceRequestId: string;
  hasFinalizedReport: boolean;
  pendingReports: number;
}

export function ServiceRequestActions({
  request,
  facilityId,
  serviceRequestId,
  hasFinalizedReport,
  pendingReports,
}: ServiceRequestActionsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [isCompleteDialogOpen, setIsCompleteDialogOpen] = useState(false);
  const canComplete = EDITABLE_SERVICE_REQUEST_STATUSES.includes(
    request.status,
  );
  const {
    mutate: cancelServiceRequest,
    isPending: isCancellingServiceRequest,
  } = useMutation({
    mutationFn: mutate(serviceRequestApi.cancelServiceRequest, {
      pathParams: { facilityId, serviceRequestId },
    }),
    onSuccess: () => {
      toast.success(t("service_request_cancelled"));
      queryClient.invalidateQueries({
        queryKey: ["serviceRequest", facilityId, serviceRequestId],
      });
      // Cancelling also aborts the request's charge items
      queryClient.invalidateQueries({
        queryKey: ["chargeItems", facilityId, serviceRequestId],
      });
    },
  });

  // The backend rejects a cancel on completed, revoked or entered-in-error requests
  const canCancel = ![
    Status.completed,
    Status.revoked,
    Status.entered_in_error,
  ].includes(request.status);

  if (!hasFinalizedReport && !canCancel) {
    return null;
  }

  return (
    // Placed on the header's grid: on phones the report button takes its own row
    <div className="contents">
      {hasFinalizedReport && (
        <Button
          variant="primary"
          className="col-span-2 row-start-2 w-full sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:w-auto"
          onClick={() =>
            navigate({
              to: "/facility/$facilityId/patient/$patientId/service_request/$serviceRequestId/diagnostic_reports/print",
              params: {
                facilityId,
                patientId: request.encounter.patient.id,
                serviceRequestId,
              },
            })
          }
        >
          {t("view_full_report")}
          <ShortcutBadge actionId="view-report" />
        </Button>
      )}
      {canCancel && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="col-start-2 row-start-1 text-soft-foreground sm:col-start-3"
              aria-label={t("more_actions")}
              disabled={isCancellingServiceRequest}
            >
              <MoreVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canComplete && (
              <DropdownMenuItem onSelect={() => setIsCompleteDialogOpen(true)}>
                <CircleCheck className="size-4" />
                {t("mark_as_completed")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() =>
                cancelServiceRequest({ status: Status.entered_in_error })
              }
            >
              <CircleAlert className="size-4" />
              {t("mark_as_entered_in_error")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => cancelServiceRequest({ status: Status.revoked })}
            >
              <Ban className="size-4" />
              {t("mark_as_revoked")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {canComplete && (
        <ServiceRequestCompleteDialog
          request={request}
          facilityId={facilityId}
          serviceRequestId={serviceRequestId}
          pendingReports={pendingReports}
          open={isCompleteDialogOpen}
          onOpenChange={setIsCompleteDialogOpen}
        />
      )}
    </div>
  );
}
