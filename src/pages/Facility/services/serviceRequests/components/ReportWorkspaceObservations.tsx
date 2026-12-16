import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import { DiagnosticReportResultsTable } from "@/pages/Facility/services/diagnosticReports/components/DiagnosticReportResultsTable";

import { DiagnosticReportObservations } from "./DiagnosticReportObservations";
import type { ReportWorkspaceProps } from "./diagnosticReportFormTypes";
import type { ReportWorkspaceForm } from "./useReportWorkspaceForm";

interface ReportWorkspaceObservationsProps extends Pick<
  ReportWorkspaceProps,
  "facilityId" | "observationDefinitions"
> {
  form: ReportWorkspaceForm;
  reportId: string;
}

export function ReportWorkspaceObservations({
  form,
  reportId,
  facilityId,
  observationDefinitions,
}: ReportWorkspaceObservationsProps) {
  const { t } = useTranslation();
  const { readOnly, resultsDirty, results, draft, resultSave, conflict } = form;
  if (readOnly) {
    return results.length ? (
      <DiagnosticReportResultsTable observations={results} />
    ) : null;
  }
  return (
    <div className="space-y-1.5">
      {draft.reportDefinitions.length > 0 && (
        <h3 className="text-sm font-semibold">{t("observations")}</h3>
      )}
      <DiagnosticReportObservations
        reportId={"workspace-" + reportId}
        facilityId={facilityId}
        observationDefinitions={observationDefinitions}
        draft={draft}
        isReadOnly={resultSave.isReadOnly || conflict}
      />
      {resultsDirty && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {t("report_panel_save_results_hint")}
          </p>
          <Button
            type="button"
            variant="tertiary"
            disabled={resultSave.isReadOnly}
            onClick={() => draft.resetObservations()}
          >
            {t("report_panel_reset_results")}
          </Button>
        </div>
      )}
    </div>
  );
}
