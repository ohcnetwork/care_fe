import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

import { ButtonLink } from "@/components/Common/ButtonLink";

import { usePatientContext } from "@/hooks/usePatientUser";

import query from "@/Utils/request/query";
import { AppointmentTicket } from "@/pages/Patient/components/AppointmentTicket";
import PublicAppointmentApi from "@/types/scheduling/PublicAppointmentApi";

export function AppointmentSuccess(props: { appointmentId: string }) {
  const { appointmentId } = props;
  const { t } = useTranslation();

  const tokenData = usePatientContext()?.tokenData;

  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["appointment", tokenData?.phoneNumber],
    queryFn: query(PublicAppointmentApi.getAppointments, {
      headers: { Authorization: `Bearer ${tokenData?.token}` },
    }),
    enabled: !!tokenData?.token,
  });

  const appointment = data?.results.find((item) => item.id === appointmentId);

  return (
    <div className="-mx-2 -mt-2 pb-10 md:-mx-4">
      <div className="bg-primary px-4 pt-10 pb-24 text-center text-primary-foreground">
        <span className="mx-auto mb-5 flex size-16 items-center justify-center rounded-full bg-white/15">
          <Check className="size-8" />
        </span>
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
          {t("appointment_booking_success")}
        </h1>
        <p className="mt-2 text-sm text-primary-foreground/80">
          {t("show_this_at_reception")}
        </p>
      </div>

      <div className="mx-auto -mt-16 max-w-xl space-y-4 px-4">
        {appointment ? (
          <AppointmentTicket appointment={appointment} />
        ) : isFetching ? (
          <Skeleton className="h-64 w-full rounded-2xl" />
        ) : isError ? (
          <EmptyState
            title={t("something_went_wrong")}
            action={
              <Button variant="outline" onClick={() => refetch()}>
                {t("retry")}
              </Button>
            }
          />
        ) : data ? (
          <EmptyState title={t("appointment_not_found")} />
        ) : (
          <Skeleton className="h-64 w-full rounded-2xl" />
        )}

        <ButtonLink
          variant="outline_primary"
          size="lg"
          className="w-full"
          to="/patient/home"
        >
          {t("back_to_home")}
        </ButtonLink>
      </div>
    </div>
  );
}
