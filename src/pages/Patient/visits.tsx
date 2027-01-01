import { CalendarPlus, CalendarX, History, UserRound } from "lucide-react";
import { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { EmptyState } from "@/components/Common/EmptyState";

import { usePatientContext } from "@/hooks/usePatientUser";

import { useQueryParams } from "@/lib/router/queryParams";
import { patientVisitsSearch } from "@/lib/router/search/patient";
import { PublicAppointment } from "@/types/scheduling/schedule";

import { PatientAppointmentCard } from "./components/PatientAppointments";
import {
  groupAppointmentsByMonth,
  usePatientAppointments,
} from "./usePatientAppointments";

function AppointmentList({
  appointments,
  cancelled = [],
  empty,
}: {
  appointments: PublicAppointment[] | undefined;
  cancelled?: PublicAppointment[];
  empty: ReactNode;
}) {
  const { t } = useTranslation();
  if (!appointments?.length && !cancelled.length) {
    return empty;
  }

  const groups = groupAppointmentsByMonth(appointments ?? []);
  if (cancelled.length)
    groups.push({ label: t("cancelled"), items: cancelled });

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.label} className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {group.label}
          </h2>
          <div className="grid grid-cols-1 gap-2.5">
            {group.items.map((appointment) => (
              <PatientAppointmentCard
                key={appointment.id}
                appointment={appointment}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function CountPill({ count }: { count: number }) {
  return (
    <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
      {count}
    </span>
  );
}

export default function PatientVisits() {
  const { t } = useTranslation();
  const {
    selectedPatient,
    scheduled,
    past,
    cancelled,
    isLoading,
    isError,
    refetch,
  } = usePatientAppointments();
  const [{ tab }] = useQueryParams(patientVisitsSearch);
  const patientContext = usePatientContext();
  const isPatientsError = !!patientContext?.isPatientsError;
  const isLoadingPatients = !patientContext?.patients && !isPatientsError;

  return (
    <div className="container mx-auto max-w-5xl space-y-6 py-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
            {t("visits")}
          </h1>
          {selectedPatient && (
            <p className="text-sm text-muted-foreground">
              {t("patient_visits_description", { name: selectedPatient.name })}
            </p>
          )}
        </div>
        <ButtonLink variant="primary" size="lg" to="/facilities">
          <CalendarPlus />
          <span>{t("book_appointment")}</span>
        </ButtonLink>
      </div>

      {isPatientsError ? (
        <EmptyState
          className="rounded-xl border border-dashed bg-card"
          icon={<UserRound className="size-6 text-muted-foreground" />}
          title={t("could_not_load_patients")}
          action={
            <Button
              variant="outline"
              onClick={() => patientContext?.refetchPatients()}
            >
              {t("retry")}
            </Button>
          }
        />
      ) : isLoading || isLoadingPatients ? (
        <div className="space-y-3">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : isError ? (
        <EmptyState
          className="rounded-xl border border-dashed bg-card"
          icon={<CalendarX className="size-6 text-muted-foreground" />}
          title={t("could_not_load_appointments")}
          action={
            <Button variant="outline" onClick={() => refetch()}>
              {t("retry")}
            </Button>
          }
        />
      ) : (
        <Tabs key={tab} defaultValue={tab ?? "scheduled"}>
          <TabsList className="w-full sm:w-fit">
            <TabsTrigger value="scheduled">
              {t("upcoming")}
              <CountPill count={scheduled?.length ?? 0} />
            </TabsTrigger>
            <TabsTrigger value="history">
              {t("past")}
              <CountPill
                count={(past?.length ?? 0) + (cancelled?.length ?? 0)}
              />
            </TabsTrigger>
          </TabsList>
          <TabsContent value="scheduled" className="mt-4">
            <AppointmentList
              appointments={scheduled}
              empty={
                <EmptyState
                  className="rounded-xl border border-dashed bg-card"
                  icon={<CalendarX className="size-6 text-muted-foreground" />}
                  title={t("patient_home_no_upcoming_title")}
                  description={t("patient_visits_no_scheduled")}
                  action={
                    <ButtonLink variant="outline" to="/facilities">
                      <CalendarPlus />
                      {t("book_appointment")}
                    </ButtonLink>
                  }
                />
              }
            />
          </TabsContent>
          <TabsContent value="history" className="mt-4">
            <AppointmentList
              appointments={past}
              cancelled={cancelled}
              empty={
                <EmptyState
                  className="rounded-xl border border-dashed bg-card"
                  icon={<History className="size-6 text-muted-foreground" />}
                  title={t("no_appointments")}
                  description={t("patient_visits_no_history")}
                />
              }
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
