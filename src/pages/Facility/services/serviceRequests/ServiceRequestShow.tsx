import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { PLUGIN_Component } from "@/PluginEngine";
import query from "@/Utils/request/query";
import BackButton from "@/components/Common/BackButton";
import { PatientHeader } from "@/components/Patient/PatientHeader";
import { useNavigationBlocker } from "@/hooks/useNavigationBlocker";
import { cn } from "@/lib/utils";
import type { ReportPanelControls } from "@/pluginTypes";
import { Classification } from "@/types/emr/activityDefinition/activityDefinition";
import activityDefinitionApi from "@/types/emr/activityDefinition/activityDefinitionApi";
import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import { EDITABLE_SERVICE_REQUEST_STATUSES } from "@/types/emr/serviceRequest/serviceRequest";
import serviceRequestApi from "@/types/emr/serviceRequest/serviceRequestApi";
import {
  ReportConclusionDrafts,
  useHasPendingReportEdits,
} from "./components/ReportConclusionDrafts";
import { ReportWorkspace } from "./components/ReportWorkspace";
import { ReportWorkspaceSheet } from "./components/ReportWorkspaceSheet";
import { ServiceRequestCompletion } from "./components/ServiceRequestCompletion";
import { ServiceRequestEncounter } from "./components/ServiceRequestEncounter";
import { ServiceRequestHeader } from "./components/ServiceRequestHeader";
import {
  SECTION_HIGHLIGHT_CLASS,
  ServiceRequestReportWorkflow,
} from "./components/ServiceRequestReportWorkflow";
import { ServiceRequestSpecimenWorkflow } from "./components/ServiceRequestSpecimenWorkflow";
import { getDiagnosticReportCreationState } from "./components/diagnosticReportCreation";
import { matchRequirements } from "./components/specimenCollection";
import {
  REQUEST_SECTION_ID,
  SPECIMEN_SECTION_ID,
  useOrderSections,
} from "./useOrderSections";

interface ServiceRequestShowProps {
  facilityId: string;
  serviceRequestId: string;
  locationId?: string;
}

const CLASSIFICATIONS_CAN_BE_MARKED_AS_COMPLETE = [
  Classification.surgical_procedure,
  Classification.counselling,
]; // TODO: Procedure won’t be in this list, so remove this variable and directly check for the AD slug instead

export default function ServiceRequestShow(props: ServiceRequestShowProps) {
  return (
    <ReportConclusionDrafts key={props.serviceRequestId}>
      <OrderContent {...props} />
    </ReportConclusionDrafts>
  );
}

function OrderContent({
  facilityId,
  serviceRequestId,
  locationId,
}: ServiceRequestShowProps) {
  const { t } = useTranslation();
  const hasEdits = useHasPendingReportEdits();
  useNavigationBlocker(hasEdits, t("unsaved_changes_warning"));
  const { data: request, isLoading: isLoadingRequest } = useQuery({
    queryKey: ["serviceRequest", facilityId, serviceRequestId],
    queryFn: query(serviceRequestApi.retrieveServiceRequest, {
      pathParams: {
        facilityId: facilityId,
        serviceRequestId: serviceRequestId,
      },
    }),
  });

  const activityDefinitionSlug = request?.activity_definition?.slug;

  const { data: activityDefinition, isLoading: isLoadingActivityDefinition } =
    useQuery({
      queryKey: ["activityDefinition", activityDefinitionSlug],
      queryFn: query(activityDefinitionApi.retrieveActivityDefinition, {
        pathParams: {
          facilityId: facilityId,
          activityDefinitionSlug: activityDefinitionSlug || "",
        },
      }),
      enabled: !!activityDefinitionSlug,
    });

  const hasResultsSection =
    request && activityDefinition
      ? getDiagnosticReportCreationState({
          activityDefinition,
          specimens: request.specimens || [],
          diagnosticReports: request.diagnostic_reports || [],
          serviceRequestStatus: request.status,
        }).showResultsSection
      : false;
  const { mobileSections, focusedSectionId, activeSectionId, goToSection } =
    useOrderSections({
      hasResultsSection,
      hasSpecimens: !!activityDefinition?.specimen_requirements?.length,
      hasReview: !!request?.diagnostic_reports.length,
    });

  if (
    isLoadingRequest ||
    (!!activityDefinitionSlug && isLoadingActivityDefinition)
  ) {
    return (
      <div className="p-4 max-w-4xl mx-auto space-y-4">
        <Skeleton className="h-8 w-1/4 mb-4" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-60 w-full" />
      </div>
    );
  }

  if (!request || !activityDefinition) {
    return <div className="p-4">{t("error_loading_sq_or_ad")}</div>;
  }

  const disableEdit = !EDITABLE_SERVICE_REQUEST_STATUSES.includes(
    request.status,
  );

  const specimenRequirements = activityDefinition.specimen_requirements ?? [];
  const diagnosticReports = [...(request.diagnostic_reports || [])].sort(
    (first, second) =>
      new Date(first.created_date).getTime() -
        new Date(second.created_date).getTime() ||
      first.id.localeCompare(second.id),
  );

  const hasFinalizedReport = diagnosticReports.some(
    (report) => report.status === DiagnosticReportStatus.final,
  );

  const totalReports = diagnosticReports.length;
  const pendingReports = diagnosticReports.filter(
    (report) => report.status !== DiagnosticReportStatus.final,
  ).length;

  const canMarkAsComplete =
    hasFinalizedReport ||
    CLASSIFICATIONS_CAN_BE_MARKED_AS_COMPLETE.includes(request.category);
  const canShowMarkAsCompleteFootBar = canMarkAsComplete && !disableEdit;
  // Counted like the specimens card: each requirement needs its own tube.
  const collectedSpecimens = matchRequirements(request, specimenRequirements)
    .collected.length;

  const { patient } = request.encounter;
  const renderReport =
    hasResultsSection || diagnosticReports.length > 0
      ? (controls: ReportPanelControls) => (
          <ReportWorkspace
            controls={controls}
            patientId={patient.id}
            facilityId={facilityId}
            serviceRequestId={serviceRequestId}
            diagnosticReports={diagnosticReports}
            disableEdit={disableEdit}
            activityDefinition={activityDefinition}
            specimens={request.specimens ?? []}
            observationDefinitions={
              activityDefinition.observation_result_requirements ?? []
            }
            serviceRequestStatus={request.status}
            serviceRequestCategory={request.category}
            onReportSaved={() => {}}
          />
        )
      : undefined;

  return (
    <div className="@container relative min-h-screen bg-soft-background">
      <div
        className={cn(
          "mx-auto w-full max-w-4xl pt-4",
          canShowMarkAsCompleteFootBar ? "pb-28" : "pb-5",
        )}
      >
        <div className="space-y-6">
          <div className="space-y-3">
            {/* Phones give Back its own row so the patient details keep the width */}
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-4">
              <BackButton variant="outline">
                <ArrowLeft />
                {t("back")}
              </BackButton>
              <PatientHeader
                patient={patient}
                facilityId={facilityId}
                variant="encounter"
                className="w-full min-w-0 sm:w-auto sm:flex-1"
              />
            </div>
            <ServiceRequestEncounter
              encounter={request.encounter}
              facilityId={facilityId}
            />
          </div>

          {mobileSections.length > 1 && (
            <Tabs
              value={focusedSectionId ?? mobileSections[0].id}
              onValueChange={goToSection}
              className="sticky top-0 z-20 -mx-2 bg-soft-background/95 px-2 py-1 backdrop-blur sm:hidden"
            >
              <TabsList className="w-full">
                {mobileSections.map((section) => (
                  <TabsTrigger
                    key={section.id}
                    value={section.id}
                    className="flex-1 px-1"
                  >
                    {section.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}

          <div className="space-y-6">
            <div
              id={REQUEST_SECTION_ID}
              className={cn(
                "min-w-0 scroll-mt-20 transition-shadow duration-500",
                activeSectionId === REQUEST_SECTION_ID &&
                  SECTION_HIGHLIGHT_CLASS,
              )}
            >
              <ServiceRequestHeader
                request={request}
                activityDefinition={activityDefinition}
                facilityId={facilityId}
                serviceRequestId={serviceRequestId}
                hasFinalizedReport={hasFinalizedReport}
                pendingReports={pendingReports}
                locationId={locationId}
                disableEdit={disableEdit}
              />
              {renderReport && (
                <ReportWorkspaceSheet
                  patientName={patient.name}
                  title={request.title}
                  renderReport={renderReport}
                />
              )}
              <PLUGIN_Component
                __name="ServiceRequestActions"
                supportsReportAssistant={
                  !disableEdit &&
                  (!diagnosticReports.length ||
                    diagnosticReports.some(
                      (report) =>
                        report.status === DiagnosticReportStatus.preliminary,
                    ))
                }
                renderReport={renderReport}
                serviceRequestId={serviceRequestId}
                facilityId={facilityId}
                patientId={patient.id}
                readOnly={disableEdit}
              />
            </div>

            <div
              id={SPECIMEN_SECTION_ID}
              className={cn(
                "min-w-0 scroll-mt-20 transition-shadow duration-500",
                activeSectionId === SPECIMEN_SECTION_ID &&
                  SECTION_HIGHLIGHT_CLASS,
              )}
            >
              <ServiceRequestSpecimenWorkflow
                request={request}
                requirements={specimenRequirements}
                facilityId={facilityId}
                serviceRequestId={serviceRequestId}
                disableEdit={disableEdit}
              />
            </div>

            <div className="min-w-0 space-y-6">
              <ServiceRequestReportWorkflow
                request={request}
                activityDefinition={activityDefinition}
                diagnosticReports={diagnosticReports}
                activeSectionId={activeSectionId}
                facilityId={facilityId}
                serviceRequestId={serviceRequestId}
                disableEdit={disableEdit}
              />
            </div>
          </div>
        </div>
      </div>
      {canShowMarkAsCompleteFootBar && (
        <ServiceRequestCompletion
          request={request}
          facilityId={facilityId}
          serviceRequestId={serviceRequestId}
          pendingReports={pendingReports}
          totalReports={totalReports}
          collectedSpecimens={collectedSpecimens}
          totalSpecimens={specimenRequirements.length}
        />
      )}
    </div>
  );
}
