import { useIsMutating } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
import { ReportConclusion } from "@/components/Common/ReportConclusion";
import {
  DiagnosticReportStatus,
  type DiagnosticReportRead,
} from "@/types/emr/diagnosticReport/diagnosticReport";

import { useConclusionDraft } from "./ReportConclusionDrafts";

interface ReportDraftConflictProps {
  report: DiagnosticReportRead;
}

/** Shown when the saved report moved on under an unsaved draft. */
export function ReportDraftConflict({ report }: ReportDraftConflictProps) {
  const { t } = useTranslation();
  const { draft, hasConflict, discard } = useConclusionDraft(
    report.id,
    "results",
  );
  const [confirm, setConfirm] = useState(false);
  const saving = useIsMutating({ mutationKey: ["report-save", report.id] }) > 0;
  if (!hasConflict(report.modified_date)) return null;
  return (
    <>
      <Alert variant="warning">
        <TriangleAlert />
        <AlertTitle>{t("report_draft_conflict")}</AlertTitle>
        {report.status === DiagnosticReportStatus.final && draft?.text && (
          <AlertDescription>
            <strong>{t("report_panel_unsaved_changes")}</strong>
            <ReportConclusion reportId={report.id} content={draft.text} />
          </AlertDescription>
        )}
        <AlertAction>
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={saving}
            onClick={() => setConfirm(true)}
          >
            {t("report_draft_use_saved")}
          </Button>
        </AlertAction>
      </Alert>
      <ConfirmActionDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("report_draft_use_saved")}
        description={t("report_draft_discard_warning")}
        confirmText={t("discard_changes")}
        variant="destructive"
        disabled={saving}
        onConfirm={discard}
      />
    </>
  );
}
