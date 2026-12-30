import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { createElement } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import TagAssignmentSheet from "@/components/Tags/TagAssignmentSheet";
import { TagBadges } from "@/components/Tags/TagBadges";

import { LocationNode } from "@/components/Location/LocationTree";
import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";
import { type ServiceRequestSelection } from "@/pages/Facility/services/serviceRequests/components/useServiceRequestSelection";
import {
  ENCOUNTER_CLASS_ICONS,
  ENCOUNTER_CLASSES_COLORS,
} from "@/types/emr/encounter/encounter";
import {
  SERVICE_REQUEST_PRIORITY_COLORS,
  SERVICE_REQUEST_STATUS_COLORS,
  ServiceRequestReadSpec,
} from "@/types/emr/serviceRequest/serviceRequest";
import { getLocationPath } from "@/types/location/utils";
import { formatDateTime, formatName } from "@/Utils/utils";

interface ServiceRequestTableProps {
  requests: ServiceRequestReadSpec[];
  facilityId: string;
  locationId?: string;
  showPatientInfo?: boolean;
  readOnly?: boolean;
  onPatientClick?: (request: ServiceRequestReadSpec) => void;
  selection?: ServiceRequestSelection;
}

export default function ServiceRequestTable({
  requests,
  facilityId,
  locationId,
  showPatientInfo = true,
  readOnly = false,
  onPatientClick,
  selection,
}: ServiceRequestTableProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const showSelection = !readOnly && !!selection?.enabled;

  const handleViewDetails = (request: ServiceRequestReadSpec) => {
    if (locationId) {
      navigate({
        to: "/facility/$facilityId/locations/$locationId/service_requests/$serviceRequestId",
        params: { facilityId, locationId, serviceRequestId: request.id },
      });
    } else {
      navigate({
        to: "/facility/$facilityId/service_requests/$serviceRequestId",
        params: { facilityId, serviceRequestId: request.id },
      });
    }
  };

  return (
    <div className="min-w-0">
      <Table>
        <TableHeader className="bg-gray-100">
          <TableRow className="divide-gray-200">
            {showSelection && <TableHead className="w-10" />}
            {showPatientInfo && <TableHead>{t("patient_name")}</TableHead>}
            <TableHead>{t("service_type")}</TableHead>
            <TableHead>
              {showPatientInfo
                ? t("encounter_priority_location")
                : `${t("status")}/${t("priority")}`}
            </TableHead>
            <TableHead>{t("tags", { count: 2 })}</TableHead>
            {!showPatientInfo && <TableHead>{t("location")}</TableHead>}
            {!readOnly && (
              <TableHead className="w-px whitespace-nowrap">
                {t("actions")}
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody className="bg-white">
          {requests.map((request) => (
            <TableRow key={request.id} className="divide-x divide-gray-200">
              {showSelection && (
                <TableCell className="[&:has([role=checkbox])]:pr-2">
                  {selection.canSelect(request) && (
                    <div className="flex w-full items-center justify-center">
                      <Checkbox
                        checked={selection.isSelected(request)}
                        onCheckedChange={(checked) =>
                          selection.setSelected(request, checked)
                        }
                        aria-label={request.title}
                      />
                    </div>
                  )}
                </TableCell>
              )}
              {showPatientInfo && (
                <TableCell
                  className={cn(onPatientClick && "cursor-pointer")}
                  onClick={() => onPatientClick?.(request)}
                >
                  <span
                    className={cn(
                      "font-semibold",
                      onPatientClick &&
                        "underline decoration-1 underline-offset-2",
                    )}
                  >
                    {request.encounter.patient.name}
                  </span>
                  <div className="text-sm font-medium text-gray-700 whitespace-pre-wrap">
                    {[
                      request.requester && formatName(request.requester),
                      formatDateTime(request.created_date),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </TableCell>
              )}
              <TableCell>
                <div>
                  <div>{request.title || "-"}</div>
                  {request.code?.display && (
                    <div className="text-xs text-gray-500">
                      {request.code.display}
                    </div>
                  )}
                </div>
              </TableCell>
              <TableCell className="whitespace-normal">
                {showPatientInfo ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex gap-1">
                      <Badge
                        size="sm"
                        variant={
                          ENCOUNTER_CLASSES_COLORS[
                            request.encounter.encounter_class
                          ]
                        }
                      >
                        {createElement(
                          ENCOUNTER_CLASS_ICONS[
                            request.encounter.encounter_class
                          ],
                          { className: "size-3" },
                        )}
                        {t(
                          `encounter_class__${request.encounter.encounter_class}`,
                        )}
                      </Badge>
                      <Badge
                        size="sm"
                        variant={
                          SERVICE_REQUEST_PRIORITY_COLORS[request.priority]
                        }
                      >
                        {t(request.priority)}
                      </Badge>
                    </div>
                    {request.encounter.current_location && (
                      <div className="bg-gray-100 py-1 px-3 text-gray-800">
                        {getLocationPath(request.encounter.current_location)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex gap-1">
                    <Badge
                      variant={SERVICE_REQUEST_STATUS_COLORS[request.status]}
                    >
                      {t(request.status)}
                    </Badge>
                    <Badge
                      variant={
                        SERVICE_REQUEST_PRIORITY_COLORS[request.priority]
                      }
                    >
                      {t(request.priority)}
                    </Badge>
                  </div>
                )}
              </TableCell>
              <TableCell>
                {readOnly ? (
                  <TagBadges tags={request.tags ?? []} />
                ) : (
                  <TagAssignmentSheet
                    entityType="service_request"
                    entityId={request.id}
                    facilityId={facilityId}
                    currentTags={request.tags ?? []}
                    onUpdate={() => {
                      queryClient.invalidateQueries({
                        queryKey: ["serviceRequests", facilityId],
                      });
                    }}
                    patientId={request.encounter.patient.id}
                  />
                )}
              </TableCell>
              {!showPatientInfo && (
                <TableCell>
                  <div className="text-xs text-gray-500">
                    {request.encounter.current_location && (
                      <LocationNode
                        location={request.encounter.current_location}
                        isLast={true}
                      />
                    )}
                  </div>
                </TableCell>
              )}
              {!readOnly && (
                <TableCell className="w-px text-left whitespace-nowrap">
                  <Button
                    variant="tertiary"
                    size="sm"
                    onClick={() => handleViewDetails(request)}
                  >
                    {t("see_details")}
                    <ArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
