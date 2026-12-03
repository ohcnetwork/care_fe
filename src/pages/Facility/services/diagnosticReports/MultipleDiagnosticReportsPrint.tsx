import PrintLoading from "@/CAREUI/misc/PrintLoading";
import DiagnosticReportPrint from "@/pages/Facility/services/diagnosticReports/DiagnosticReportPrint";
import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import query from "@/Utils/request/query";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

export const MultipleDiagnosticReportsPrint = ({
  serviceRequestId,
  patientId,
}: {
  serviceRequestId: string;
  patientId: string;
}) => {
  const { t } = useTranslation();
  const { data, isPending, isFetching, isError } = useQuery({
    queryKey: ["diagnosticReports", patientId, serviceRequestId, "print"],
    queryFn: query.paginated(diagnosticReportApi.listDiagnosticReports, {
      pathParams: { patient_external_id: patientId },
      queryParams: {
        service_request: serviceRequestId,
        status: DiagnosticReportStatus.final,
      },
    }),
  });

  // The backend may ignore the service_request filter; verify ownership before printing.
  const diagnosticReportIds = data?.results
    .filter(
      (report) =>
        report.service_request?.id === serviceRequestId &&
        report.status === DiagnosticReportStatus.final,
    )
    .map((report) => report.id);

  if (isPending || isFetching) {
    return <PrintLoading />;
  }

  if (isError) {
    return <div role="alert">{t("diagnostic_report_print_load_error")}</div>;
  }

  if (!diagnosticReportIds?.length) {
    return <div>{t("no_diagnostic_reports_found")}</div>;
  }

  return (
    <DiagnosticReportPrint
      patientId={patientId}
      diagnosticReportIds={diagnosticReportIds}
    />
  );
};
