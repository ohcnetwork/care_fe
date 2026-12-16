import { useIsMutating } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
import { ReportConclusion } from "@/components/Common/ReportConclusion";
import { Button } from "@/components/ui/button";
import { DiagnosticReportResultsTable } from "@/pages/Facility/services/diagnosticReports/components/DiagnosticReportResultsTable";
import type { DiagnosticReportRead } from "@/types/emr/diagnosticReport/diagnosticReport";
import { ObservationStatus } from "@/types/emr/observation/observation";
import { useConclusionDraft } from "./ReportConclusionDrafts";

export function ReportDraftConflict({
  report,
}: {
  report: DiagnosticReportRead;
}) {
  const { t } = useTranslation();
  const { draft, resultDraft, discard } = useConclusionDraft(
    report.id,
    "results",
  );
  const [confirm, setConfirm] = useState(false);
  const saving = useIsMutating({ mutationKey: ["report-save", report.id] }) > 0;
  const conflict =
    (draft && draft.base !== report.modified_date) ||
    (resultDraft?.observations && resultDraft.base !== report.modified_date);
  if (!conflict) return null;
  const results = (report.observations ?? []).filter(
    (obs) => obs.status !== ObservationStatus.ENTERED_IN_ERROR,
  );
  return (
    <div className="space-y-2 rounded-md border border-warning-300 bg-warning-50 p-3 text-sm">
      <p role="alert">{t("report_draft_conflict")}</p>
      <details>
        <summary className="cursor-pointer font-medium">
          {t("report_draft_view_latest")}
        </summary>
        {results.length > 0 && (
          <DiagnosticReportResultsTable observations={results} />
        )}
        {report.conclusion && (
          <ReportConclusion reportId={report.id} content={report.conclusion} />
        )}
        {!results.length && !report.conclusion && (
          <p>{t("report_draft_saved_empty")}</p>
        )}
      </details>
      <Button
        variant="outline"
        size="sm"
        type="button"
        disabled={saving}
        onClick={() => setConfirm(true)}
      >
        {t("report_draft_use_saved")}
      </Button>
      <ConfirmActionDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("report_draft_use_saved")}
        description={t("report_draft_discard_warning")}
        confirmText={t("discard_changes")}
        disabled={saving}
        onConfirm={() => {
          setConfirm(false);
          discard();
        }}
      />
    </div>
  );
}
