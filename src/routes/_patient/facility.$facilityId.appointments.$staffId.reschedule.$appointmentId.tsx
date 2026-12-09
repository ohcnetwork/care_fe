import { createFileRoute, useParams, useSearch } from "@tanstack/react-router";
import { useCallback } from "react";

import { navigate } from "@/lib/router/navigate";
import {
  PublicBookingSearch,
  publicBookingSearch,
} from "@/lib/router/search/appointments";
import { PublicBookingFlow } from "@/pages/PublicAppointments/booking/PublicBookingFlow";

export const Route = createFileRoute(
  "/_patient/facility/$facilityId/appointments/$staffId/reschedule/$appointmentId",
)({
  validateSearch: publicBookingSearch,
  component: RouteComponent,
  staticData: { patientChrome: false },
});

function RouteComponent() {
  const { facilityId, staffId, appointmentId } = useParams({
    from: "/_patient/facility/$facilityId/appointments/$staffId/reschedule/$appointmentId",
  });
  const search = useSearch({
    from: "/_patient/facility/$facilityId/appointments/$staffId/reschedule/$appointmentId",
  });
  const setSearch = useCallback(
    (next: PublicBookingSearch, replace?: boolean) =>
      navigate({
        to: "/facility/$facilityId/appointments/$staffId/reschedule/$appointmentId",
        params: { facilityId, staffId, appointmentId },
        search: next,
        replace,
      }),
    [facilityId, staffId, appointmentId],
  );
  return (
    <PublicBookingFlow
      facilityId={facilityId}
      staffId={staffId}
      appointmentId={appointmentId}
      search={search}
      setSearch={setSearch}
    />
  );
}
