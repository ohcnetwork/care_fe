import careConfig from "@careConfig";
import { createFileRoute, redirect, useParams } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import { PatientLoginForm } from "@/components/Auth/PatientLoginForm";

import { redirectKeepingQuery } from "@/lib/router/auth";
import { goBack } from "@/Utils/utils";

export const Route = createFileRoute(
  "/_public/facility/$facilityId/appointments/$staffId/otp/$page",
)({
  beforeLoad: ({ context, location, params }) => {
    if (careConfig.disablePatientLogin) {
      throw redirectKeepingQuery("/login", location);
    }
    if (context.auth.status === "patient") {
      throw redirect({
        to: "/facility/$facilityId/appointments/$staffId/book-appointment",
        params: { facilityId: params.facilityId, staffId: params.staffId },
        replace: true,
      });
    }
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { t } = useTranslation();
  const { facilityId, staffId } = useParams({
    from: "/_public/facility/$facilityId/appointments/$staffId/otp/$page",
  });

  return (
    <div className="container mx-auto max-w-md space-y-6 px-4 py-6 sm:space-y-10 sm:py-12">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => goBack(`/facility/${facilityId}`)}
      >
        <ArrowLeft />
        {t("back")}
      </Button>
      <PatientLoginForm
        redirectTo={`/facility/${facilityId}/appointments/${staffId}/book-appointment`}
      />
    </div>
  );
}
