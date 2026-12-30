import { useTranslation } from "react-i18next";

import { formatDateTime } from "@/Utils/utils";

import { Badge } from "@/components/ui/badge";
import { Markdown } from "@/components/ui/markdown";

import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import { ObservationStatus } from "@/types/emr/observation/observation";

import { PatientReportResults } from "./PatientReportResults";
import { RecordFallback, RecordPage } from "./RecordPage";
import { reportCategory, reportTitle } from "./reportDisplay";
import {
  usePatientReport,
  useRecordsListOnPatientSwitch,
} from "./usePatientRecords";

export default function PatientReportDetail({
  reportId,
}: {
  reportId: string;
}) {
  const { t } = useTranslation();
  useRecordsListOnPatientSwitch();
  const {
    data: report,
    isLoading,
    error,
    refetch,
  } = usePatientReport(reportId);

  if (!report) {
    return (
      <RecordPage title={t("diagnostic_report")}>
        <RecordFallback isLoading={isLoading} error={error} onRetry={refetch} />
      </RecordPage>
    );
  }

  const observations = report.observations.filter(
    (observation) => observation.status !== ObservationStatus.ENTERED_IN_ERROR,
  );

  const { title, fullTitle } = reportTitle(report, t);

  return (
    <RecordPage
      header={
        <div className="space-y-1">
          <h1
            className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xl font-bold tracking-tight md:text-3xl"
            title={fullTitle}
          >
            {title}
            {report.status === DiagnosticReportStatus.modified && (
              <Badge variant="orange">{t("updated")}</Badge>
            )}
          </h1>
          <p className="text-sm text-muted-foreground">
            {[
              reportCategory(report, t),
              formatDateTime(report.created_date, "dd MMM yyyy, h:mm aaa"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      }
    >
      {observations.length > 0 && (
        <PatientReportResults observations={observations} reportTitle={title} />
      )}

      {report.conclusion && (
        <section className="space-y-1 rounded-xl border bg-card p-4 shadow-xs">
          <h2 className="text-sm font-semibold text-muted-foreground">
            {t("note")}
          </h2>
          <Markdown
            richText
            content={report.conclusion}
            className="prose-sm wrap-anywhere [&>:first-child]:mt-0 [&>:last-child]:mb-0"
          />
        </section>
      )}
    </RecordPage>
  );
}
