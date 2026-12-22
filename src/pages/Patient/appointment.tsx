import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { isFuture } from "date-fns";
import { CalendarClock, CalendarX } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

import { PLUGIN_Component } from "@/PluginEngine";

import { usePatientContext } from "@/hooks/usePatientUser";

import { navigate } from "@/lib/router/navigate";
import PublicAppointmentApi from "@/types/scheduling/PublicAppointmentApi";
import {
  APPOINTMENT_STATUS_COLORS,
  AppointmentFinalStatuses,
  formatScheduleResourceName,
  PublicAppointment,
  SchedulableResourceType,
} from "@/types/scheduling/schedule";
import mutate from "@/Utils/request/mutate";

import { formatClinicDateTime } from "./appointmentUtils";
import { AppointmentTicket } from "./components/AppointmentTicket";
import { VisitRecords } from "./components/VisitRecords";
import { RecordFallback, RecordPage } from "./records/RecordPage";
import { useAllPatientAppointments } from "./usePatientAppointments";

const cancelMutationKey = (appointmentId: string) => [
  "cancel_appointment",
  appointmentId,
];

function CancelAppointmentDialog({
  appointment,
  open,
  onOpenChange,
}: {
  appointment: PublicAppointment;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const tokenData = usePatientContext()?.tokenData;
  const start = appointment.token_slot.start_datetime;
  const { mutate: cancelAppointment, isPending } = useMutation({
    mutationKey: cancelMutationKey(appointment.id),
    mutationFn: mutate(PublicAppointmentApi.cancelAppointment, {
      headers: { Authorization: `Bearer ${tokenData?.token}` },
    }),
    // Pending until the list refreshes, so Cancel can't be sent twice.
    onSuccess: async () => {
      toast.success(t("appointment_cancelled"));
      await queryClient.invalidateQueries({
        queryKey: ["appointment", tokenData?.phoneNumber],
      });
    },
  });

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <AlertDialogHeader className="items-start gap-3 px-6 pt-6 pb-5 text-left">
          <span className="flex size-11 items-center justify-center rounded-full bg-red-50 text-red-600 ring-8 ring-red-50/50">
            <CalendarX className="size-5" />
          </span>
          <AlertDialogTitle className="text-lg">
            {t("cancel_appointment_confirm_title")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t("cancel_appointment_confirm_description")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="mx-6 mb-6 flex items-center gap-3 rounded-xl border bg-muted/30 p-3">
          <div className="flex w-12 shrink-0 flex-col items-center justify-center rounded-lg border bg-card py-1.5 shadow-xs">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {formatClinicDateTime(start, "MMM")}
            </span>
            <span className="text-lg font-bold leading-none tabular-nums">
              {formatClinicDateTime(start, "dd")}
            </span>
          </div>
          <div className="min-w-0 text-sm">
            <p className="truncate font-semibold">
              {formatScheduleResourceName(appointment)}
            </p>
            <p className="text-muted-foreground">
              {formatClinicDateTime(start, "EEE, d MMM · hh:mm aaa")}
            </p>
            <p className="truncate text-muted-foreground">
              {appointment.facility.name}
            </p>
          </div>
        </div>

        <AlertDialogFooter className="m-0 gap-2 border-t bg-muted/40 px-6 py-3">
          <AlertDialogCancel>{t("keep_appointment")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={isPending}
            onClick={() =>
              cancelAppointment({
                appointment: appointment.id,
                patient: appointment.patient.id,
              })
            }
          >
            {t("yes_cancel_appointment")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function PatientAppointment({
  appointmentId,
}: {
  appointmentId: string;
}) {
  const { t } = useTranslation();
  const { appointments, isLoading, isError, error, refetch } =
    useAllPatientAppointments();
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const isCancelling =
    useIsMutating({ mutationKey: cancelMutationKey(appointmentId) }) > 0;
  const appointment = appointments?.find((item) => item.id === appointmentId);

  if (!appointment) {
    return (
      <RecordPage fallback="/patient/visits" title={t("appointment")}>
        {isLoading || isError ? (
          <RecordFallback
            isLoading={isLoading}
            error={error}
            onRetry={refetch}
            errorTitle={t("could_not_load_appointments")}
          />
        ) : (
          <EmptyState
            className="rounded-xl border border-dashed bg-card"
            icon={<CalendarX className="size-6 text-muted-foreground" />}
            title={t("record_not_available")}
            description={t("record_not_available_description")}
          />
        )}
      </RecordPage>
    );
  }

  const start = appointment.token_slot.start_datetime;
  const isFinal = AppointmentFinalStatuses.includes(appointment.status);
  const canCancel = !isFinal && isFuture(start);
  // Patients book doctors only: the booking flow looks the resource up as a
  // user, so a location or service visit can't be rescheduled here.
  const canReschedule =
    !isFinal &&
    appointment.status !== "in_consultation" &&
    appointment.resource_type === SchedulableResourceType.Practitioner;
  return (
    <RecordPage
      fallback="/patient/visits"
      header={
        <div className="space-y-1">
          <h1 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xl font-bold tracking-tight md:text-2xl">
            {formatScheduleResourceName(appointment)}
            <Badge variant={APPOINTMENT_STATUS_COLORS[appointment.status]}>
              {t(appointment.status)}
            </Badge>
          </h1>
          <p className="text-sm text-muted-foreground">
            {[
              formatClinicDateTime(start, "EEE, d MMM yyyy"),
              appointment.facility?.name,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      }
    >
      <VisitRecords encounterId={appointment.associated_encounter?.id} />

      <AppointmentTicket appointment={appointment} />

      <PLUGIN_Component
        __name="PatientPortalAppointmentActions"
        appointment={appointment}
      />

      {(canCancel || canReschedule) && (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          {canCancel && (
            <Button
              variant="ghost"
              className="w-full text-red-700 hover:bg-red-50 hover:text-red-800 sm:w-auto"
              disabled={isCancelling}
              onClick={() => setIsCancelOpen(true)}
            >
              <CalendarX />
              {t("cancel_appointment")}
            </Button>
          )}
          {canReschedule && (
            <Button
              variant="outline"
              className="w-full sm:ml-auto sm:w-auto"
              onClick={() =>
                navigate({
                  to: "/facility/$facilityId/appointments/$staffId/reschedule/$appointmentId",
                  params: {
                    facilityId: appointment.facility.id,
                    staffId: appointment.resource.id,
                    appointmentId: appointment.id,
                  },
                })
              }
            >
              <CalendarClock />
              {t("reschedule")}
            </Button>
          )}
        </div>
      )}

      <CancelAppointmentDialog
        appointment={appointment}
        open={isCancelOpen}
        onOpenChange={setIsCancelOpen}
      />
    </RecordPage>
  );
}
