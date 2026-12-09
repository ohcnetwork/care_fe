import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Building2, ChevronRight, Clock } from "lucide-react";
import { ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { usePatientContext } from "@/hooks/usePatientUser";

import query from "@/Utils/request/query";
import PublicAppointmentApi from "@/types/scheduling/PublicAppointmentApi";
import {
  APPOINTMENT_STATUS_COLORS,
  AppointmentFinalStatuses,
  PublicAppointment,
  formatScheduleResourceName,
} from "@/types/scheduling/schedule";
import { renderTokenNumber } from "@/types/tokens/token/token";

import AppointmentDialog from "./AppointmentDialog";

function isScheduled(appointment: PublicAppointment) {
  const start = dayjs(appointment.token_slot.start_datetime);
  if (dayjs().isBefore(start)) return true;
  return (
    !AppointmentFinalStatuses.includes(appointment.status) &&
    dayjs().isBefore(start.endOf("day"))
  );
}

export function usePatientAppointments() {
  const patient = usePatientContext();
  const selectedPatient = patient?.selectedPatient;
  const tokenData = patient?.tokenData;

  const { data, isLoading } = useQuery({
    queryKey: ["appointment", tokenData?.phoneNumber],
    queryFn: query(PublicAppointmentApi.getAppointments, {
      headers: {
        Authorization: `Bearer ${tokenData?.token}`,
      },
    }),
    enabled: !!tokenData?.token,
  });

  const appointments = data?.results
    .filter((appointment) => appointment?.patient.id == selectedPatient?.id)
    .sort(
      (a, b) =>
        new Date(a.token_slot.start_datetime).getTime() -
        new Date(b.token_slot.start_datetime).getTime(),
    );

  return {
    isLoading,
    selectedPatient,
    tokenData,
    // Most recent first.
    past: appointments?.filter((item) => !isScheduled(item)).reverse(),
    // Soonest first.
    scheduled: appointments?.filter(isScheduled),
  };
}

export function groupAppointmentsByMonth(appointments: PublicAppointment[]) {
  const groups: { label: string; items: PublicAppointment[] }[] = [];
  for (const appointment of appointments) {
    const label = dayjs(appointment.token_slot.start_datetime).format(
      "MMMM YYYY",
    );
    const group = groups.at(-1);
    if (group?.label === label) {
      group.items.push(appointment);
    } else {
      groups.push({ label, items: [appointment] });
    }
  }
  return groups;
}

function useAppointmentDialog(appointment: PublicAppointment) {
  const [open, setOpen] = useState(false);
  return {
    openDialog: () => setOpen(true),
    dialog: (
      <AppointmentDialog
        setAppointmentDialogOpen={setOpen}
        appointment={appointment}
        open={open}
        onOpenChange={setOpen}
      />
    ),
  };
}

function DateBlock({
  appointment,
  size = "md",
  showWeekday,
  className,
}: {
  appointment: PublicAppointment;
  size?: "sm" | "md" | "lg";
  showWeekday?: boolean;
  className?: string;
}) {
  const start = dayjs(appointment.token_slot.start_datetime);
  const isPast = dayjs().isAfter(start);

  return (
    <div
      className={cn(
        "flex shrink-0 flex-col items-center justify-center rounded-lg border bg-linear-to-b from-card to-muted/70 shadow-xs",
        size === "sm" && "w-12 py-1.5",
        size === "md" && "w-14 py-2",
        size === "lg" && "w-24 py-3",
        isPast ? "text-muted-foreground" : "text-foreground",
        className,
      )}
    >
      <span
        className={cn(
          "font-semibold uppercase tracking-wide",
          size === "lg" ? "text-xs" : "text-[11px]",
          !isPast && "text-primary",
        )}
      >
        {start.format(showWeekday && size !== "lg" ? "ddd" : "MMM")}
      </span>
      <span
        className={cn(
          "font-bold leading-none tabular-nums",
          size === "sm" && "text-lg",
          size === "md" && "text-xl",
          size === "lg" && "text-4xl",
        )}
      >
        {start.format("DD")}
      </span>
      {size === "lg" && (
        <span className="mt-1 text-xs text-muted-foreground">
          {start.format("dddd")}
        </span>
      )}
    </div>
  );
}

function StatusBadge({ appointment }: { appointment: PublicAppointment }) {
  const { t } = useTranslation();
  return (
    <Badge variant={APPOINTMENT_STATUS_COLORS[appointment.status]}>
      {t(appointment.status)}
    </Badge>
  );
}

function MetaItem({
  icon,
  children,
}: {
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0">
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}

function timeRange(appointment: PublicAppointment) {
  const start = dayjs(appointment.token_slot.start_datetime);
  const end = dayjs(appointment.token_slot.end_datetime);
  return `${start.format("hh:mm a")} – ${end.format("hh:mm a")}`;
}

export function NextAppointmentCard({
  appointment,
}: {
  appointment: PublicAppointment;
}) {
  const { t } = useTranslation();
  const { openDialog, dialog } = useAppointmentDialog(appointment);
  const start = dayjs(appointment.token_slot.start_datetime);

  return (
    <section
      aria-labelledby="next-appointment"
      className="relative flex flex-col gap-5 overflow-hidden rounded-2xl border bg-linear-to-br from-primary-50/80 via-card to-card p-5 shadow-sm sm:flex-row sm:items-stretch md:p-6"
    >
      {dialog}
      <div className="flex items-center gap-4 sm:contents">
        <DateBlock appointment={appointment} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="next-appointment"
              className="text-xs font-semibold uppercase tracking-wide text-primary-700"
            >
              {t("next_appointment")}
            </h2>
            <span className="rounded-full bg-primary-100 px-2 py-0.5 text-xs font-medium text-primary-800">
              {start.fromNow()}
            </span>
          </div>
          <div>
            <p className="truncate text-xl font-bold md:text-2xl">
              {formatScheduleResourceName(appointment)}
            </p>
            <p className="text-sm text-muted-foreground">
              {t(appointment.resource_type, { count: 1 })}
            </p>
          </div>
          <div className="flex flex-col gap-x-5 gap-y-1 text-sm text-muted-foreground sm:flex-row sm:flex-wrap">
            <MetaItem icon={<Clock />}>{timeRange(appointment)}</MetaItem>
            <MetaItem icon={<Building2 />}>
              {appointment.facility?.name}
            </MetaItem>
          </div>
        </div>
      </div>
      <div className="flex flex-col justify-center gap-2 sm:w-48">
        {appointment.token && (
          <div className="flex items-center justify-between rounded-lg border bg-white/80 px-3 py-2">
            <span className="text-sm text-muted-foreground">
              {t("token_no")}
            </span>
            <span className="text-xl font-bold tracking-wide">
              {renderTokenNumber(appointment.token)}
            </span>
          </div>
        )}
        <Button variant="outline" size="lg" onClick={openDialog}>
          {t("view_details")}
        </Button>
      </div>
    </section>
  );
}

export function PatientAppointmentRow({
  appointment,
}: {
  appointment: PublicAppointment;
}) {
  const { t } = useTranslation();
  const { openDialog, dialog } = useAppointmentDialog(appointment);
  const start = dayjs(appointment.token_slot.start_datetime);
  const isPast = dayjs().isAfter(start);

  return (
    <>
      {dialog}
      <button
        type="button"
        onClick={openDialog}
        aria-label={`${t("view_details")}: ${formatScheduleResourceName(appointment)}, ${start.format("DD MMMM YYYY")}`}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
      >
        <DateBlock appointment={appointment} size="sm" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-semibold">
            {formatScheduleResourceName(appointment)}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {isPast
              ? appointment.facility?.name
              : `${start.format("hh:mm a")} · ${appointment.facility?.name}`}
          </span>
        </span>
        <StatusBadge appointment={appointment} />
      </button>
    </>
  );
}

export function PatientAppointmentCard({
  appointment,
}: {
  appointment: PublicAppointment;
}) {
  const { t } = useTranslation();
  const { openDialog, dialog } = useAppointmentDialog(appointment);
  const start = dayjs(appointment.token_slot.start_datetime);

  return (
    <>
      {dialog}
      <button
        type="button"
        onClick={openDialog}
        aria-label={`${t("view_details")}: ${formatScheduleResourceName(appointment)}, ${start.format("DD MMMM YYYY, hh:mm a")}`}
        className="group flex w-full items-center gap-4 rounded-xl border bg-card p-3 text-left shadow-xs transition-[box-shadow,border-color] hover:border-gray-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4"
      >
        <DateBlock appointment={appointment} showWeekday />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate font-semibold">
              {formatScheduleResourceName(appointment)}
            </p>
            <StatusBadge appointment={appointment} />
          </div>
          <p className="text-xs text-muted-foreground">
            {t(appointment.resource_type, { count: 1 })}
          </p>
          <div className="flex flex-col gap-x-4 gap-y-1 text-sm text-muted-foreground sm:flex-row sm:items-center">
            <MetaItem icon={<Clock />}>{timeRange(appointment)}</MetaItem>
            <MetaItem icon={<Building2 />}>
              {appointment.facility?.name}
            </MetaItem>
          </div>
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </button>
    </>
  );
}
