import { createFileRoute } from "@tanstack/react-router";

import PublicPatientRegistration from "@/pages/PublicAppointments/PatientRegistration";

export const Route = createFileRoute("/_patient/patient/profile/add")({
  component: () => <PublicPatientRegistration />,
});
