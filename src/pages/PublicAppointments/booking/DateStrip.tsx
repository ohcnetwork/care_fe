import {
  addDays,
  format,
  isBefore,
  isSameDay,
  max,
  startOfDay,
} from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";

import { getClinicTodayDate } from "@/pages/Appointments/schedulingTimeZone";

import { freePlaces, usePublicSlotsForDays } from "./usePublicDaySlots";

const DAYS_SHOWN = 14;

interface DateStripProps {
  facilityId: string;
  staffId: string;
  token: string | undefined;
  excludeSlotId?: string;
  selectedDate: Date;
  onSelect: (date: Date) => void;
  autoPickFirstOpen?: boolean;
}

export function DateStrip({
  facilityId,
  staffId,
  token,
  excludeSlotId,
  selectedDate,
  onSelect,
  autoPickFirstOpen,
}: DateStripProps) {
  const { t } = useTranslation();
  const today = getClinicTodayDate();
  const [windowStart, setWindowStart] = useState(() =>
    isBefore(startOfDay(selectedDate), addDays(today, DAYS_SHOWN))
      ? today
      : startOfDay(selectedDate),
  );
  const [calendarOpen, setCalendarOpen] = useState(false);
  const selectedRef = useRef<HTMLButtonElement>(null);

  const days = Array.from({ length: DAYS_SHOWN }, (_, i) =>
    addDays(windowStart, i),
  );
  const dayQueries = usePublicSlotsForDays(
    { facilityId, staffId, token, excludeSlotId },
    days,
  );

  const allLoaded = dayQueries.every((dayQuery) => !dayQuery.isLoading);
  const failedDays = dayQueries.filter((dayQuery) => dayQuery.isError);
  useEffect(() => {
    if (!autoPickFirstOpen || !allLoaded) return;
    const firstOpen = days.find((_, index) => {
      const slots = dayQueries[index]?.data;
      return !!slots && freePlaces(slots) > 0;
    });
    if (firstOpen && !isSameDay(firstOpen, selectedDate)) onSelect(firstOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPickFirstOpen, allLoaded]);

  // Scrolls only the strip, never the page.
  const listRef = useRef<HTMLDivElement>(null);
  const selectedKey = format(selectedDate, "yyyy-MM-dd");
  useEffect(() => {
    const list = listRef.current;
    const chip = selectedRef.current;
    if (!list || !chip) return;
    list.scrollTo({
      left: chip.offsetLeft - list.clientWidth / 2 + chip.clientWidth / 2,
      behavior: "smooth",
    });
  }, [selectedKey]);

  const moveWindow = (by: number) => {
    const next = max([today, addDays(windowStart, by)]);
    setWindowStart(next);
    onSelect(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="whitespace-nowrap text-sm font-semibold">
          {format(days[0], "MMMM yyyy")}
        </h3>
        <div className="flex items-center gap-1">
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" aria-label={t("pick_a_date")}>
                <CalendarDays />
                <span className="max-sm:hidden">{t("pick_a_date")}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-0">
              <Calendar
                mode="single"
                defaultMonth={selectedDate}
                selected={selectedDate}
                disabled={(date) => isBefore(date, today)}
                onSelect={(date) => {
                  if (!date) return;
                  setWindowStart(startOfDay(date));
                  onSelect(date);
                  setCalendarOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={t("previous_week")}
            disabled={!isBefore(today, windowStart)}
            onClick={() => moveWindow(-7)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={t("next_week")}
            onClick={() => moveWindow(7)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>

      <div
        ref={listRef}
        role="listbox"
        aria-label={t("choose_a_date")}
        className="relative -mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {days.map((day, index) => {
          const slots = dayQueries[index]?.data;
          const isLoading = dayQueries[index]?.isLoading;
          const free = slots ? freePlaces(slots) : 0;
          const isSelected = isSameDay(day, selectedDate);
          const isOpen = free > 0;

          return (
            <button
              key={day.toISOString()}
              ref={isSelected ? selectedRef : undefined}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => onSelect(day)}
              className={cn(
                "flex w-16 shrink-0 snap-start flex-col items-center gap-0.5 rounded-xl border py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isSelected
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : isOpen
                    ? "bg-card hover:border-gray-300 hover:bg-muted/40"
                    : "bg-muted/40 text-muted-foreground",
              )}
            >
              <span className="text-[11px] font-medium uppercase tracking-wide opacity-80">
                {format(day, "EEE")}
              </span>
              <span className="text-lg font-bold leading-tight tabular-nums">
                {format(day, "d")}
              </span>
              {isLoading ? (
                <Skeleton className="mt-0.5 h-3 w-8" />
              ) : (
                <span
                  className={cn(
                    "text-[11px] font-medium",
                    !isSelected && isOpen && "text-primary-700",
                  )}
                >
                  {!slots?.length
                    ? "—"
                    : isOpen
                      ? t("free_count", { count: free })
                      : t("full")}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {failedDays.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          {t("could_not_load_some_dates")}
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0"
            onClick={() => failedDays.forEach((dayQuery) => dayQuery.refetch())}
          >
            {t("retry")}
          </Button>
        </p>
      )}
    </div>
  );
}
