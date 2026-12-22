import { addMinutes, differenceInMinutes, format, parse } from "date-fns";

import {
  clinicCalendarYmd,
  getSchedulingTimeZoneSuffix,
} from "@/pages/Appointments/schedulingTimeZone";
import {
  AvailabilityDateTime,
  AvailabilitySlotType,
  ScheduleAvailability,
  ScheduleException,
} from "@/types/scheduling/schedule";
import { Time } from "@/Utils/types";
import { formatTimeShort } from "@/Utils/utils";

// Dummy day for clock-time maths. Fixed, so results never depend on today.
const CLOCK_REFERENCE = new Date(2000, 0, 1);

export const isDateInRange = (
  date: Date,
  startDate: string,
  endDate: string,
  timeZone?: string,
) => {
  const day = format(date, "yyyy-MM-dd");
  const start = timeZone
    ? clinicCalendarYmd(startDate, timeZone)
    : clinicCalendarYmd(startDate);
  const end = timeZone
    ? clinicCalendarYmd(endDate, timeZone)
    : clinicCalendarYmd(endDate);
  return day >= start && day <= end;
};

export function getDurationInMinutes(startTime: Time, endTime: Time) {
  const start = new Date(`1970-01-01T${startTime}`);
  const end = new Date(`1970-01-01T${endTime}`);

  if (
    start.toString() === "Invalid Date" ||
    end.toString() === "Invalid Date"
  ) {
    return null;
  }

  return (end.getTime() - start.getTime()) / (1000 * 60);
}

type VirtualSlot = {
  start_time: Time;
  end_time: Time;
  isAvailable: boolean;
  exceptions: ScheduleException[];
};

export function computeAppointmentSlots(
  availability: ScheduleAvailability & {
    slot_type: AvailabilitySlotType.Appointment;
  },
  exceptions: ScheduleException[],
) {
  const startTime = parse(
    availability.availability[0].start_time,
    "HH:mm:ss",
    CLOCK_REFERENCE,
  );
  const endTime = parse(
    availability.availability[0].end_time,
    "HH:mm:ss",
    CLOCK_REFERENCE,
  );
  const slotSizeInMinutes = availability.slot_size_in_minutes;
  const slots: VirtualSlot[] = [];

  let time = startTime;
  while (time < endTime) {
    const slotEndTime = addMinutes(time, slotSizeInMinutes);

    let conflicting = false;
    for (const exception of exceptions) {
      const exceptionStartTime = parse(
        exception.start_time,
        "HH:mm:ss",
        CLOCK_REFERENCE,
      );
      const exceptionEndTime = parse(
        exception.end_time,
        "HH:mm:ss",
        CLOCK_REFERENCE,
      );

      if (exceptionStartTime < slotEndTime && exceptionEndTime > time) {
        conflicting = true;
        break;
      }
    }

    if (!conflicting) {
      slots.push({
        start_time: format(time, "HH:mm") as Time,
        end_time: format(slotEndTime, "HH:mm") as Time,
        isAvailable: true,
        exceptions: [],
      });
    }

    time = slotEndTime;
  }

  return slots;
}

export function getSlotsPerSession(
  startTime: Time,
  endTime: Time,
  slotSizeInMinutes: number,
) {
  const duration = getDurationInMinutes(startTime, endTime);
  if (!duration) return null;
  const result = Math.floor(duration / slotSizeInMinutes);
  return result < 0 ? null : result;
}

export function getTokenDuration(
  slotSizeInMinutes: number,
  tokensPerSlot: number,
) {
  return slotSizeInMinutes / tokensPerSlot;
}

export const getDaysOfWeekFromAvailabilities = (
  availabilities: ScheduleAvailability[],
) => {
  return [
    ...new Set(
      availabilities.flatMap(({ availability }) => {
        return availability.map(({ day_of_week }) => day_of_week);
      }),
    ),
  ];
};

export const filterAvailabilitiesByDayOfWeek = (
  availabilities: ScheduleAvailability[],
  date?: Date,
) => {
  // Doing this weird things because backend uses python's 0-6.
  // TODO: change to strings at seriazlier level...? or bitwise operations?
  const dayOfWeek = ((date ?? new Date()).getDay() + 6) % 7;

  return availabilities.filter(({ availability }) =>
    availability.some((a) => a.day_of_week === dayOfWeek),
  );
};

export const calculateSlotDuration = (
  startTime: Time,
  endTime: Time,
  numOfSlots: number = 1,
) => {
  const start = parse(startTime, "HH:mm", CLOCK_REFERENCE);
  const end = parse(endTime, "HH:mm", CLOCK_REFERENCE);
  const result = differenceInMinutes(end, start) / numOfSlots;
  return +result.toFixed(2);
};

// TODO: remove this in favour of supporting flexible day of week availability
export const formatAvailabilityTime = (
  availability: AvailabilityDateTime[],
  { showTimeZone = true }: { showTimeZone?: boolean } = {},
) => {
  const startTime = availability[0].start_time;
  const endTime = availability[0].end_time;
  const suffix = showTimeZone ? getSchedulingTimeZoneSuffix() : "";
  return `${formatTimeShort(startTime)} - ${formatTimeShort(endTime)}${suffix}`;
};
