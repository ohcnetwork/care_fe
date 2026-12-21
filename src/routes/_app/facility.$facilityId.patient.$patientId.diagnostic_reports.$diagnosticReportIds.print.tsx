import { createFileRoute, useParams } from "@tanstack/react-router";

import DiagnosticReportPrint from "@/pages/Facility/services/diagnosticReports/DiagnosticReportPrint";

export const Route = createFileRoute(
  "/_app/facility/$facilityId/patient/$patientId/diagnostic_reports/$diagnosticReportIds/print",
)({
  component: RouteComponent,
});

function RouteComponent() {
  const { patientId, diagnosticReportIds } = useParams({
    from: "/_app/facility/$facilityId/patient/$patientId/diagnostic_reports/$diagnosticReportIds/print",
  });
  return (
    <DiagnosticReportPrint
      patientId={patientId}
      diagnosticReportIds={diagnosticReportIds.split(",")}
    />
  );
}
