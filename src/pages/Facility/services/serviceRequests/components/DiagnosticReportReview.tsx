import { FileCheck } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";

import { type SavedReportSignal } from "@/pages/Facility/services/serviceRequests/components/DiagnosticReportForm";
import { DiagnosticReportHeader } from "@/pages/Facility/services/serviceRequests/components/DiagnosticReportHeader";
import { DiagnosticReportReviewContent } from "@/pages/Facility/services/serviceRequests/components/DiagnosticReportReviewContent";
import {
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import { ObservationDefinitionRead } from "@/types/emr/observationDefinition/observationDefinition";

import { TableSkeleton } from "@/components/Common/SkeletonLoading";
import { useDiagnosticReportReview } from "./useDiagnosticReportReview";

interface DiagnosticReportReviewProps {
  facilityId: string;
  patientId: string;
  diagnosticReports: DiagnosticReportRead[];
  observationDefinitions: ObservationDefinitionRead[];
  serviceRequestId: string;
  disableEdit: boolean;
  expandedReport: SavedReportSignal | null;
}

export function DiagnosticReportReview({
  diagnosticReports,
  ...props
}: DiagnosticReportReviewProps) {
  const { t } = useTranslation();
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-white shadow-xs">
      <h5 className="px-4 py-3 font-semibold text-foreground sm:px-5">
        {diagnosticReports.some(
          (report) => report.status !== DiagnosticReportStatus.final,
        )
          ? t("review_test_results")
          : t("diagnostic_report", { count: diagnosticReports.length })}
      </h5>
      <div className="divide-y divide-soft-border border-t border-border">
        {diagnosticReports.map((report) => (
          <DiagnosticReportReviewItem
            key={report.id}
            report={report}
            {...props}
          />
        ))}
      </div>
    </section>
  );
}

interface DiagnosticReportReviewItemProps extends Omit<
  DiagnosticReportReviewProps,
  "diagnosticReports"
> {
  report: DiagnosticReportRead;
}

function DiagnosticReportReviewItem({
  report,
  facilityId,
  patientId,
  serviceRequestId,
  disableEdit,
  observationDefinitions,
  expandedReport,
}: DiagnosticReportReviewItemProps) {
  const { t } = useTranslation();
  const [isExpanded, setIsExpanded] = useState(false);
  const [lastExpandedReport, setLastExpandedReport] =
    useState<SavedReportSignal | null>(null);

  if (expandedReport !== lastExpandedReport) {
    setLastExpandedReport(expandedReport);
    if (expandedReport?.id === report.id) {
      setIsExpanded(true);
    }
  }

  const {
    fullReport,
    isLoadingReport,
    isReportError,
    refetchReport,
    files,
    isUpdatingReport,
    conclusion,
    onConclusionChange,
    observations,
    canApprove,
    unsavedResults,
    missingImages,
    retryFiles,
    onApprove,
  } = useDiagnosticReportReview({
    report,
    facilityId,
    patientId,
    serviceRequestId,
    disableEdit,
    isExpanded,
  });
  const currentReport = fullReport ?? report;

  return (
    <div className={cn(isExpanded && "bg-muted")}>
      <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
        <DiagnosticReportHeader
          report={currentReport}
          title={
            currentReport.code?.display ?? currentReport.service_request?.title
          }
          updatedBy={currentReport.updated_by}
          icon={FileCheck}
          isExpanded={isExpanded}
          patientId={patientId}
          hasObservationHistory={
            observationDefinitions.length > 0 ||
            !!currentReport.observations?.length
          }
        />
        <CollapsibleContent>
          <div className="px-4 sm:px-5">
            {isLoadingReport ? (
              <TableSkeleton count={4} />
            ) : isReportError || !fullReport ? (
              <div className="space-y-2 p-4" role="alert">
                <p>{t("something_went_wrong")}</p>
                <Button variant="outline" onClick={() => refetchReport()}>
                  {t("try_again")}
                </Button>
              </div>
            ) : (
              <DiagnosticReportReviewContent
                report={fullReport}
                observations={observations}
                files={files}
                facilityId={facilityId}
                patientId={patientId}
                conclusion={conclusion}
                onConclusionChange={onConclusionChange}
                disableEdit={disableEdit || isUpdatingReport}
                canApprove={canApprove}
                unsavedResults={unsavedResults}
                missingImages={missingImages}
                retryFiles={retryFiles}
                onApprove={onApprove}
              />
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
