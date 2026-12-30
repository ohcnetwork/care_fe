/**
 * The parts DateRangePicker and DatePickerSingle share: the field trigger,
 * the popover's size, the calendar with its month and year views and their
 * navigation, the sticky footer, and date labels.
 */
import { addMonths, isSameMonth, startOfDay, startOfMonth } from "date-fns";
import {
  CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  type AriaAttributes,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { EARLIEST_DATE } from "@/components/ui/date-input-parser";
import { PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const YEARS_PER_PAGE = 12;

/** The picker popover: as wide as the range picker, within the viewport. */
export const DATE_PICKER_POPOVER_CLASS =
  "max-h-(--available-height) w-80 max-w-[calc(100vw-1rem)] gap-0 overflow-y-auto p-0";

/** A day the picker shows without having picked it yet. */
export const PREVIEW_DAY_CLASS = "bg-primary/10";

/** Props for `<Calendar>` in the days view, below the shared navigation. */
export const CALENDAR_DAYS_PROPS = {
  numberOfMonths: 1,
  fixedWeeks: true,
  hideNavigation: true,
  showYearSwitcher: false,
  monthCaptionClassName: "hidden",
  monthGridClassName: "mt-0",
  weekClassName: "mt-0",
  weekdaysClassName: "h-8 items-center",
  className: "w-full px-3 pt-0 pb-2 [--cell-size:--spacing(10)]",
  // Outlined, as the month view marks the current month; the calendar's
  // muted fill alone reads like hover.
  todayClassName:
    "[&>button]:font-semibold [&>button]:ring-1 [&>button]:ring-primary [&>button]:ring-inset [&:not([data-selected])>button]:bg-transparent [&:not([data-selected])>button]:text-primary",
} as const;

/** "4 Dec 2026" in the user's language; `weekday` adds "Fri,". */
export function useDateLabel() {
  const { i18n } = useTranslation();
  return (date: Date, { year = true, weekday = false } = {}) =>
    new Intl.DateTimeFormat(i18n.language, {
      ...(weekday ? { weekday: "short" } : {}),
      day: "numeric",
      month: "short",
      ...(year ? { year: "numeric" } : {}),
    }).format(date);
}

/** A picker's field: a calendar icon and the value, or the placeholder. */
export function DatePickerTrigger({
  label,
  empty,
  id,
  disabled,
  className,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
}: {
  label: string;
  empty: boolean;
  id?: string;
  disabled?: boolean;
  className?: string;
  /** The field's label; the value is appended to it. */
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: AriaAttributes["aria-invalid"];
}) {
  const valueId = useId();
  return (
    <PopoverTrigger
      appearance="field"
      id={id}
      disabled={disabled}
      aria-labelledby={labelledBy && `${labelledBy} ${valueId}`}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      className={cn(
        "max-w-full justify-start font-normal",
        empty && "text-placeholder-foreground",
        className,
      )}
    >
      <CalendarIcon aria-hidden="true" className="size-4 shrink-0" />
      <span id={valueId} className="truncate">
        {label}
      </span>
    </PopoverTrigger>
  );
}

export type CalendarView = "days" | "years" | "months";

/** The month on show, and the year and month views, kept within `min`–`max`. */
export function useCalendarNavigation({
  initial,
  min,
  max,
}: {
  initial: Date;
  min?: Date;
  max?: Date;
}) {
  const firstMonth = startOfMonth(min ?? EARLIEST_DATE);
  const lastMonth = max && startOfMonth(max);
  const clampMonth = (date: Date) => {
    const month = startOfMonth(date);
    if (month < firstMonth) return firstMonth;
    if (lastMonth && month > lastMonth) return lastMonth;
    return month;
  };
  const [shownMonth, setMonth] = useState(() => clampMonth(initial));
  // Kept within the bounds as they are now, should they move (past
  // midnight, new props) while the calendar is open.
  const month = clampMonth(shownMonth);
  const [view, setView] = useState<CalendarView>("days");
  const [year, setYear] = useState(month.getFullYear());
  return {
    month,
    setMonth,
    view,
    setView,
    year,
    setYear,
    firstMonth,
    lastMonth,
    /** Shows the month holding `date`, back in the days view. */
    showDate: (date: Date) => {
      setMonth(clampMonth(date));
      setView("days");
    },
  };
}

export type CalendarNavigation = ReturnType<typeof useCalendarNavigation>;

/**
 * The calendar's caption (it opens the year, then month, views), Today,
 * previous and next, then the year or month grid, or `children` (the days).
 */
export function DatePickerCalendar({
  nav,
  markedDates = [],
  onNavigate,
  onMouseLeave,
  children,
}: {
  nav: CalendarNavigation;
  /** Dates whose months get a dot in the month view. */
  markedDates?: (Date | undefined)[];
  /** Called whenever the shown month, year or view changes from here. */
  onNavigate?: () => void;
  onMouseLeave?: () => void;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const captionRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const { month, setMonth, view, setView, year, setYear } = nav;
  const { firstMonth, lastMonth, showDate } = nav;
  const today = startOfDay(new Date());
  const firstYear = year - (YEARS_PER_PAGE / 2 - 1);
  const lastYear = firstYear + YEARS_PER_PAGE - 1;

  // Moving into the year or month grid focuses its current choice.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const target =
      grid.querySelector<HTMLButtonElement>(
        'button[aria-pressed="true"]:enabled',
      ) ?? grid.querySelector<HTMLButtonElement>("button:enabled");
    target?.focus({ preventScroll: true });
  }, [view]);

  const closeNavigation = (date: Date) => {
    showDate(date);
    onNavigate?.();
    captionRef.current?.focus({ preventScroll: true });
  };
  const showYear = (next: number) => {
    setYear(next);
    onNavigate?.();
  };
  const todayMonth = startOfMonth(today);
  const todayReachable =
    todayMonth >= firstMonth && !(lastMonth && todayMonth > lastMonth);
  const monthLabel =
    view === "months"
      ? new Intl.DateTimeFormat(i18n.language, { month: "short" }).format
      : undefined;
  let yearFormatter: Intl.NumberFormat | undefined;
  const yearLabel = (value: number) => {
    yearFormatter ??= new Intl.NumberFormat(i18n.language, {
      useGrouping: false,
    });
    return yearFormatter.format(value);
  };
  const yearRangeLabel = (start: number) =>
    `${yearLabel(start)} – ${yearLabel(start + YEARS_PER_PAGE - 1)}`;
  const navigationStep = (direction: -1 | 1) => {
    const previous = direction === -1;
    if (view === "days") {
      const next = addMonths(month, direction);
      return {
        label: t(previous ? "previous_month" : "next_month"),
        disabled: next < firstMonth || !!(lastMonth && next > lastMonth),
        navigate: () => {
          setMonth(next);
          onNavigate?.();
        },
      };
    }
    if (view === "years") {
      const nextStart = firstYear + direction * YEARS_PER_PAGE;
      return {
        label: `${t(previous ? "previous" : "next")}: ${yearRangeLabel(nextStart)}`,
        disabled: previous
          ? firstYear <= firstMonth.getFullYear()
          : !!lastMonth && lastYear >= lastMonth.getFullYear(),
        navigate: () => showYear(year + direction * YEARS_PER_PAGE),
      };
    }
    return {
      label: t(previous ? "previous_year" : "next_year"),
      disabled: previous
        ? year <= firstMonth.getFullYear()
        : !!lastMonth && year >= lastMonth.getFullYear(),
      navigate: () => showYear(year + direction),
    };
  };

  return (
    <>
      {/* Paint above the calendar's positioned grid so focus outlines aren't clipped. */}
      <div className="relative z-10 flex items-center px-3 pt-2">
        <Button
          ref={captionRef}
          type="button"
          variant="ghost"
          size="default"
          className="min-w-0 shrink"
          aria-expanded={view !== "days"}
          aria-controls={`${id}-calendar`}
          onClick={() => {
            if (view === "days") setYear(month.getFullYear());
            setView(view === "years" ? "days" : "years");
            onNavigate?.();
          }}
        >
          {view === "days" ? (
            <span className="flex min-w-0 whitespace-pre">
              {new Intl.DateTimeFormat(i18n.language, {
                month: "short",
                year: "numeric",
              })
                .formatToParts(month)
                .map(({ type, value }, index) => (
                  <span
                    key={index}
                    className={type === "month" ? "truncate" : "shrink-0"}
                  >
                    {value}
                  </span>
                ))}
            </span>
          ) : (
            <span className="whitespace-nowrap tabular-nums">
              {view === "years" ? yearRangeLabel(firstYear) : yearLabel(year)}
            </span>
          )}
          <ChevronDown
            aria-hidden="true"
            data-icon="inline-end"
            className="size-3.5"
          />
        </Button>
        <div className="ms-auto flex shrink-0 items-center">
          {todayReachable && !isSameMonth(month, today) && (
            <Button
              type="button"
              variant="ghost"
              size="default"
              className="underline underline-offset-4"
              onClick={() => closeNavigation(today)}
            >
              {t("today")}
            </Button>
          )}
          {([-1, 1] as const).map((direction) => {
            const step = navigationStep(direction);
            return (
              <Button
                key={direction}
                type="button"
                variant="ghost"
                size="icon"
                aria-label={step.label}
                disabled={step.disabled}
                onClick={step.navigate}
              >
                {direction === -1 ? (
                  <ChevronLeft aria-hidden="true" />
                ) : (
                  <ChevronRight aria-hidden="true" />
                )}
              </Button>
            );
          })}
        </div>
      </div>
      <div id={`${id}-calendar`} onMouseLeave={onMouseLeave}>
        {view === "years" ? (
          <div ref={gridRef} className="grid grid-cols-4 gap-2 px-3 pb-2">
            {Array.from({ length: YEARS_PER_PAGE }, (_, index) => {
              const option = firstYear + index;
              const shown = option === month.getFullYear();
              return (
                <Button
                  key={option}
                  type="button"
                  variant={shown ? "primary" : "ghost"}
                  aria-pressed={shown}
                  disabled={
                    option < firstMonth.getFullYear() ||
                    !!(lastMonth && option > lastMonth.getFullYear())
                  }
                  onClick={() => {
                    setYear(option);
                    setView("months");
                    onNavigate?.();
                  }}
                >
                  {yearLabel(option)}
                </Button>
              );
            })}
          </div>
        ) : view === "months" ? (
          <div ref={gridRef} className="grid grid-cols-3 gap-2 px-3 pb-2">
            {Array.from({ length: 12 }, (_, index) => {
              const date = new Date(year, index, 1);
              const shown = isSameMonth(date, month);
              const current = isSameMonth(date, today);
              const marked = markedDates.some(
                (marked) => marked && isSameMonth(marked, date),
              );
              return (
                <Button
                  key={index}
                  type="button"
                  variant={shown ? "primary" : current ? "outline" : "ghost"}
                  size="default"
                  className="relative min-w-0"
                  aria-pressed={shown}
                  disabled={
                    date < firstMonth || !!(lastMonth && date > lastMonth)
                  }
                  onClick={() => closeNavigation(date)}
                >
                  {monthLabel?.(date)}
                  {marked && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 size-1 rounded-full bg-current"
                    />
                  )}
                </Button>
              );
            })}
          </div>
        ) : (
          children
        )}
      </div>
    </>
  );
}

/** The sticky footer: a live summary on the start, an action on the end. */
export function DatePickerFooter({
  summary,
  className,
  children,
}: {
  summary: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "sticky bottom-0 z-10 flex shrink-0 items-center gap-2 border-t bg-background p-3",
        className,
      )}
    >
      <div aria-live="polite" className="min-w-0 flex-1 text-xs">
        {summary}
      </div>
      {children}
    </div>
  );
}
