import { useQueries, useQuery } from "@tanstack/react-query";
import { isAfter } from "date-fns";

import query from "@/Utils/request/query";
import { dateQueryString } from "@/Utils/utils";
import PublicAppointmentApi from "@/types/scheduling/PublicAppointmentApi";
import {
  SchedulableResourceType,
  TokenSlot,
} from "@/types/scheduling/schedule";

interface DaySlotsOptions {
  facilityId: string;
  staffId: string;
  token: string | undefined;
  excludeSlotId?: string;
}

function daySlotsQuery(
  { facilityId, staffId, token }: DaySlotsOptions,
  day: Date,
) {
  const dayString = dateQueryString(day);
  return {
    queryKey: ["public-slots", facilityId, staffId, dayString],
    queryFn: query(PublicAppointmentApi.getSlotsForDay, {
      body: {
        facility: facilityId,
        resource_type: SchedulableResourceType.Practitioner,
        resource_id: staffId,
        day: dayString,
      },
      headers: { Authorization: `Bearer ${token}` },
      silent: true,
    }),
    enabled: !!token,
    staleTime: 60_000,
  };
}

function bookable(slots: TokenSlot[], excludeSlotId?: string) {
  const now = new Date();
  return slots.filter(
    (slot) => isAfter(slot.start_datetime, now) && slot.id !== excludeSlotId,
  );
}

export function freePlaces(slots: TokenSlot[]) {
  return slots.reduce(
    (total, slot) =>
      total + Math.max(slot.availability.tokens_per_slot - slot.allocated, 0),
    0,
  );
}

export function usePublicDaySlots(options: DaySlotsOptions, day: Date) {
  return useQuery({
    ...daySlotsQuery(options, day),
    select: (data: { results: TokenSlot[] }) =>
      bookable(data.results, options.excludeSlotId),
  });
}

export function usePublicSlotsForDays(options: DaySlotsOptions, days: Date[]) {
  return useQueries({
    queries: days.map((day) => ({
      ...daySlotsQuery(options, day),
      select: (data: { results: TokenSlot[] }) =>
        bookable(data.results, options.excludeSlotId),
    })),
  });
}
