import { getServiceRequestPatient } from "@/types/emr/serviceRequest/context";
import { format } from "date-fns";
import {
  CalendarClock,
  Hospital,
  Info,
  StickyNote,
  UserPen,
  UserRound,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";

import { ChargeItemsSection } from "@/components/Billing/ChargeItems/ChargeItemsSection";

import { ChargeItemServiceResource } from "@/types/billing/chargeItem/chargeItem";
import { ActivityDefinitionReadSpec } from "@/types/emr/activityDefinition/activityDefinition";
import {
  SERVICE_REQUEST_PRIORITY_COLORS,
  SERVICE_REQUEST_STATUS_COLORS,
  ServiceRequestReadSpec,
} from "@/types/emr/serviceRequest/serviceRequest";
import { formatName } from "@/Utils/utils";

import { ServiceRequestActions } from "./ServiceRequestActions";
import { RequestIdInfo, ServiceRequestDetails } from "./ServiceRequestDetails";

interface ServiceRequestHeaderProps {
  request: ServiceRequestReadSpec;
  activityDefinition: ActivityDefinitionReadSpec;
  facilityId: string;
  serviceRequestId: string;
  hasFinalizedReport: boolean;
  pendingReports: number;
  locationId?: string;
  disableEdit: boolean;
}

export function ServiceRequestHeader({
  request,
  activityDefinition,
  facilityId,
  serviceRequestId,
  hasFinalizedReport,
  pendingReports,
  locationId,
  disableEdit,
}: ServiceRequestHeaderProps) {
  const { t } = useTranslation();
  const titleId = `service-request-title-${request.id}`;
  const requestedOn =
    request.created_date && format(request.created_date, "MMM d, yyyy, h:mm a");

  return (
    <section
      aria-labelledby={titleId}
      className="relative space-y-4 rounded-lg border border-border bg-white p-4 shadow-xs sm:p-5"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="min-w-0 space-y-1">
          {activityDefinition.healthcare_service && (
            <p className="flex items-center gap-1.5 text-sm text-soft-foreground">
              <Hospital aria-hidden="true" className="size-4 shrink-0" />
              <span className="sr-only">{t("healthcare_service")}:</span>
              <span className="min-w-0 wrap-break-word">
                {activityDefinition.healthcare_service.name}
              </span>
            </p>
          )}
          <div className="relative flex flex-wrap items-center gap-2">
            <span
              aria-hidden="true"
              className="absolute top-0 -left-4 h-8 w-1.5 rounded-r-sm bg-primary-500 sm:-left-5"
            />
            <h2
              id={titleId}
              className="mr-1 text-2xl leading-tight text-foreground wrap-break-word"
            >
              {activityDefinition.title}
            </h2>
            {request.do_not_perform && (
              <Badge variant="destructive">{t("do not perform")}</Badge>
            )}
            <Badge variant={SERVICE_REQUEST_PRIORITY_COLORS[request.priority]}>
              {t(request.priority)}
            </Badge>
            <Badge variant={SERVICE_REQUEST_STATUS_COLORS[request.status]}>
              {t(request.status)}
            </Badge>
            <Badge variant="outline">{t(request.intent)}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-soft-foreground">
            {requestedOn && (
              <span
                className="inline-flex items-center gap-1.5"
                title={t("requested_on")}
              >
                <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
                <span className="sr-only">{t("requested_on")}:</span>
                {requestedOn}
              </span>
            )}
            {request.requester && (
              <span className="inline-flex items-center gap-1.5">
                <UserRound aria-hidden="true" className="size-4 shrink-0" />
                {t("requested by")}
                <span className="font-medium text-foreground">
                  {formatName(request.requester)}
                </span>
              </span>
            )}
            {/* Shown only when someone else entered the request */}
            {request.created_by &&
              request.created_by.id !== request.requester?.id && (
                <span className="inline-flex items-center gap-1.5">
                  <UserPen aria-hidden="true" className="size-4 shrink-0" />
                  {t("created by")}
                  <span className="font-medium text-foreground">
                    {formatName(request.created_by)}
                  </span>
                </span>
              )}
            <RequestIdInfo requestId={request.id} />
          </div>
        </div>
        <ServiceRequestActions
          request={request}
          facilityId={facilityId}
          serviceRequestId={serviceRequestId}
          hasFinalizedReport={hasFinalizedReport}
          pendingReports={pendingReports}
        />
      </div>

      <ServiceRequestDetails request={request} facilityId={facilityId} />

      {(request.patient_instruction || request.note) && (
        <div className="space-y-1.5 rounded-lg border border-border bg-soft-background px-3.5 py-2.5 text-sm text-foreground">
          {request.patient_instruction && (
            <p className="flex items-start gap-2.5">
              <Info
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-soft-foreground"
              />
              <span className="min-w-0 whitespace-pre-wrap wrap-break-word">
                <span className="font-semibold">
                  {t("patient_instruction")}:
                </span>{" "}
                {request.patient_instruction}
              </span>
            </p>
          )}
          {request.note && (
            <p className="flex items-start gap-2.5">
              <StickyNote
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-soft-foreground"
              />
              <span className="min-w-0 whitespace-pre-wrap wrap-break-word">
                <span className="font-semibold">{t("note")}:</span>{" "}
                {request.note}
              </span>
            </p>
          )}
        </div>
      )}

      {/* Billing stays in the header so its actions show on load at any width */}
      <div className="border-t border-border pt-4 empty:hidden">
        <ChargeItemsSection
          facilityId={facilityId}
          resourceId={request.id}
          encounterId={request.encounter?.id}
          serviceResourceType={ChargeItemServiceResource.service_request}
          sourceUrl={`/facility/${facilityId}${locationId ? `/locations/${locationId}` : ""}/service_requests/${request.id}`}
          patientId={getServiceRequestPatient(request)?.id}
          viewOnly={disableEdit}
          compact
        />
      </div>
    </section>
  );
}
