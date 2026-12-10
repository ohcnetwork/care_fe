import { format, isAfter } from "date-fns";
import { CalendarPlus, Clock, Share2 } from "lucide-react";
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
  inDialog?: boolean;
  className?: string;
}

export function AppointmentTicket({ appointment, inDialog, className }: Props) {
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
      <section
        className={cn(
          "flex gap-6 rounded-2xl border bg-card p-6 max-sm:flex-col",
          inDialog ? "shadow-xs" : "shadow-md",
        )}
      >
        <div className="min-w-0 flex-1 space-y-4">
          <div>
            <p className="text-xs text-muted-foreground">{t("patient_name")}</p>
            <p className="font-semibold">{appointment.patient.name}</p>
            <p className="text-sm text-muted-foreground">
              <PatientAge patient={appointment.patient} /> ·{" "}
              {t(`GENDER__${appointment.patient.gender}`)}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("practitioner")}</p>
            <p className="font-semibold">{doctor}</p>
          </div>
          <div className="space-y-1 border-t pt-4">
            <p className="font-semibold">
              {appointment.token_slot.availability.name}
            </p>
            <p className="text-sm text-muted-foreground">{when}</p>
            <p className="text-sm text-muted-foreground">
              {appointment.facility.name}
            </p>
          </div>
          {appointment.note && (
            <div className="border-t pt-4">
              <p className="text-xs text-muted-foreground">{t("note")}</p>
              <p className="whitespace-pre-wrap text-sm">{appointment.note}</p>
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2 max-sm:items-start">
          <p className="text-xs text-muted-foreground">
            {t("booking_reference")}
          </p>
          <p className="font-mono text-lg font-bold tracking-wider">
            {bookingReference(appointment)}
          </p>
          <QRCodeSVG
            value={appointment.patient.id}
            size={112}
            aria-label={t("patient_qr_code")}
          />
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
        <>
          <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
            <Button
              variant="outline"
              size="lg"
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
            <Button variant="outline" size="lg" onClick={share}>
              <Share2 />
              {t("share")}
            </Button>
          </div>

          <div className="flex gap-3 rounded-2xl border bg-muted/30 p-5">
            <Clock className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="space-y-1">
              <p className="font-semibold">{t("reach_early_title")}</p>
              <p className="text-sm text-muted-foreground">
                {t("reach_early_description")}
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
