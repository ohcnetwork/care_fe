import { Check, FileText, Printer } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ReportDraftConflict } from "./ReportDraftConflict";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
import { RichTextEditor } from "@/components/Common/RichTextEditor";
import { FileListTable } from "@/components/Files/FileListTable";
import { Button } from "@/components/ui/button";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { ReportConclusion } from "@/components/Common/ReportImageFigure";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { DiagnosticReportResultsTable } from "@/pages/Facility/services/diagnosticReports/components/DiagnosticReportResultsTable";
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
  const [showApproveDialog, setShowApproveDialog] = useState(false);
  const isFinal = report.status === DiagnosticReportStatus.final;
  const displayedConclusion = isFinal ? report.conclusion || "" : conclusion;

  return (
    <div className="space-y-3">
      <ReportDraftConflict report={report} />
      {observations.length === 0 && (
        <EmptyState
          title={t("no_observations_entered")}
          className="rounded-md shadow-none"
        />
      )}
      <DiagnosticReportResultsTable observations={observations} />

      <ReviewConclusion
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
              displayedConclusion + "\n\n" + (report.conclusion ?? ""),
            )}
          />
        </div>
      )}

      {missingImages && (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{t("report_image.check_files")}</p>
          {retryFiles && (
            <Button
              type="button"
              variant="outline"
              onClick={() => retryFiles()}
            >
              {t("try_again")}
            </Button>
          )}
        </div>
      )}
      {!isFinal && unsavedResults && (
        <p role="status" className="text-sm text-soft-foreground">
          {t("report_image.save_first")}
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
              {t("report_image.preview")}
            </ButtonLink>
            <Button
              variant="primary"
              disabled={!canApprove}
              className="gap-2"
              onClick={() => setShowApproveDialog(true)}
            >
              <Check className="size-4" />
              {t("approve_results")}
            </Button>
            <ConfirmActionDialog
              open={showApproveDialog}
              onOpenChange={setShowApproveDialog}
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

function ReviewConclusion({
  report,
  files,
  conclusion: displayedConclusion,
  onConclusionChange,
  disableEdit,
  unsavedResults,
}: Pick<
  DiagnosticReportReviewContentProps,
  | "report"
  | "files"
  | "conclusion"
  | "onConclusionChange"
  | "disableEdit"
  | "unsavedResults"
>) {
  const { t } = useTranslation();
  const isFinal = report.status === DiagnosticReportStatus.final;
  if (isFinal && !displayedConclusion) return null;
  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-background px-3 py-2.5">
      <h6 className="text-sm font-medium text-foreground">{t("conclusion")}</h6>
      {isFinal || unsavedResults ? (
        <ReportConclusion
          reportId={report.id}
          content={displayedConclusion}
          className="prose-sm wrap-anywhere [&>:first-child]:mt-0 [&>:last-child]:mb-0"
        />
      ) : (
        <RichTextEditor
          label={t("conclusion")}
          placeholder={t("enter_conclusion_of_diagnostic_report")}
          reportImages={{ reportId: report.id, files }}
          value={displayedConclusion}
          onChange={onConclusionChange}
          disabled={disableEdit}
        />
      )}
    </div>
  );
}
