import { startOfDay } from "date-fns";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { EARLIEST_DATE } from "@/components/ui/date-input-parser";
import {
  CALENDAR_DAYS_PROPS,
  DatePickerCalendar,
  DatePickerFooter,
  useCalendarNavigation,
  useDateLabel,
} from "@/components/ui/date-picker-parts";
import FilterHeader from "@/components/ui/multi-filter/filterHeader";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/**
 * One date, picked on a calendar: the mobile "Other date" view, built from
 * DateRangePicker's shared parts. The date sits on top as a toggle (no typed
 * input, so the keyboard never covers the calendar), then month and year
 * jumps, Today, and a sticky summary with Apply. Dates after `maxDate` are
 * blocked.
 */
export function OnsetDatePanel({
  title,
  value,
  maxDate,
  onApply,
  onBack,
  onClose,
}: {
  title: string;
  value?: Date;
  maxDate: Date;
  onApply: (date: Date) => void;
  onBack: () => void;
  /** A close button at the end of the header, to leave the drawer. */
  onClose?: () => void;
}) {
  const { t } = useTranslation();
  const formatDate = useDateLabel();
  const today = startOfDay(new Date());
  const [date, setDate] = useState(value && startOfDay(value));
  const nav = useCalendarNavigation({
    initial: date ?? today,
    min: EARLIEST_DATE,
    max: maxDate,
  });
  const longDate = (target: Date) => formatDate(target, { weekday: true });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <FilterHeader label={title} onBack={onBack} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="px-3 pt-3">
          {/* Tapping the date brings its month back into view. */}
          <ToggleGroup
            variant="outline"
            spacing={1}
            className="w-full"
            value={["onset"]}
            onValueChange={() => date && nav.showDate(date)}
          >
            <ToggleGroupItem
              value="onset"
              aria-label={`${title}: ${date ? longDate(date) : t("pick_a_date")}`}
              className="h-auto min-w-0 flex-1 flex-col items-start gap-0 px-3 py-2 text-left data-pressed:border-primary data-pressed:bg-primary/5"
            >
              <span className="text-xs text-muted-foreground">{title}</span>
              <span className="text-base font-medium">
                {date ? longDate(date) : t("pick_a_date")}
              </span>
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <DatePickerCalendar nav={nav} markedDates={[date]}>
          <Calendar
            mode="single"
            month={nav.month}
            onMonthChange={nav.setMonth}
            selected={date}
            onSelect={(next) => {
              if (!next) return;
              setDate(startOfDay(next));
              // A tapped outside day brings its month into view.
              nav.showDate(next);
            }}
            disabled={[{ before: EARLIEST_DATE }, { after: maxDate }]}
            startMonth={EARLIEST_DATE}
            endMonth={maxDate}
            {...CALENDAR_DAYS_PROPS}
          />
        </DatePickerCalendar>
      </div>
      <DatePickerFooter
        className="pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        summary={
          <span className="text-sm">
            {date ? longDate(date) : t("pick_a_date")}
          </span>
        }
      >
        <Button
          type="button"
          variant="primary"
          disabled={!date}
          onClick={() => date && onApply(date)}
        >
          {t("apply")}
        </Button>
      </DatePickerFooter>
    </div>
  );
}
