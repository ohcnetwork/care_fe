import { createFileRoute, redirect } from "@tanstack/react-router";

import { publicAppointmentPatientSearch } from "@/lib/router/search/appointments";

export const Route = createFileRoute(
  "/_patient/facility/$facilityId/appointments/$staffId/patient-select",
)({
  validateSearch: publicAppointmentPatientSearch,
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: "/facility/$facilityId/appointments/$staffId/book-appointment",
      params,
      search: {
        step: search.slotId ? "patient" : "time",
        slotId: search.slotId,
        date: search.date,
        reason: search.reason,
      },
      replace: true,
    });
  },
});
