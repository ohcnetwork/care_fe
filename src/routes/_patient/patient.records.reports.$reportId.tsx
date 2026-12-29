import { createFileRoute, useParams } from "@tanstack/react-router";

import PatientReportDetail from "@/pages/Patient/records/PatientReportDetail";

export const Route = createFileRoute(
  "/_patient/patient/records/reports/$reportId",
)({
  component: RouteComponent,
});

function RouteComponent() {
  const { reportId } = useParams({
    from: "/_patient/patient/records/reports/$reportId",
  });
  return <PatientReportDetail reportId={reportId} />;
}
