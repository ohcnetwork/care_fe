import { useQueries } from "@tanstack/react-query";

import PrintLoading from "@/CAREUI/misc/PrintLoading";
import "@/lib/pdfWorker";
import { DiagnosticReportPrintPreview } from "@/pages/Facility/services/diagnosticReports/DiagnosticReportPrintPreview";
import { DiagnosticReportRead } from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import fileApi from "@/types/files/fileApi";
import query from "@/Utils/request/query";
import { useTranslation } from "react-i18next";

export default function DiagnosticReportPrint({
  patientId,
  diagnosticReportIds,
  embedded = false,
}: {
  patientId: string;
  diagnosticReportIds: string[];
  embedded?: boolean;
}) {
  const { t } = useTranslation();

  const { diagnosticReports, isLoadingReports, isReportsError } = useQueries({
    queries: diagnosticReportIds.map((diagnosticReportId) => ({
      queryKey: ["diagnosticReport", diagnosticReportId],
      queryFn: query(diagnosticReportApi.retrieveDiagnosticReport, {
        pathParams: {
          patient_external_id: patientId,
          external_id: diagnosticReportId,
        },
      }),
    })),
    combine: (results) => ({
      diagnosticReports: results
        .map((result) => result.data)
        .filter((data): data is DiagnosticReportRead => !!data),
      isLoadingReports: results.some(
        (result) => result.isPending || result.isFetching,
      ),
      isReportsError: results.some((result) => result.isError),
    }),
  });

  const { allFiles, isLoadingFiles, isFilesError } = useQueries({
    queries: diagnosticReports.map((report) => ({
      queryKey: ["files", "diagnostic_report", report.id, "print"],
      queryFn: query.paginated(fileApi.list, {
        queryParams: {
          file_type: "diagnostic_report",
          associating_id: report.id,
          limit: 100,
        },
      }),
    })),
    combine: (results) => ({
      allFiles: diagnosticReports.flatMap((report, index) =>
        (results[index]?.data?.results ?? []).map((file) => ({
          reportId: report.id,
          file,
        })),
      ),
      isLoadingFiles: results.some(
        (result) => result.isPending || result.isFetching,
      ),
      isFilesError: results.some((result) => result.isError),
    }),
  });

  if (isLoadingReports) {
    return <PrintLoading />;
  }

  if (isReportsError || isFilesError) {
    return <div role="alert">{t("diagnostic_report_print_load_error")}</div>;
  }

  if (!diagnosticReports.length) {
    return <span>{t("diagnostic_report_not_found")}</span>;
  }

  return (
    <DiagnosticReportPrintPreview
      embedded={embedded}
      diagnosticReports={diagnosticReports}
      allFiles={allFiles}
      isLoading={isLoadingFiles}
    />
  );
}
