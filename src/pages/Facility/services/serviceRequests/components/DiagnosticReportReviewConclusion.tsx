import { useTranslation } from "react-i18next";

import { ReportConclusion } from "@/components/Common/ReportConclusion";
import { RichTextEditor } from "@/components/Common/RichTextEditor";

import {
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import { FileReadMinimal } from "@/types/files/file";

interface DiagnosticReportReviewConclusionProps {
  report: DiagnosticReportRead;
  files: FileReadMinimal[];
  conclusion: string;
  onConclusionChange: (conclusion: string) => void;
  disableEdit: boolean;
  unsavedResults: boolean;
}

/** The editable conclusion, or the conclusion as it reads once approved. */
export function DiagnosticReportReviewConclusion({
  report,
  files,
  conclusion,
  onConclusionChange,
  disableEdit,
  unsavedResults,
}: DiagnosticReportReviewConclusionProps) {
  const { t } = useTranslation();
  const isFinal = report.status === DiagnosticReportStatus.final;
  if (isFinal && !conclusion) return null;
  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-background px-3 py-2.5">
      <h6 className="text-sm font-medium text-foreground">{t("conclusion")}</h6>
      {isFinal || unsavedResults ? (
        <ReportConclusion
          reportId={report.id}
          content={conclusion}
          className="prose-sm wrap-anywhere [&>:first-child]:mt-0 [&>:last-child]:mb-0"
        />
      ) : (
        <RichTextEditor
          label={t("conclusion")}
          placeholder={t("enter_conclusion_of_diagnostic_report")}
          reportImages={{ reportId: report.id, files }}
          value={conclusion}
          onChange={onConclusionChange}
          disabled={disableEdit}
        />
      )}
    </div>
  );
}
