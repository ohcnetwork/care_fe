import { createFileRoute } from "@tanstack/react-router";

import PatientVisits from "@/pages/Patient/visits";

export const Route = createFileRoute("/_patient/patient/visits")({
  component: PatientVisits,
});
