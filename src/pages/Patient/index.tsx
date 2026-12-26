import { Link } from "@tanstack/react-router";
import {
  CalendarCheck,
  CalendarPlus,
  CalendarX,
  FileText,
  History,
  Hospital,
  Pill,
} from "lucide-react";
import { ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { formatDateTime } from "@/Utils/utils";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { EmptyState } from "@/components/ui/empty-state";

import { PLUGIN_Component } from "@/PluginEngine";

import { usePatientContext } from "@/hooks/usePatientUser";
import { useSelectedPatientId } from "@/hooks/useSelectedPatientId";

import { navigate } from "@/lib/router/navigate";

import {
  NextAppointmentCard,
  PatientAppointmentRow,
} from "./components/PatientAppointments";
import { prescribedMedicines } from "./records/prescriptionDisplay";
import {
  usePatientPrescription,
  usePatientPrescriptions,
} from "./records/usePatientRecords";
import { usePatientAppointments } from "./usePatientAppointments";

const UPCOMING_LIMIT = 3;
const RECENT_LIMIT = 3;
const LATEST_MEDICINES_LIMIT = 3;

function greetingKey() {
  const hour = new Date().getHours();
  if (hour < 12) return "good_morning";
  if (hour < 17) return "good_afternoon";
  return "good_evening";
}

const actionTileClass =
  "flex h-14 items-center gap-2.5 rounded-xl border bg-card px-3 shadow-xs transition-[box-shadow,border-color] md:h-auto md:gap-3 md:p-4 hover:border-gray-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function ActionTileContent({
  icon,
  title,
  shortTitle = title,
  description,
}: {
  icon: ReactNode;
  title: string;
  shortTitle?: string;
  description: string;
}) {
  return (
    <>
      <span className="flex shrink-0 items-center justify-center [&_svg]:size-5">
        {icon}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[15px] font-semibold md:hidden">
          {shortTitle}
        </span>
        <span className="hidden font-semibold md:block">{title}</span>
        <span className="hidden text-sm text-muted-foreground md:block">
          {description}
        </span>
      </span>
    </>
  );
}

const listPanelLinkClass = "text-sm font-medium text-primary hover:underline";

function ListPanel({
  title,
  action,
  children,
}: {
  title: ReactNode;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      <div className="divide-y">{children}</div>
    </section>
  );
}

function LatestPrescriptionPanel() {
  const { t } = useTranslation();
  // The list comes newest first.
  const latest = usePatientPrescriptions().data?.results[0];
  const { data: prescription } = usePatientPrescription(latest?.id);

  if (!latest || !prescription) return null;
  const medications = prescribedMedicines(prescription, t);
  if (medications.length === 0) return null;
  const shown = medications.slice(0, LATEST_MEDICINES_LIMIT);

  return (
    <ListPanel
      title={t("patient_home_latest_prescription", {
        date: formatDateTime(prescription.created_date, "dd MMM yyyy"),
      })}
      action={
        <Link
          to="/patient/records/prescriptions/$prescriptionId"
          params={{ prescriptionId: prescription.id }}
          className={listPanelLinkClass}
        >
          {t("view")}
        </Link>
      }
    >
      <div className="divide-y">
        {shown.map((medication) => (
          <span
            key={medication.id}
            className="flex w-full items-center gap-3 px-4 py-3 text-left"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span
                className={cn(
                  "wrap-break-word text-sm font-semibold",
                  medication.inactiveStatus && "text-muted-foreground",
                )}
              >
                {medication.name}
              </span>
              {medication.dosages[0] && (
                <span className="wrap-break-word text-xs text-muted-foreground">
                  {[
                    medication.dosages[0].dose,
                    medication.dosages[0].when,
                    medication.dosages[0].duration,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </span>
          </span>
        ))}
      </div>
      {medications.length > shown.length && (
        <p className="px-4 py-2.5 text-xs text-muted-foreground">
          {t("patient_home_more_medicines", {
            count: medications.length - shown.length,
          })}
        </p>
      )}
    </ListPanel>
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
            className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-xs md:p-4"
          >
            <Skeleton className="bg-gray-200 size-10 shrink-0 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="bg-gray-200 h-4 w-3/4" />
              <Skeleton className="bg-gray-200 hidden h-3 w-full md:block" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function PatientPortalIndex() {
  const { t } = useTranslation();
  const { selectedPatient, scheduled, past, isLoading, isError, refetch } =
    usePatientAppointments();
  const patientContext = usePatientContext();
  const [storedPatientId] = useSelectedPatientId();
  const patients = patientContext?.patients;
  const askForPatient =
    !!patients &&
    (patients.length === 0 || (patients.length > 1 && !storedPatientId));
  const isPatientsError = !!patientContext?.isPatientsError;
  const isLoadingPatients = !patientContext?.patients && !isPatientsError;
  const isLoadingPage = isLoadingPatients || isLoading;

  const next = scheduled?.[0];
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
    <div className="container mx-auto flex max-w-5xl flex-col gap-6 py-6 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">
            {formatDateTime(new Date(), "EEEE, d MMMM")}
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
              // Booking shows only when nothing is upcoming.
              action={
                <ButtonLink variant="primary" size="lg" to="/facilities">
                  <CalendarPlus />
                  {t("book_appointment")}
                </ButtonLink>
              }
            />
          )}

          {selectedPatient && (
            <PLUGIN_Component
              __name="PatientPortalHomeSections"
              patient={selectedPatient}
            />
          )}

          <section
            aria-label={t("quick_actions")}
            className="grid grid-cols-2 gap-2 md:gap-3"
          >
            <Link to="/facilities" className={actionTileClass}>
              <ActionTileContent
                icon={<Hospital className="text-sky-700" strokeWidth={1.5} />}
                title={t("nearby_facilities")}
                shortTitle={t("facilities")}
                description={t("patient_home_nearby_description")}
              />
            </Link>
            <Link
              to="/patient/visits"
              search={{ tab: "history" }}
              className={actionTileClass}
            >
              <ActionTileContent
                icon={<History className="text-purple-700" strokeWidth={1.5} />}
                title={t("visit_history")}
                shortTitle={t("history")}
                description={t("patient_home_visits_description")}
              />
            </Link>
            <Link
              to="/patient/records"
              search={{ tab: "reports" }}
              className={actionTileClass}
            >
              <ActionTileContent
                icon={<FileText className="text-pink-600" strokeWidth={1.5} />}
                title={t("reports")}
                description={t("patient_home_reports_description")}
              />
            </Link>
            <Link
              to="/patient/records"
              search={{ tab: "prescriptions" }}
              className={actionTileClass}
            >
              <ActionTileContent
                icon={<Pill className="text-teal-700" strokeWidth={1.5} />}
                title={t("prescriptions")}
                description={t("patient_home_prescriptions_description")}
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
                  action={
                    <Link
                      to="/patient/visits"
                      search={{ tab: "scheduled" }}
                      className={listPanelLinkClass}
                    >
                      {t("view_all")}
                    </Link>
                  }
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
                  action={
                    <Link
                      to="/patient/visits"
                      search={{ tab: "history" }}
                      className={listPanelLinkClass}
                    >
                      {t("view_history")}
                    </Link>
                  }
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

          <LatestPrescriptionPanel />
        </>
      )}
    </div>
  );
}
