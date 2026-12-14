import { createFileRoute } from "@tanstack/react-router";

import { patientVisitsSearch } from "@/lib/router/search/patient";
import PatientVisits from "@/pages/Patient/visits";

export const Route = createFileRoute("/_patient/patient/visits/")({
  validateSearch: patientVisitsSearch,
  component: PatientVisits,
});
