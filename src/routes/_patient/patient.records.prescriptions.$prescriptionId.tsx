import { createFileRoute, useParams } from "@tanstack/react-router";

import PatientPrescriptionDetail from "@/pages/Patient/records/PatientPrescriptionDetail";

export const Route = createFileRoute(
  "/_patient/patient/records/prescriptions/$prescriptionId",
)({
  component: RouteComponent,
});

function RouteComponent() {
  const { prescriptionId } = useParams({
    from: "/_patient/patient/records/prescriptions/$prescriptionId",
  });
  return <PatientPrescriptionDetail prescriptionId={prescriptionId} />;
}
