import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { CalendarClock, CalendarX } from "lucide-react";
import { Dispatch, SetStateAction, useRef, useState } from "react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { usePatientContext } from "@/hooks/usePatientUser";

import { navigate } from "@/lib/router/navigate";
import { formatAppointmentSlotTime } from "@/pages/Appointments/utils";
import PublicAppointmentApi from "@/types/scheduling/PublicAppointmentApi";
import {
  APPOINTMENT_STATUS_COLORS,
  AppointmentFinalStatuses,
  formatScheduleResourceName,
  PublicAppointment,
} from "@/types/scheduling/schedule";
import mutate from "@/Utils/request/mutate";

import { AppointmentTicket } from "./AppointmentTicket";

function AppointmentDialog({
  appointment,
  open,
  onOpenChange,
  setAppointmentDialogOpen,
}: {
  appointment: PublicAppointment | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  setAppointmentDialogOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const patient = usePatientContext();
  const tokenData = patient?.tokenData;
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const confirmedCancel = useRef(false);
  const handleRescheduleAppointment = (appointment: PublicAppointment) => {
    // TODO: I am pretty sure this is not correct
    navigate({
      to: "/facility/$facilityId/appointments/$staffId/reschedule/$appointmentId",
      params: {
        facilityId: appointment.facility.id,
        staffId: appointment.resource.id,
        appointmentId: appointment.id,
      },
    });
  };
  const { mutate: cancelAppointment, isPending } = useMutation({
    mutationFn: mutate(PublicAppointmentApi.cancelAppointment, {
      headers: {
        Authorization: `Bearer ${tokenData?.token}`,
      },
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["appointment", tokenData?.phoneNumber],
      });
      toast.success(t("appointment_cancelled"));
      setAppointmentDialogOpen(false);
    },
  });

  if (!appointment) return <></>;

  const start = dayjs(appointment.token_slot.start_datetime);
  const isFinal = AppointmentFinalStatuses.includes(appointment.status);
  const canCancel = !isFinal && dayjs().isBefore(start);
  const canReschedule = !isFinal && appointment.status !== "in_consultation";

  // One dialog at a time: the details close while the confirmation is up.
  const openCancelConfirmation = () => {
    confirmedCancel.current = false;
    onOpenChange(false);
    setIsCancelDialogOpen(true);
  };
  const closeCancelConfirmation = () => {
    setIsCancelDialogOpen(false);
    if (!confirmedCancel.current) onOpenChange(true);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="grid-cols-[minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="flex-row flex-wrap items-center justify-start gap-x-3 gap-y-1 space-y-0 border-b px-5 py-4 pr-12 text-left">
            <DialogTitle className="text-base">
              {t("appointment_details")}
            </DialogTitle>
            <Badge variant={APPOINTMENT_STATUS_COLORS[appointment.status]}>
              {t(appointment.status)}
            </Badge>
          </DialogHeader>
          <DialogDescription className="sr-only">
            {formatScheduleResourceName(appointment)},{" "}
            {formatAppointmentSlotTime(appointment)}
          </DialogDescription>

          <div className="max-h-[70vh] overflow-y-auto px-5 py-5">
            <AppointmentTicket appointment={appointment} inDialog />
          </div>

          <DialogFooter className="m-0 flex-row flex-wrap items-center justify-between gap-2 border-t bg-muted/40 px-5 py-3 sm:justify-between">
            {canCancel && (
              <Button
                variant="ghost"
                type="button"
                className="text-red-700 hover:bg-red-50 hover:text-red-800"
                disabled={isPending}
                onClick={openCancelConfirmation}
              >
                <CalendarX />
                {t("cancel_appointment")}
              </Button>
            )}
            {canReschedule ? (
              <Button
                variant="outline"
                className="ml-auto"
                onClick={() => handleRescheduleAppointment(appointment)}
              >
                <CalendarClock />
                {t("reschedule")}
              </Button>
            ) : (
              <Button
                variant="outline"
                className="ml-auto"
                onClick={() => onOpenChange(false)}
              >
                {t("close")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={isCancelDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeCancelConfirmation();
        }}
      >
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
                {start.format("MMM")}
              </span>
              <span className="text-lg font-bold leading-none tabular-nums">
                {start.format("DD")}
              </span>
            </div>
            <div className="min-w-0 text-sm">
              <p className="truncate font-semibold">
                {formatScheduleResourceName(appointment)}
              </p>
              <p className="text-muted-foreground">
                {start.format("ddd, D MMM · hh:mm a")}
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
              onClick={() => {
                confirmedCancel.current = true;
                cancelAppointment({
                  appointment: appointment.id,
                  patient: appointment.patient.id,
                });
                setIsCancelDialogOpen(false);
              }}
            >
              {t("yes_cancel_appointment")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default AppointmentDialog;
