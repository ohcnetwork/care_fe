import { Link } from "@tanstack/react-router";
import dayjs from "dayjs";
import {
  CalendarCheck,
  CalendarPlus,
  CalendarX,
  History,
  Hospital,
} from "lucide-react";
import { ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { EmptyState } from "@/components/ui/empty-state";

import { usePatientContext } from "@/hooks/usePatientUser";
import { useSelectedPatientId } from "@/hooks/useSelectedPatientId";

import { navigate } from "@/lib/router/navigate";
import { AppointmentFinalStatuses } from "@/types/scheduling/schedule";

import {
  NextAppointmentCard,
  PatientAppointmentRow,
} from "./components/PatientAppointments";
import { usePatientAppointments } from "./usePatientAppointments";

const UPCOMING_LIMIT = 3;
const RECENT_LIMIT = 3;

function greetingKey() {
  const hour = dayjs().hour();
  if (hour < 12) return "good_morning";
  if (hour < 17) return "good_afternoon";
  return "good_evening";
}

const actionTileClass =
  "flex items-center gap-3 rounded-xl border bg-card p-3 shadow-xs transition-[box-shadow,border-color] sm:p-4 hover:border-gray-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function ActionTileContent({
  icon,
  title,
  description,
  iconClassName,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  iconClassName: string;
}) {
  return (
    <>
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-lg [&_svg]:size-5",
          iconClassName,
        )}
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-semibold sm:text-base">{title}</span>
        <span className="hidden text-sm text-muted-foreground sm:block">
          {description}
        </span>
      </span>
    </>
  );
}

function ListPanel({
  title,
  linkLabel,
  linkTab,
  children,
}: {
  title: string;
  linkLabel: string;
  linkTab: "scheduled" | "history";
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Link
          to="/patient/visits"
          search={{ tab: linkTab }}
          className="text-sm font-medium text-primary hover:underline"
        >
          {linkLabel}
        </Link>
      </div>
      <div className="divide-y">{children}</div>
    </section>
  );
}

function HomeSkeleton() {
  return (
    <div aria-busy="true" className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:p-6">
        <div className="flex items-center gap-4 sm:contents">
          <Skeleton className="bg-gray-200 h-28 w-24 shrink-0 rounded-xl" />
          <div className="flex-1 space-y-3">
            <Skeleton className="bg-gray-200 h-4 w-32" />
            <Skeleton className="bg-gray-200 h-7 w-3/4 max-w-72" />
            <Skeleton className="bg-gray-200 h-4 w-24" />
            <Skeleton className="bg-gray-200 h-4 w-1/2 max-w-56" />
          </div>
        </div>
        <Skeleton className="bg-gray-200 h-10 w-full rounded-lg sm:w-36" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0, 1].map((tile) => (
          <div
            key={tile}
            className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-xs sm:p-4"
          >
            <Skeleton className="bg-gray-200 size-10 shrink-0 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="bg-gray-200 h-4 w-3/4" />
              <Skeleton className="bg-gray-200 hidden h-3 w-full sm:block" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function PatientPortalHome() {
  const { t } = useTranslation();
  const { selectedPatient, scheduled, past, isLoading, isError, refetch } =
    usePatientAppointments();
  const patientContext = usePatientContext();
  const [storedPatientId] = useSelectedPatientId();
  const patients = patientContext?.patients;
  const askForPatient = !!patients && patients.length > 1 && !storedPatientId;
  const isPatientsError = !!patientContext?.isPatientsError;
  const isLoadingPatients = !patientContext?.patients && !isPatientsError;
  const isLoadingPage = isLoadingPatients || isLoading;

  const next = scheduled?.find(
    (appointment) => !AppointmentFinalStatuses.includes(appointment.status),
  );
  const upcoming = (scheduled ?? [])
    .filter((appointment) => appointment !== next)
    .slice(0, UPCOMING_LIMIT);
  const recent = past?.slice(0, RECENT_LIMIT) ?? [];
  const firstName = selectedPatient?.name?.split(" ")[0];

  const redirected = useRef(false);
  useEffect(() => {
    if (!askForPatient || redirected.current) return;
    redirected.current = true;
    navigate({ to: "/patient/select-profile", replace: true });
  }, [askForPatient]);

  if (askForPatient) return null;

  return (
    <div className="container mx-auto max-w-5xl space-y-6 py-6 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">
            {dayjs().format("dddd, D MMMM")}
          </p>
          {isLoadingPatients ? (
            <Skeleton className="h-9 w-64 bg-gray-200" />
          ) : (
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
              {selectedPatient
                ? t(greetingKey(), { name: firstName })
                : t("welcome_back")}
            </h1>
          )}
        </div>
        <ButtonLink variant="primary" size="lg" to="/facilities">
          <CalendarPlus />
          {t("book_appointment")}
        </ButtonLink>
      </header>

      {isPatientsError ? (
        <EmptyState
          className="rounded-2xl border border-dashed bg-card"
          icon={<CalendarX className="size-6 text-muted-foreground" />}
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
      ) : isLoadingPage ? (
        <HomeSkeleton />
      ) : (
        <>
          {isError ? (
            <EmptyState
              className="rounded-2xl border border-dashed bg-card"
              icon={<CalendarX className="size-6 text-muted-foreground" />}
              title={t("could_not_load_appointments")}
              action={
                <Button variant="outline" onClick={() => refetch()}>
                  {t("retry")}
                </Button>
              }
            />
          ) : next ? (
            <NextAppointmentCard appointment={next} />
          ) : (
            <EmptyState
              className="rounded-2xl border bg-linear-to-br from-primary-50/80 via-card to-card shadow-sm"
              icon={<CalendarCheck className="size-6 text-primary-700" />}
              title={t("patient_home_no_upcoming_title")}
              description={t("patient_home_no_upcoming_description")}
            />
          )}

          <section
            aria-label={t("quick_actions")}
            className="grid grid-cols-2 gap-3"
          >
            <Link
              to="/facilities"
              className={cn(actionTileClass, "hover:border-sky-200")}
            >
              <ActionTileContent
                icon={<Hospital />}
                title={t("nearby_facilities")}
                iconClassName="bg-sky-100 text-sky-700"
                description={t("patient_home_nearby_description")}
              />
            </Link>
            <Link
              to="/patient/visits"
              search={{ tab: "history" }}
              className={cn(actionTileClass, "hover:border-amber-200")}
            >
              <ActionTileContent
                icon={<History />}
                title={t("visit_history")}
                iconClassName="bg-amber-100 text-amber-700"
                description={t("patient_home_visits_description")}
              />
            </Link>
          </section>

          {(upcoming.length > 0 || recent.length > 0) && (
            <div
              className={cn(
                "grid gap-4",
                upcoming.length > 0 && recent.length > 0 && "md:grid-cols-2",
              )}
            >
              {upcoming.length > 0 && (
                <ListPanel
                  title={t("also_coming_up")}
                  linkLabel={t("view_all")}
                  linkTab="scheduled"
                >
                  {upcoming.map((appointment) => (
                    <PatientAppointmentRow
                      key={appointment.id}
                      appointment={appointment}
                    />
                  ))}
                </ListPanel>
              )}
              {recent.length > 0 && (
                <ListPanel
                  title={t("recent_visits")}
                  linkLabel={t("view_history")}
                  linkTab="history"
                >
                  {recent.map((appointment) => (
                    <PatientAppointmentRow
                      key={appointment.id}
                      appointment={appointment}
                    />
                  ))}
                </ListPanel>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
