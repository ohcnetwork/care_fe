import { createFileRoute } from "@tanstack/react-router";

import { patientAdmissionPageSearch } from "@/lib/router/search/patient";
import PatientAdmission from "@/pages/Patient/PatientAdmission";

export const Route = createFileRoute(
  "/_app/facility/$facilityId/patients/admission",
)({ validateSearch: patientAdmissionPageSearch, component: PatientAdmission });
