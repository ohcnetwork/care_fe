import { createFileRoute, useParams } from "@tanstack/react-router";

import PatientAppointment from "@/pages/Patient/appointment";

export const Route = createFileRoute("/_patient/patient/visits/$appointmentId")(
  {
    component: RouteComponent,
  },
);

function RouteComponent() {
  const { appointmentId } = useParams({
    from: "/_patient/patient/visits/$appointmentId",
  });
  return <PatientAppointment appointmentId={appointmentId} />;
}
