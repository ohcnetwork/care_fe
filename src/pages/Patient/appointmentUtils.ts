import { format } from "date-fns";
import { TFunction } from "i18next";
import { toast } from "sonner";

import {
  PublicAppointment,
  formatScheduleResourceName,
} from "@/types/scheduling/schedule";

export const bookingReference = (appointment: PublicAppointment) =>
  appointment.id.replace(/-/g, "").slice(0, 8).toUpperCase();

export function appointmentTimeRange(appointment: PublicAppointment) {
  const { start_datetime, end_datetime } = appointment.token_slot;
  return `${format(start_datetime, "hh:mm a")} – ${format(end_datetime, "hh:mm a")}`;
}

export function downloadCalendarFile(
  appointment: PublicAppointment,
  title: string,
) {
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

export async function shareAppointment(
  appointment: PublicAppointment,
  t: TFunction,
) {
  const text = [
    t("appointment_with", { name: formatScheduleResourceName(appointment) }),
    `${format(appointment.token_slot.start_datetime, "EEE, d MMM")} · ${appointmentTimeRange(appointment)}`,
    appointment.facility.name,
    `${t("booking_reference")}: ${bookingReference(appointment)}`,
  ].join("\n");
  if (navigator.share) {
    try {
      await navigator.share({ title: t("appointment"), text });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        // The user closed the share sheet.
        return;
      }
    }
  }
  await navigator.clipboard.writeText(text);
  toast.success(t("copied_to_clipboard"));
}
