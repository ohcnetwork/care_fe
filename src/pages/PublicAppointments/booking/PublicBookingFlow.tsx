import { Radio } from "@base-ui/react/radio";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseISO } from "date-fns";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  CalendarX,
  Check,
  Clock,
  UserPlus,
  UserRound,
} from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { RadioGroup } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

import { Avatar } from "@/components/Common/Avatar";
import { ButtonLink } from "@/components/Common/ButtonLink";
import { LoginHeader } from "@/components/Common/LoginHeader";
import { PatientAge } from "@/components/Patient/PatientAge";

import { usePatientContext } from "@/hooks/usePatientUser";

import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { dateQueryString, formatName, goBack } from "@/Utils/utils";
import { navigate } from "@/lib/router/navigate";
import { PublicBookingSearch } from "@/lib/router/search/appointments";
import { AppointmentSlotList } from "@/pages/Appointments/BookAppointment/AppointmentSlotPicker";
import { SchedulingTimeZoneCallout } from "@/pages/Appointments/components/SchedulingTimeZoneCallout";
import { getClinicTodayDate } from "@/pages/Appointments/schedulingTimeZone";
import {
  formatClinicDateTime,
  slotTimeRange,
} from "@/pages/Patient/appointmentUtils";
import publicFacilityApi from "@/types/facility/publicFacilityApi";
import PublicAppointmentApi from "@/types/scheduling/PublicAppointmentApi";
import { PublicAppointment } from "@/types/scheduling/schedule";
import scheduleApis from "@/types/scheduling/scheduleApi";

import { PatientSwitcherDrawer } from "@/pages/Patient/components/PatientSwitcherDrawer";

import { DateStrip } from "./DateStrip";
import { usePublicDaySlots } from "./usePublicDaySlots";

type Step = NonNullable<PublicBookingSearch["step"]>;

interface Props {
  facilityId: string;
  staffId: string;
  appointmentId?: string;
  search: PublicBookingSearch;
  /** Replaces the current history entry, so Back leaves the booking. */
  setSearch: (search: PublicBookingSearch) => void;
}

export function PublicBookingFlow({
  facilityId,
  staffId,
  appointmentId,
  search,
  setSearch,
}: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const patientContext = usePatientContext();
  const tokenData = patientContext?.tokenData;
  const token = tokenData?.token;
  const authHeaders = { Authorization: `Bearer ${token}` };

  const isReschedule = !!appointmentId;
  const isEditingTime = !!search.edit;
  const steps: Step[] =
    isReschedule || isEditingTime
      ? ["time", "confirm"]
      : ["time", "patient", "confirm"];
  const step: Step = search.step ?? "time";
  const stepIndex = Math.max(steps.indexOf(step), 0);
  // Picks are written to the URL only when moving between steps, so a reload keeps them.
  const [date, setDate] = useState(search.date);
  const [slotId, setSlotId] = useState(search.slotId);
  const [patientId, setPatientId] = useState(search.patientId);
  const selectedDate = date ? parseISO(date) : getClinicTodayDate();

  const { data: doctor } = useQuery({
    queryKey: ["user", facilityId, staffId],
    queryFn: query(
      scheduleApis.appointments.getPublicScheduleableFacilityUser,
      { pathParams: { facility_id: facilityId, user_id: staffId } },
    ),
  });
  const { data: facility } = useQuery({
    queryKey: ["facility", facilityId],
    queryFn: query(publicFacilityApi.getAny, {
      pathParams: { id: facilityId },
      silent: true,
    }),
  });
  const { data: appointments } = useQuery({
    queryKey: ["appointment", tokenData?.phoneNumber],
    queryFn: query(PublicAppointmentApi.getAppointments, {
      headers: authHeaders,
    }),
    enabled: isReschedule && !!token,
  });
  const appointment = appointments?.results.find(
    (item) => item.id === appointmentId,
  );

  const daySlots = usePublicDaySlots(
    { facilityId, staffId, token, excludeSlotId: appointment?.token_slot.id },
    selectedDate,
  );
  const selectedSlot = daySlots.data?.find((slot) => slot.id === slotId);

  const patients = patientContext?.patients ?? [];
  const patient = isReschedule
    ? appointment?.patient
    : patients.find((item) => item.id === patientId);
  const [note, setNote] = useState(search.reason ?? "");
  useEffect(() => {
    if (appointment?.note && !search.reason) setNote(appointment.note);
  }, [appointment?.note, search.reason]);

  const goToStep = (next: Step, edit?: boolean) =>
    setSearch({ ...search, step: next, date, slotId, patientId, edit });

  useEffect(() => {
    if (step !== "time" && daySlots.isSuccess && !selectedSlot) {
      setSlotId(undefined);
      setSearch({ ...search, step: "time", slotId: undefined });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, daySlots.isSuccess, selectedSlot, setSearch]);

  const defaultPatientId = patientContext?.selectedPatient?.id;
  useEffect(() => {
    if (step === "patient" && !patientId && defaultPatientId) {
      setPatientId(defaultPatientId);
    }
  }, [step, patientId, defaultPatientId]);

  const inConsultation = appointment?.status === "in_consultation";

  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const onBooked = (booked: PublicAppointment) => {
    queryClient.invalidateQueries({ queryKey: ["appointment"] });
    queryClient.invalidateQueries({ queryKey: ["public-slots"] });
    if (!isMounted.current) return;
    navigate({
      to: "/facility/$facilityId/appointments/$appointmentId/success",
      params: { facilityId, appointmentId: booked.id },
      replace: true,
    });
  };

  const { mutate: cancelOld } = useMutation({
    mutationFn: ({
      appointment,
      patient,
    }: {
      appointment: string;
      patient: string;
      booked: PublicAppointment;
    }) =>
      mutate(PublicAppointmentApi.cancelAppointment, {
        headers: authHeaders,
        silent: true,
      })({ appointment, patient }),
    onSuccess: (_, { booked }) => {
      toast.success(t("appointment_rescheduled"));
      onBooked(booked);
    },
    onError: (_, { booked }) => {
      toast.error(t("reschedule_old_appointment_not_cancelled"));
      onBooked(booked);
    },
  });

  const [isBooked, setIsBooked] = useState(false);
  const [isSwitcherOpen, setIsSwitcherOpen] = useState(false);

  const { mutate: book, isPending: isBooking } = useMutation({
    mutationFn: mutate(PublicAppointmentApi.createAppointment, {
      pathParams: { id: slotId ?? "" },
      headers: authHeaders,
    }),
    onSuccess: (booked: PublicAppointment) => {
      setIsBooked(true);
      if (isReschedule && appointment) {
        // Book first, then cancel, so a failed booking keeps the old appointment.
        cancelOld({
          appointment: appointment.id,
          patient: appointment.patient.id,
          booked,
        });
        return;
      }
      toast.success(t("appointment_created_success"));
      onBooked(booked);
    },
  });

  const slotsError =
    daySlots.isError && !daySlots.data ? (
      <EmptyState
        className="rounded-xl border border-dashed"
        icon={<CalendarX className="size-6 text-muted-foreground" />}
        title={t("could_not_load_time_slots")}
        action={
          <Button variant="outline" onClick={() => daySlots.refetch()}>
            {t("retry")}
          </Button>
        }
      />
    ) : null;

  const canContinue =
    step === "time"
      ? !!selectedSlot
      : step === "patient"
        ? !!patient
        : !!selectedSlot &&
          !!patient &&
          !isBooking &&
          !isBooked &&
          !inConsultation;

  const changeTime = () => goToStep("time", true);

  const onPrimary = () => {
    if (step !== "confirm") {
      goToStep(steps[stepIndex + 1]);
      return;
    }
    if (!patient) return;
    book({ patient: patient.id, note });
  };

  const onBack = () => {
    if (isEditingTime) {
      // Cancels the change: Confirm keeps the time it had.
      setDate(search.date);
      setSlotId(search.slotId);
      setSearch({ ...search, step: "confirm", edit: undefined });
    } else if (stepIndex > 0) {
      goToStep(steps[stepIndex - 1]);
    } else {
      goBack(`/facility/${facilityId}`);
    }
  };

  const slotLabel = selectedSlot
    ? `${formatClinicDateTime(selectedSlot.start_datetime, "EEE, d MMM")} · ${formatClinicDateTime(
        selectedSlot.start_datetime,
        "hh:mm a",
      )}`
    : undefined;

  return (
    <div className="flex min-h-dvh flex-col bg-muted/20">
      <div className="container mx-auto max-w-3xl flex-1 space-y-5 px-4 pt-6 pb-32">
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft />
            {t("back")}
          </Button>
          <LoginHeader />
        </div>

        <div className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-xs">
          <div className="size-12 shrink-0">
            {doctor ? (
              <Avatar
                imageUrl={doctor.profile_picture_url}
                name={formatName(doctor, true)}
                className="rounded-lg after:rounded-lg"
              />
            ) : (
              <Skeleton className="size-12 rounded-lg" />
            )}
          </div>
          <div className="min-w-0">
            <div className="truncate font-semibold">
              {doctor ? formatName(doctor) : <Skeleton className="h-5 w-40" />}
            </div>
            <p className="truncate text-sm text-muted-foreground">
              {facility?.name}
            </p>
          </div>
        </div>

        <Stepper
          steps={steps.map((id) => t(`booking_step_${id}`))}
          current={stepIndex}
        />

        <section className="rounded-2xl border bg-card p-4 shadow-xs sm:p-6">
          {step === "time" && (
            <div className="space-y-5">
              <h1 className="text-lg font-semibold">
                {isReschedule
                  ? t("choose_a_new_time")
                  : t("choose_a_date_and_time")}
              </h1>
              <SchedulingTimeZoneCallout />
              <DateStrip
                facilityId={facilityId}
                staffId={staffId}
                token={token}
                excludeSlotId={appointment?.token_slot.id}
                selectedDate={selectedDate}
                autoPickFirstOpen={!date}
                onSelect={(day) => {
                  setDate(dateQueryString(day));
                  setSlotId(undefined);
                }}
              />
              {slotsError ?? (
                <AppointmentSlotList
                  slots={daySlots.data}
                  isFetching={daySlots.isFetching}
                  selectedDate={selectedDate}
                  selectedSlotId={slotId}
                  onSlotSelect={setSlotId}
                  autoSelectFirst={false}
                  showDateHeader={false}
                  slotGridClassName="grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-5 xl:grid-cols-5 2xl:grid-cols-5"
                />
              )}
            </div>
          )}

          {step === "patient" && (
            <div className="space-y-4">
              <h1 className="text-lg font-semibold">
                {t("who_is_this_appointment_for")}
              </h1>
              {patients.length ? (
                <RadioGroup
                  aria-label={t("who_is_this_appointment_for")}
                  className="sm:grid-cols-2"
                  value={patientId ?? ""}
                  onValueChange={setPatientId}
                >
                  {patients.map((item) => {
                    const selected = item.id === patientId;
                    return (
                      <Radio.Root
                        key={item.id}
                        value={item.id}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-xl border p-4 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          selected
                            ? "border-primary bg-primary-50/60 ring-1 ring-primary"
                            : "bg-card hover:border-gray-300",
                        )}
                      >
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                          <UserRound className="size-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">
                            {item.name}
                          </span>
                          <span className="block text-sm text-muted-foreground">
                            <PatientAge patient={item} />,{" "}
                            {t(`GENDER__${item.gender}`)}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "flex size-5 shrink-0 items-center justify-center rounded-full border",
                            selected &&
                              "border-primary bg-primary text-primary-foreground",
                          )}
                        >
                          {selected && <Check className="size-3.5" />}
                        </span>
                      </Radio.Root>
                    );
                  })}
                </RadioGroup>
              ) : (
                <EmptyState
                  className="rounded-xl border border-dashed"
                  icon={<UserRound className="size-6 text-muted-foreground" />}
                  title={t("no_patients_found_phone_number")}
                />
              )}
              <ButtonLink
                variant="outline"
                className="w-full sm:w-auto"
                to="/facility/$facilityId/appointments/$staffId/patient-registration"
                params={{ facilityId, staffId }}
                search={{ slotId, date, reason: note || undefined }}
                replace
              >
                <UserPlus />
                {t("add_new_patient")}
              </ButtonLink>
            </div>
          )}

          {step === "confirm" && (
            <div className="space-y-5">
              <h1 className="text-lg font-semibold">
                {t("review_and_confirm")}
              </h1>
              {slotsError}
              <dl className="divide-y rounded-xl border">
                <SummaryRow
                  icon={<CalendarDays />}
                  label={t("date")}
                  onChange={changeTime}
                >
                  {selectedSlot &&
                    formatClinicDateTime(
                      selectedSlot.start_datetime,
                      "EEEE, d MMMM yyyy",
                    )}
                </SummaryRow>
                <SummaryRow
                  icon={<Clock />}
                  label={t("time")}
                  onChange={changeTime}
                >
                  {selectedSlot && slotTimeRange(selectedSlot)}
                </SummaryRow>
                <SummaryRow
                  icon={<UserRound />}
                  label={t("patient")}
                  onChange={
                    isReschedule ? undefined : () => setIsSwitcherOpen(true)
                  }
                >
                  {patient?.name}
                </SummaryRow>
                <SummaryRow icon={<Building2 />} label={t("facility")}>
                  {facility?.name}
                </SummaryRow>
              </dl>
              {!isReschedule && (
                <PatientSwitcherDrawer
                  open={isSwitcherOpen}
                  onOpenChange={setIsSwitcherOpen}
                  title={t("who_is_this_appointment_for")}
                  description={null}
                  patients={patients}
                  selectedId={patientId}
                  onSelect={(item) => {
                    setPatientId(item.id);
                    setSearch({ ...search, patientId: item.id });
                  }}
                  addAction={
                    <ButtonLink
                      variant="outline"
                      className="h-auto w-full rounded-2xl border-dashed p-3.5 font-semibold text-primary-700 hover:border-primary-700 hover:bg-primary-50"
                      to="/facility/$facilityId/appointments/$staffId/patient-registration"
                      params={{ facilityId, staffId }}
                      search={{ slotId, date, reason: note || undefined }}
                      replace
                    >
                      <UserPlus />
                      {t("add_new_patient")}
                    </ButtonLink>
                  }
                />
              )}
              <div className="space-y-2">
                <label htmlFor="booking-note" className="text-sm font-medium">
                  {t("note_for_the_doctor")}{" "}
                  <span className="font-normal text-muted-foreground">
                    ({t("optional")})
                  </span>
                </label>
                <Textarea
                  id="booking-note"
                  placeholder={t("note_for_the_doctor_placeholder")}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-card/95 shadow-[0_-4px_12px_-6px_rgb(0_0_0/0.08)] backdrop-blur">
        <div className="container mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0 text-sm">
            {slotLabel ? (
              <>
                <p className="truncate font-semibold">{slotLabel}</p>
                {patient && (
                  <p className="truncate text-muted-foreground">
                    {patient.name}
                  </p>
                )}
              </>
            ) : (
              <p className="text-muted-foreground">{t("pick_a_time_slot")}</p>
            )}
          </div>
          <Button
            variant="primary"
            size="lg"
            disabled={!canContinue}
            onClick={onPrimary}
            className="shrink-0"
          >
            {step === "confirm"
              ? isReschedule
                ? t("reschedule_appointment")
                : t("book_appointment")
              : t("continue")}
            {step !== "confirm" && <ArrowRight />}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-2">
      {steps.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={label}
            aria-current={active ? "step" : undefined}
            className="flex flex-1 items-center gap-2"
          >
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                done && "border-primary bg-primary text-primary-foreground",
                active && "border-primary text-primary",
                !done && !active && "text-muted-foreground",
              )}
            >
              {done ? <Check className="size-4" /> : index + 1}
            </span>
            <span
              className={cn(
                "truncate text-sm",
                active ? "font-semibold" : "text-muted-foreground",
              )}
            >
              {label}
            </span>
            {index < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  "h-px min-w-4 flex-1",
                  done ? "bg-primary" : "bg-border",
                )}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function SummaryRow({
  icon,
  label,
  children,
  onChange,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  onChange?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="truncate text-sm font-medium">{children || "—"}</dd>
      </div>
      {onChange && (
        <Button
          variant="ghost"
          size="sm"
          className="text-primary hover:text-primary"
          onClick={onChange}
        >
          {t("change")}
        </Button>
      )}
    </div>
  );
}
