import { Check, CircleAlert, FileText, Printer } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
import { FileListTable } from "@/components/Files/FileListTable";
import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { DiagnosticReportResultsTable } from "@/pages/Facility/services/diagnosticReports/components/DiagnosticReportResultsTable";
import { DiagnosticReportReviewConclusion } from "@/pages/Facility/services/serviceRequests/components/DiagnosticReportReviewConclusion";
import { DiagnosticReportTimestamps } from "@/pages/Facility/services/serviceRequests/components/DiagnosticReportTimestamps";
import {
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import { ObservationRead } from "@/types/emr/observation/observation";
import { FileReadMinimal } from "@/types/files/file";

import { referencedReportImages } from "@/Utils/reportImage";

interface DiagnosticReportReviewContentProps {
  report: DiagnosticReportRead;
  observations: ObservationRead[];
  files: FileReadMinimal[];
  facilityId: string;
  patientId: string;
  conclusion: string;
  onConclusionChange: (conclusion: string) => void;
  disableEdit: boolean;
  canApprove: boolean;
  unsavedResults: boolean;
  missingImages: boolean;
  retryFiles?: () => void;
  onApprove: () => void;
}

export function DiagnosticReportReviewContent({
  report,
  observations,
  files,
  facilityId,
  patientId,
  conclusion,
  onConclusionChange,
  disableEdit,
  canApprove,
  unsavedResults,
  missingImages,
  retryFiles,
  onApprove,
}: DiagnosticReportReviewContentProps) {
  const { t } = useTranslation();
  // A refresh that replaces the displayed report closes its confirmation.
  const [reportToApprove, setReportToApprove] =
    useState<DiagnosticReportRead | null>(null);
  const isFinal = report.status === DiagnosticReportStatus.final;
  const displayedConclusion = isFinal ? report.conclusion || "" : conclusion;

  return (
    <div className="space-y-3">
      {observations.length === 0 && (
        <EmptyState
          title={t("no_observations_entered")}
          className="rounded-md shadow-none"
        />
      )}
      <DiagnosticReportResultsTable observations={observations} />

      <DiagnosticReportReviewConclusion
        report={report}
        files={files}
        conclusion={displayedConclusion}
        onConclusionChange={onConclusionChange}
        disableEdit={disableEdit}
        unsavedResults={unsavedResults}
      />

      {files.length > 0 && (
        <div className="space-y-2 rounded-lg border border-border bg-background px-3 py-2.5">
          <div className="flex items-center gap-2">
            <h5 className="text-sm font-medium text-foreground">
              {t("uploaded_files")}
            </h5>
            <Badge variant="secondary">{files.length}</Badge>
          </div>
          <FileListTable
            files={files}
            type="diagnostic_report"
            associatingId={report.id}
            canEdit={!disableEdit && !isFinal}
            protectedFileIds={referencedReportImages(
              displayedConclusion,
              report.conclusion,
            )}
          />
        </div>
      )}

      {missingImages && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>{t("report_attachments_unverified")}</AlertTitle>
          {retryFiles && (
            <AlertAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => retryFiles()}
              >
                {t("try_again")}
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}
      {!isFinal && unsavedResults && (
        <p role="status" className="text-sm text-soft-foreground">
          {t("report_save_results_first")}
        </p>
      )}
      <div className="-mx-4 flex flex-col-reverse justify-between gap-3 border-t border-border bg-background/50 px-4 py-2 sm:-mx-5 sm:flex-row sm:items-center sm:px-5">
        <div className="flex justify-start">
          <DiagnosticReportTimestamps report={report} />
        </div>

        {report.status === DiagnosticReportStatus.preliminary && (
          <div className="flex flex-wrap justify-end items-center gap-2">
            <ButtonLink
              variant="outline"
              disabled={
                missingImages || conclusion !== (report.conclusion ?? "")
              }
              target="_blank"
              rel="noopener noreferrer"
              to="/facility/$facilityId/patient/$patientId/diagnostic_reports/$diagnosticReportIds/print"
              params={{
                facilityId,
                patientId,
                diagnosticReportIds: report.id,
              }}
            >
              <FileText className="size-4" />
              {t("report_preview_saved")}
            </ButtonLink>
            <Button
              variant="primary"
              disabled={!canApprove}
              className="gap-2"
              onClick={() => setReportToApprove(report)}
            >
              <Check className="size-4" />
              {t("approve_results")}
            </Button>
            <ConfirmActionDialog
              open={reportToApprove === report}
              onOpenChange={(open) => setReportToApprove(open ? report : null)}
              title={t("confirm")}
              description={t("are_you_sure_want_to_approve_diagnostic_report")}
              confirmText={t("approve")}
              onConfirm={onApprove}
              disabled={!canApprove}
            />
          </div>
        )}

        {isFinal && (
          <div className="flex flex-col sm:flex-row gap-2 justify-end">
            <ButtonLink
              variant="outline"
              className="flex items-center gap-2"
              to="/facility/$facilityId/patient/$patientId/diagnostic_reports/$diagnosticReportIds/print"
              params={{
                facilityId,
                patientId,
                diagnosticReportIds: report.id,
              }}
            >
              <Printer className="size-4" />
              {t("print_report")}
            </ButtonLink>
            <ButtonLink
              variant="outline"
              to="/facility/$facilityId/patient/$patientId/diagnostic_reports/$diagnosticReportId"
              params={{
                facilityId,
                patientId,
                diagnosticReportId: report.id,
              }}
              className="flex items-center gap-2"
            >
              <FileText className="size-4" />
              {t("view_report")}
            </ButtonLink>
          </div>
        )}
      </div>
    </div>
  );
}
