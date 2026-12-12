import { createFileRoute } from "@tanstack/react-router";

import PatientPortalProfile from "@/pages/Patient/profile";

export const Route = createFileRoute("/_patient/patient/profile/")({
  component: PatientPortalProfile,
});
