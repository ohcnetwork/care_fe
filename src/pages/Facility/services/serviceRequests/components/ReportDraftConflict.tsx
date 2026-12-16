import { useIsMutating } from "@tanstack/react-query";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
import { ReportConclusion } from "@/components/Common/ReportConclusion";
import { DiagnosticReportResultsTable } from "@/pages/Facility/services/diagnosticReports/components/DiagnosticReportResultsTable";

import type { DiagnosticReportRead } from "@/types/emr/diagnosticReport/diagnosticReport";
import { ObservationStatus } from "@/types/emr/observation/observation";

import { useConclusionDraft } from "./ReportConclusionDrafts";

interface ReportDraftConflictProps {
  report: DiagnosticReportRead;
}

/** Shown when the saved report moved on under an unsaved draft. */
export function ReportDraftConflict({ report }: ReportDraftConflictProps) {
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
    <>
      <Alert variant="warning">
        <TriangleAlert />
        <AlertTitle>{t("report_draft_conflict")}</AlertTitle>
        <AlertDescription>
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="group">
                <ChevronRight
                  data-icon="inline-start"
                  className="transition-transform group-data-panel-open:rotate-90"
                />
                {t("report_draft_view_latest")}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-2 rounded-md border border-border bg-background p-3 text-foreground">
              {results.length > 0 && (
                <DiagnosticReportResultsTable observations={results} />
              )}
              {report.conclusion && (
                <ReportConclusion
                  reportId={report.id}
                  content={report.conclusion}
                />
              )}
              {!results.length && !report.conclusion && (
                <p>{t("report_draft_saved_empty")}</p>
              )}
            </CollapsibleContent>
          </Collapsible>
        </AlertDescription>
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
        disabled={saving}
        onConfirm={() => {
          setConfirm(false);
          discard();
        }}
      />
    </>
  );
}
