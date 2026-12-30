import careConfig from "@careConfig";
import { createFileRoute } from "@tanstack/react-router";

import { patientOrPublic, redirectKeepingQuery } from "@/lib/router/auth";
import { facilitiesPageSearch } from "@/lib/router/search/facility";
import { FacilitiesPage } from "@/pages/Facility/FacilitiesPage";

export const Route = createFileRoute("/facilities")({
  beforeLoad: (options) => {
    if (careConfig.disablePatientLogin) {
      throw redirectKeepingQuery("/login", options.location);
    }
    return patientOrPublic(options);
  },
  validateSearch: facilitiesPageSearch,
  component: FacilitiesPage,
});
