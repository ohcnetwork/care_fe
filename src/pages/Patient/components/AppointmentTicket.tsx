import { format, isAfter } from "date-fns";
import { Building2, CalendarPlus, Share2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";

import { PatientAge } from "@/components/Patient/PatientAge";

import {
  AppointmentFinalStatuses,
  PublicAppointment,
  formatScheduleResourceName,
} from "@/types/scheduling/schedule";
import { renderTokenNumber } from "@/types/tokens/token/token";

const bookingReference = (appointment: PublicAppointment) =>
  appointment.id.replace(/-/g, "").slice(0, 8).toUpperCase();

function downloadCalendarFile(appointment: PublicAppointment, title: string) {
  const stamp = (date: string) =>
    new Date(date).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const escape = (text: string) => text.replace(/([,;\\])/g, "\\$1");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CARE//Appointment//EN",
    "BEGIN:VEVENT",
    `UID:${appointment.id}@care`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(appointment.token_slot.start_datetime)}`,
    `DTEND:${stamp(appointment.token_slot.end_datetime)}`,
    `SUMMARY:${escape(title)}`,
    `LOCATION:${escape(appointment.facility.name)}`,
    `DESCRIPTION:${escape(`${appointment.patient.name} · ${bookingReference(appointment)}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `appointment-${bookingReference(appointment)}.ics`;
  link.click();
  URL.revokeObjectURL(url);
}

interface Props {
  appointment: PublicAppointment;
  className?: string;
}

export function AppointmentTicket({ appointment, className }: Props) {
  const { t } = useTranslation();

  const doctor = formatScheduleResourceName(appointment);
  const start = appointment.token_slot.start_datetime;
  const when = `${format(start, "EEE, d MMM")} · ${format(start, "hh:mm a")} – ${format(
    appointment.token_slot.end_datetime,
    "hh:mm a",
  )}`;
  const isUpcoming =
    isAfter(start, new Date()) &&
    !AppointmentFinalStatuses.includes(appointment.status);

  const share = async () => {
    const text = [
      t("appointment_with", { name: doctor }),
      when,
      appointment.facility.name,
      `${t("booking_reference")}: ${bookingReference(appointment)}`,
    ].join("\n");
    if (navigator.share) {
      try {
        await navigator.share({ title: t("appointment"), text });
      } catch {
        // The user closed the share sheet.
      }
      return;
    }
    await navigator.clipboard.writeText(text);
    toast.success(t("copied_to_clipboard"));
  };

  return (
    <div className={cn("space-y-4", className)}>
      <section className="overflow-hidden rounded-2xl border bg-card shadow-md sm:flex">
        <div className="min-w-0 flex-1 space-y-5 p-5 sm:p-6">
          <div className="space-y-1">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {appointment.token_slot.availability.name}
            </p>
            <p className="font-mono text-2xl font-bold tracking-tight tabular-nums">
              {format(start, "hh:mm a")} –{" "}
              {format(appointment.token_slot.end_datetime, "hh:mm a")}
            </p>
            <p className="font-mono text-sm text-muted-foreground">
              {format(start, "EEEE, d MMMM yyyy")}
            </p>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Building2 aria-hidden="true" className="size-4 shrink-0" />
              {appointment.facility.name}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-4">
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">
                {t("patient_name")}
              </dt>
              <dd className="font-semibold wrap-break-word">
                {appointment.patient.name}
              </dd>
              <dd className="text-sm text-muted-foreground">
                <PatientAge patient={appointment.patient} /> ·{" "}
                {t(`GENDER__${appointment.patient.gender}`)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">
                {t("practitioner")}
              </dt>
              <dd className="font-semibold wrap-break-word">{doctor}</dd>
            </div>
          </dl>
          {appointment.note && (
            <div className="rounded-lg bg-muted/60 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">{t("note")}</p>
              <p className="text-sm whitespace-pre-wrap">{appointment.note}</p>
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-center gap-2 border-t-2 border-dashed bg-muted/30 p-5 sm:border-t-0 sm:border-l-2 sm:p-6">
          <QRCodeSVG
            value={appointment.patient.id}
            size={128}
            aria-label={t("patient_qr_code")}
            className="rounded-md bg-white p-2"
          />
          <p className="text-xs text-muted-foreground">
            {t("booking_reference")}
          </p>
          <p className="font-mono text-lg font-bold tracking-wider">
            {bookingReference(appointment)}
          </p>
          {appointment.token && (
            <p className="text-sm">
              {t("token_no")}{" "}
              <span className="font-bold">
                {renderTokenNumber(appointment.token)}
              </span>
            </p>
          )}
        </div>
      </section>

      {isUpcoming && (
        <div className="flex gap-3 sm:grid sm:grid-cols-2">
          <Button
            variant="outline"
            size="lg"
            className="max-sm:flex-1"
            onClick={() =>
              downloadCalendarFile(
                appointment,
                t("appointment_with", { name: doctor }),
              )
            }
          >
            <CalendarPlus />
            {t("add_to_calendar")}
          </Button>
          <Button
            variant="outline"
            size="lg"
            aria-label={t("share")}
            title={t("share")}
            className="max-sm:size-11 max-sm:p-0"
            onClick={share}
          >
            <Share2 />
            <span className="max-sm:sr-only">{t("share")}</span>
          </Button>
        </div>
      )}
    </div>
  );
}
