import { createFileRoute } from "@tanstack/react-router";

import { patientRecordsSearch } from "@/lib/router/search/patient";
import PatientRecords from "@/pages/Patient/records";

export const Route = createFileRoute("/_patient/patient/records/")({
  validateSearch: patientRecordsSearch,
  component: PatientRecords,
});
