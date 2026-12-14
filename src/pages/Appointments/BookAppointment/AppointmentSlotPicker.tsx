import {
  Appointment,
  GetSlotsForDayResponse,
  SchedulableResourceType,
  TokenSlot,
} from "@/types/scheduling/schedule";
import { format, isWithinInterval } from "date-fns";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import RadioInput from "@/components/ui/RadioInput";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getAppointmentsSchedulingTimeZone } from "@/pages/Appointments/schedulingTimeZone";
import {
  getUniqueSchedulesFromSlots,
  groupSlotsByAvailability,
} from "@/pages/Appointments/utils";
import scheduleApi from "@/types/scheduling/scheduleApi";
import query from "@/Utils/request/query";
import { dateQueryString, formatDateTimeInZone } from "@/Utils/utils";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck } from "lucide-react";
import { useTranslation } from "react-i18next";

interface AppointmentSlotPickerProps {
  facilityId: string;
  resourceId?: string;
  onSlotSelect: (slotId: string | undefined) => void;
  selectedSlotId?: string;
  onSlotDetailsChange?: (slot: TokenSlot) => void;
  currentAppointment?: Appointment;
  selectedDate: Date;
  resourceType: SchedulableResourceType;
}

export function AppointmentSlotPicker({
  facilityId,
  resourceId,
  onSlotSelect,
  selectedSlotId,
  onSlotDetailsChange,
  currentAppointment,
  selectedDate,
  resourceType,
}: AppointmentSlotPickerProps) {
  const slotsQuery = useQuery({
    queryKey: ["slots", facilityId, resourceId, dateQueryString(selectedDate)],
    queryFn: query(scheduleApi.slots.getSlotsForDay, {
      pathParams: { facilityId },
      body: {
        resource_type: resourceType,
        resource_id: resourceId ?? "",
        day: dateQueryString(selectedDate),
      },
    }),
    enabled: !!resourceId && !!selectedDate,
    select: (data: GetSlotsForDayResponse) => {
      if (currentAppointment) {
        return data.results.filter(
          (slot) => slot.id !== currentAppointment.token_slot.id,
        );
      }
      return data.results;
    },
  });

  // Update slot details when a slot is selected
  const handleSlotSelect = useCallback(
    (slotId: string | undefined) => {
      onSlotSelect(slotId);
      if (slotId && onSlotDetailsChange) {
        const allSlots = slotsQuery.data || [];
        const selectedSlot = allSlots.find((slot) => slot.id === slotId);

        if (selectedSlot) {
          onSlotDetailsChange(selectedSlot);
        }
      }
    },
    [onSlotSelect, onSlotDetailsChange, slotsQuery.data],
  );

  return (
    <AppointmentSlotList
      slots={slotsQuery.data}
      isFetching={slotsQuery.isFetching}
      selectedDate={selectedDate}
      selectedSlotId={selectedSlotId}
      onSlotSelect={handleSlotSelect}
      disabled={!resourceId}
    />
  );
}

interface AppointmentSlotListProps {
  slots: TokenSlot[] | undefined;
  isFetching: boolean;
  selectedDate: Date;
  selectedSlotId?: string;
  /** Must be stable (memoized): it pre-selects the first slot on change. */
  onSlotSelect: (slotId: string | undefined) => void;
  disabled?: boolean;
  autoSelectFirst?: boolean;
  showDateHeader?: boolean;
  slotGridClassName?: string;
}

export function AppointmentSlotList({
  slots,
  isFetching,
  selectedDate,
  selectedSlotId,
  onSlotSelect,
  disabled,
  autoSelectFirst = true,
  showDateHeader = true,
  slotGridClassName,
}: AppointmentSlotListProps) {
  const { t } = useTranslation();

  const { slotGroups, availableSlots, uniqueSchedules } = useMemo(() => {
    const allSlots = slots || [];
    const uniqueSchedules = getUniqueSchedulesFromSlots(allSlots);
    const slotGroups = groupSlotsByAvailability(allSlots);
    const availableSlots = slotGroups.flatMap((group) => group.slots);
    return { slotGroups, availableSlots, uniqueSchedules };
  }, [slots]);

  // State for selected schedule filter
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(
    null,
  );

  const scheduleOfSlot = (slotId: string | undefined) =>
    slots?.find((slot) => slot.id === slotId)?.availability.schedule.id;

  // Show the schedule of the selected slot, else the first one
  useEffect(() => {
    setSelectedScheduleId(
      scheduleOfSlot(selectedSlotId) ?? uniqueSchedules[0]?.id ?? null,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniqueSchedules]);

  const changeSchedule = (scheduleId: string) => {
    setSelectedScheduleId(scheduleId);
    if (selectedSlotId && scheduleOfSlot(selectedSlotId) !== scheduleId) {
      onSlotSelect(undefined);
    }
  };

  // Filter slots based on selected schedule
  const filteredSlotGroups = useMemo(() => {
    if (!selectedScheduleId) return slotGroups;
    return slotGroups
      .map((group) => ({
        ...group,
        slots: group.slots.filter(
          (slot) =>
            slots?.find((s) => s.id === slot.id)?.availability.schedule.id ===
            selectedScheduleId,
        ),
      }))
      .filter((group) => group.slots.length > 0);
  }, [slotGroups, selectedScheduleId, slots]);

  const filteredAvailableSlots = useMemo(() => {
    return filteredSlotGroups.flatMap((group) => group.slots);
  }, [filteredSlotGroups]);

  // Pre-select the first slot for current date if there are any slots available
  // Also triggers when selected schedule changes
  useEffect(() => {
    if (!autoSelectFirst) return;
    onSlotSelect(filteredAvailableSlots?.[0]?.id);
  }, [autoSelectFirst, filteredAvailableSlots, onSlotSelect]);

  return (
    <div
      className={cn(
        "sm:flex flex-col gap-3 w-full overflow-y-auto",
        disabled && "opacity-50 pointer-events-none",
      )}
    >
      {showDateHeader && (
        <>
          <div className="hidden sm:flex sm:justify-between items-center lg:flex-col xl:flex-row lg:gap-1 xl:justify-between">
            <span className="font-semibold text-gray-950 text-base">
              {format(selectedDate, "MMMM d yyyy")}
            </span>
            {!!slots?.length && (
              <span className="text-sm font-medium text-gray-700">
                {availableSlots.length} {t("available_time_slots")}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-2 sm:hidden">
            <span className="font-semibold text-lg text-gray-950 mb-2">
              {format(selectedDate, "MMMM d yyyy")}
            </span>
            <div className="mb-2">
              {!!slots?.length && (
                <span className="text-sm font-medium text-gray-700">
                  {slots?.length} {t("available_time_slots")}
                </span>
              )}
            </div>
          </div>
          <div className="border-b border-gray-200 w-full" />
        </>
      )}
      {/* Schedule Filter */}
      {uniqueSchedules.length > 1 && (
        <RadioInput
          options={uniqueSchedules.map((schedule) => ({
            label: schedule.name,
            value: schedule.id,
          }))}
          value={selectedScheduleId ?? ""}
          onValueChange={changeSchedule}
          required
        />
      )}
      {isFetching ? (
        <div className="flex flex-wrap gap-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-10 w-20" />
          ))}
        </div>
      ) : (
        <div>
          {slots == null && (
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-3">
                <div className="w-32 h-4 bg-gray-50 rounded" />
                <div className="grid grid-cols-4 gap-2">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-12 bg-gray-50 rounded flex text-gray-400 items-center justify-center"
                    >
                      --:--
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-3">
                <div className="w-32 h-4 bg-gray-50 rounded" />
                <div className="grid grid-cols-4 gap-4">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-12 bg-gray-50 rounded flex text-gray-400 items-center justify-center"
                    >
                      --:--
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {slots?.length === 0 && (
            <div className="flex items-center justify-center py-32 border-2 border-gray-200 border-dashed rounded-lg text-center">
              <p className="text-gray-400">
                {t("no_slots_available_for_this_date")}
              </p>
            </div>
          )}
          {!!slots?.length &&
            filteredSlotGroups.map(({ availability, slots }) => (
              <div key={availability.name} className="flex flex-col">
                <div className="flex flex-row gap-2 items-center mb-2 mt-2 sm:mt-0">
                  <ClipboardCheck size={16} />
                  <span className="text-sm font-medium text-gray-700">
                    {availability.name}
                  </span>
                </div>
                <div
                  className={cn(
                    "grid grid-cols-2 md:grid-cols-4 lg:grid-cols-1 xl:grid-cols-3 2xl:grid-cols-5 gap-2",
                    slotGridClassName,
                  )}
                >
                  {slots.map((slot) => (
                    <TokenSlotButton
                      key={slot.id}
                      slot={slot}
                      availability={availability}
                      selectedSlotId={selectedSlotId}
                      onClick={() => {
                        onSlotSelect(
                          selectedSlotId === slot.id ? undefined : slot.id,
                        );
                      }}
                    />
                  ))}
                </div>
                <Separator className="my-6" />
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

export const TokenSlotButton = ({
  slot,
  availability,
  selectedSlotId,
  onClick,
  className,
}: {
  slot: Omit<TokenSlot, "availability">;
  availability: TokenSlot["availability"];
  selectedSlotId: string | undefined;
  onClick: () => void;
  className?: string;
}) => {
  const { t } = useTranslation();

  const percentage = slot.allocated / availability.tokens_per_slot;

  const isOngoingSlot = isWithinInterval(new Date(), {
    start: slot.start_datetime,
    end: slot.end_datetime,
  });

  return (
    <Button
      key={slot.id}
      size="lg"
      type="button"
      variant={selectedSlotId === slot.id ? "primary" : "outline"}
      aria-pressed={selectedSlotId === slot.id}
      onClick={onClick}
      disabled={slot.allocated === availability.tokens_per_slot}
      className={cn(
        "flex flex-col items-center group gap-0 w- relative",
        className,
      )}
    >
      <span className="font-semibold">
        {formatDateTimeInZone(
          slot.start_datetime,
          getAppointmentsSchedulingTimeZone(),
          "HH:mm",
        )}
      </span>
      <span
        className={cn(
          "text-xs group-hover:text-inherit",
          percentage >= 1
            ? "text-gray-400"
            : percentage >= 0.8
              ? "text-red-600"
              : percentage >= 0.6
                ? "text-yellow-600"
                : "text-green-600",
          selectedSlotId === slot.id && "text-white",
        )}
      >
        {isOngoingSlot ? (
          <>
            {t("live")} •{" "}
            {t("tokens_left", {
              count: availability.tokens_per_slot - slot.allocated,
            })}
          </>
        ) : (
          t("tokens_left", {
            count: availability.tokens_per_slot - slot.allocated,
          })
        )}
      </span>
    </Button>
  );
};
