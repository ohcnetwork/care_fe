import { createFileRoute, useParams, useSearch } from "@tanstack/react-router";
import { useCallback } from "react";

import { navigate } from "@/lib/router/navigate";
import {
  PublicBookingSearch,
  publicBookingSearch,
} from "@/lib/router/search/appointments";
import { PublicBookingFlow } from "@/pages/PublicAppointments/booking/PublicBookingFlow";

export const Route = createFileRoute(
  "/_patient/facility/$facilityId/appointments/$staffId/book-appointment",
)({
  validateSearch: publicBookingSearch,
  component: RouteComponent,
  staticData: { patientChrome: false },
});

function RouteComponent() {
  const { facilityId, staffId } = useParams({
    from: "/_patient/facility/$facilityId/appointments/$staffId/book-appointment",
  });
  const search = useSearch({
    from: "/_patient/facility/$facilityId/appointments/$staffId/book-appointment",
  });
  const setSearch = useCallback(
    (next: PublicBookingSearch, replace?: boolean) =>
      navigate({
        to: "/facility/$facilityId/appointments/$staffId/book-appointment",
        params: { facilityId, staffId },
        search: next,
        replace,
      }),
    [facilityId, staffId],
  );
  return (
    <PublicBookingFlow
      facilityId={facilityId}
      staffId={staffId}
      search={search}
      setSearch={setSearch}
    />
  );
}
