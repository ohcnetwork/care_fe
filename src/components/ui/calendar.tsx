// CareUI calendar styling with CARE's year-grid navigation and date constraints.
import { differenceInCalendarDays } from "date-fns";
import { ChevronDownIcon, ChevronLeft, ChevronRight } from "lucide-react";
import * as React from "react";
import {
  DateRange,
  DayPicker,
  type DayPickerProps,
  labelNext,
  labelPrevious,
  TZDate,
  useDayPicker,
} from "react-day-picker";

import { createDateFormatter } from "@/Utils/createDateFormatter";
import { cn } from "@/lib/utils";

import { Button, buttonVariants } from "@/components/ui/button";

export type CalendarProps = DayPickerProps & {
  /**
   * In the year view, the number of years to display at once.
   * @default 12
   */
  yearRange?: number;

  /**
   * Wether to show the year switcher in the caption.
   * @default true
   */
  showYearSwitcher?: boolean;

  monthsClassName?: string;
  monthCaptionClassName?: string;
  weekdaysClassName?: string;
  weekdayClassName?: string;
  monthClassName?: string;
  captionClassName?: string;
  captionLabelClassName?: string;
  buttonNextClassName?: string;
  buttonPreviousClassName?: string;
  navClassName?: string;
  monthGridClassName?: string;
  weekClassName?: string;
  dayClassName?: string;
  dayButtonClassName?: string;
  rangeStartClassName?: string;
  rangeEndClassName?: string;
  selectedClassName?: string;
  todayClassName?: string;
  outsideClassName?: string;
  disabledClassName?: string;
  rangeMiddleClassName?: string;
  hiddenClassName?: string;
};

type NavView = "days" | "years";

/**
 * A custom calendar component built on top of react-day-picker.
 * @param props The props for the calendar.
 * @default yearRange 12
 * @returns
 */
function Calendar({
  className,
  showOutsideDays = true,
  showYearSwitcher = true,
  yearRange = 12,
  numberOfMonths,
  ...props
}: CalendarProps) {
  const [navView, setNavView] = React.useState<NavView>("days");
  const [displayYears, setDisplayYears] = React.useState<{
    from: number;
    to: number;
  }>(
    React.useMemo(() => {
      const currentYear = new Date().getFullYear();
      return {
        from: currentYear - Math.floor(yearRange / 2 - 1),
        to: currentYear + Math.ceil(yearRange / 2),
      };
    }, [yearRange]),
  );

  const { onPrevClick, onNextClick, startMonth, endMonth, captionLayout } =
    props;
  const monthOptions = { month: "short" } as const;
  const formatMonth = createDateFormatter(props.locale?.code, monthOptions);

  const columnsDisplayed = navView === "years" ? 1 : numberOfMonths;

  const _monthsClassName = cn(
    "relative flex flex-col gap-4 md:flex-row",
    props.monthsClassName,
  );
  const _monthCaptionClassName = cn(
    "relative mx-10 flex h-(--cell-size) items-center justify-center",
    props.monthCaptionClassName,
  );
  const _weekdaysClassName = cn("flex w-full", props.weekdaysClassName);
  const _weekdayClassName = cn(
    "w-(--cell-size) min-w-0 flex-1 text-[0.8rem] font-normal text-muted-foreground",
    props.weekdayClassName,
  );
  const _monthClassName = cn("w-full", props.monthClassName);
  const _captionLabelClassName = cn(
    "pointer-events-none flex h-(--cell-size) items-center justify-center gap-1 px-2 text-sm whitespace-nowrap [&>svg]:size-3.5",
    props.captionLabelClassName,
  );
  const buttonNavClassName = buttonVariants({
    variant: "outline",
    className:
      "absolute size-(--cell-size) bg-transparent p-0 opacity-50 hover:opacity-100",
  });
  const _buttonNextClassName = cn(
    buttonNavClassName,
    "right-0",
    props.buttonNextClassName,
  );
  const _buttonPreviousClassName = cn(
    buttonNavClassName,
    "left-0",
    props.buttonPreviousClassName,
  );
  const _navClassName = cn(
    "pointer-events-none absolute inset-x-0 top-0 flex items-start [&>button]:pointer-events-auto",
    props.navClassName,
  );
  const _monthGridClassName = cn(
    "mx-auto mt-4 w-full",
    props.monthGridClassName,
  );
  const _weekClassName = cn(
    "mt-2 flex w-full items-start",
    props.weekClassName,
  );
  // Raise the focused cell: later cells paint over its focus outline otherwise.
  const _dayClassName = cn(
    "flex size-(--cell-size) min-w-0 flex-1 items-center justify-center p-0 text-sm has-focus-visible:relative has-focus-visible:z-10",
    props.dayClassName,
  );
  const _dayButtonClassName = cn(
    buttonVariants({ variant: "ghost" }),
    "size-(--cell-size) max-w-full rounded-(--cell-radius) p-0 font-normal transition-none no-underline aria-selected:opacity-100",
    props.dayButtonClassName,
  );
  const buttonRangeClassName =
    "bg-muted [&>button]:bg-primary [&>button]:text-primary-foreground hover:[&>button]:bg-primary hover:[&>button]:text-primary-foreground";
  const _rangeStartClassName = cn(
    buttonRangeClassName,
    "day-range-start rounded-s-md",
    props.rangeStartClassName,
  );
  const _rangeEndClassName = cn(
    buttonRangeClassName,
    "day-range-end rounded-e-md",
    props.rangeEndClassName,
  );
  const _rangeMiddleClassName = cn(
    "day-range-middle bg-muted [&>button]:bg-transparent [&>button]:text-foreground hover:[&>button]:bg-accent",
    props.rangeMiddleClassName,
  );
  const _selectedClassName = cn(
    "[&:not(.day-range-middle)>button]:bg-primary [&:not(.day-range-middle)>button]:text-primary-foreground hover:[&:not(.day-range-middle)>button]:bg-primary hover:[&:not(.day-range-middle)>button]:text-primary-foreground",
    props.selectedClassName,
  );
  const _todayClassName = cn(
    "[&:not([data-selected])>button]:bg-muted [&>button]:rounded-md",
    props.todayClassName,
  );
  const _outsideClassName = cn(
    "day-outside text-muted-foreground opacity-50 aria-selected:bg-accent/50 aria-selected:text-muted-foreground aria-selected:opacity-30",
    props.outsideClassName,
  );
  const _disabledClassName = cn(
    "text-muted-foreground opacity-50",
    props.disabledClassName,
  );
  const _hiddenClassName = cn("invisible flex-1", props.hiddenClassName);

  const components = React.useMemo<NonNullable<DayPickerProps["components"]>>(
    () => ({
      Chevron: ({ orientation }) => {
        if (orientation === "left") {
          return <ChevronLeft className="size-4" />;
        }
        if (orientation === "right") {
          return <ChevronRight className="size-4" />;
        }
        return <ChevronDownIcon className="size-4" />;
      },
      Nav: ({ className }) => (
        <Nav
          className={className}
          displayYears={displayYears}
          navView={navView}
          setDisplayYears={setDisplayYears}
          startMonth={startMonth}
          endMonth={endMonth}
          onPrevClick={onPrevClick}
          onNextClick={onNextClick}
        />
      ),
      CaptionLabel: (captionProps) => (
        <CaptionLabel
          showYearSwitcher={
            showYearSwitcher && !captionLayout?.startsWith("dropdown")
          }
          navView={navView}
          setNavView={setNavView}
          displayYears={displayYears}
          {...captionProps}
        />
      ),
      MonthGrid: ({ className, children, ...gridProps }) => (
        <MonthGrid
          className={className}
          displayYears={displayYears}
          startMonth={startMonth}
          endMonth={endMonth}
          navView={navView}
          setNavView={setNavView}
          {...gridProps}
        >
          {children}
        </MonthGrid>
      ),
    }),
    [
      displayYears,
      navView,
      setDisplayYears,
      setNavView,
      startMonth,
      endMonth,
      onPrevClick,
      showYearSwitcher,
      onNextClick,
      captionLayout,
    ],
  );

  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn(
        "bg-background group/calendar w-fit max-w-full p-3 [--cell-radius:var(--radius-md)] [--cell-size:--spacing(10)] in-data-[slot=popover-content]:bg-transparent [&_button]:no-underline",
        className,
      )}
      formatters={{
        // DayPicker's TZDate formats in the option's own zone. Using the
        // browser's zone at midnight can label January as December.
        formatMonthDropdown: (date) =>
          date instanceof TZDate
            ? date.toLocaleString(props.locale?.code, monthOptions)
            : formatMonth(date),
      }}
      classNames={{
        months: _monthsClassName,
        month_caption: _monthCaptionClassName,
        weekdays: _weekdaysClassName,
        weekday: _weekdayClassName,
        month: _monthClassName,
        caption_label: _captionLabelClassName,
        dropdowns: "flex h-(--cell-size) items-center justify-center gap-1",
        dropdown_root:
          "relative rounded-md border border-input bg-background shadow-2xs has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
        dropdown:
          "absolute inset-0 z-10 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed",
        button_next: _buttonNextClassName,
        button_previous: _buttonPreviousClassName,
        nav: _navClassName,
        month_grid: _monthGridClassName,
        week: _weekClassName,
        day: _dayClassName,
        day_button: _dayButtonClassName,
        range_start: _rangeStartClassName,
        range_middle: _rangeMiddleClassName,
        range_end: _rangeEndClassName,
        selected: _selectedClassName,
        today: _todayClassName,
        outside: _outsideClassName,
        disabled: _disabledClassName,
        hidden: _hiddenClassName,
      }}
      components={components}
      numberOfMonths={columnsDisplayed}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

function Nav({
  className,
  navView,
  startMonth,
  endMonth,
  displayYears,
  setDisplayYears,
  onPrevClick,
  onNextClick,
}: {
  className?: string;
  navView: NavView;
  startMonth?: Date;
  endMonth?: Date;
  displayYears: { from: number; to: number };
  setDisplayYears: React.Dispatch<
    React.SetStateAction<{ from: number; to: number }>
  >;
  onPrevClick?: (date: Date) => void;
  onNextClick?: (date: Date) => void;
}) {
  const { nextMonth, previousMonth, goToMonth } = useDayPicker();

  const isPreviousDisabled = (() => {
    if (navView === "years") {
      return (
        (startMonth &&
          differenceInCalendarDays(
            new Date(displayYears.from - 1, 0, 1),
            startMonth,
          ) < 0) ||
        (endMonth &&
          differenceInCalendarDays(
            new Date(displayYears.from - 1, 0, 1),
            endMonth,
          ) > 0)
      );
    }
    return !previousMonth;
  })();

  const isNextDisabled = (() => {
    if (navView === "years") {
      return (
        (startMonth &&
          differenceInCalendarDays(
            new Date(displayYears.to + 1, 0, 1),
            startMonth,
          ) < 0) ||
        (endMonth &&
          differenceInCalendarDays(
            new Date(displayYears.to + 1, 0, 1),
            endMonth,
          ) > 0)
      );
    }
    return !nextMonth;
  })();

  const handlePreviousClick = () => {
    if (navView === "years") {
      setDisplayYears((prev) => ({
        from: prev.from - (prev.to - prev.from + 1),
        to: prev.to - (prev.to - prev.from + 1),
      }));
      onPrevClick?.(
        new Date(
          displayYears.from - (displayYears.to - displayYears.from),
          0,
          1,
        ),
      );
      return;
    }
    if (!previousMonth) return;
    goToMonth(previousMonth);
    onPrevClick?.(previousMonth);
  };

  const handleNextClick = () => {
    if (navView === "years") {
      setDisplayYears((prev) => ({
        from: prev.from + (prev.to - prev.from + 1),
        to: prev.to + (prev.to - prev.from + 1),
      }));
      onNextClick?.(
        new Date(
          displayYears.from + (displayYears.to - displayYears.from),
          0,
          1,
        ),
      );
      return;
    }
    if (!nextMonth) return;
    goToMonth(nextMonth);
    onNextClick?.(nextMonth);
  };
  return (
    <nav className={cn("flex items-center", className)}>
      <Button
        variant="outline"
        className="absolute left-0 size-(--cell-size) bg-transparent p-0 opacity-80 hover:opacity-100"
        type="button"
        tabIndex={isPreviousDisabled ? undefined : -1}
        disabled={isPreviousDisabled}
        aria-label={
          navView === "years"
            ? `Go to the previous ${
                displayYears.to - displayYears.from + 1
              } years`
            : labelPrevious(previousMonth)
        }
        onClick={handlePreviousClick}
      >
        <ChevronLeft className="size-4" />
      </Button>

      <Button
        variant="outline"
        className="absolute right-0 size-(--cell-size) bg-transparent p-0 opacity-80 hover:opacity-100"
        type="button"
        tabIndex={isNextDisabled ? undefined : -1}
        disabled={isNextDisabled}
        aria-label={
          navView === "years"
            ? `Go to the next ${displayYears.to - displayYears.from + 1} years`
            : labelNext(nextMonth)
        }
        onClick={handleNextClick}
      >
        <ChevronRight className="size-4" />
      </Button>
    </nav>
  );
}

function CaptionLabel({
  children,
  showYearSwitcher,
  navView,
  setNavView,
  displayYears,
  ...props
}: {
  showYearSwitcher?: boolean;
  navView: NavView;
  setNavView: React.Dispatch<React.SetStateAction<NavView>>;
  displayYears: { from: number; to: number };
} & React.HTMLAttributes<HTMLSpanElement>) {
  if (!showYearSwitcher) return <span {...props}>{children}</span>;
  return (
    <Button
      className="h-7 w-full truncate text-sm font-medium"
      variant="outline"
      size="sm"
      onClick={() => setNavView((prev) => (prev === "days" ? "years" : "days"))}
    >
      {navView === "days"
        ? children
        : displayYears.from + " - " + displayYears.to}
    </Button>
  );
}

function MonthGrid({
  className,
  children,
  displayYears,
  startMonth,
  endMonth,
  navView,
  setNavView,
  ...props
}: {
  className?: string;
  children: React.ReactNode;
  displayYears: { from: number; to: number };
  startMonth?: Date;
  endMonth?: Date;
  navView: NavView;
  setNavView: React.Dispatch<React.SetStateAction<NavView>>;
} & React.TableHTMLAttributes<HTMLTableElement>) {
  if (navView === "years") {
    return (
      <YearGrid
        displayYears={displayYears}
        startMonth={startMonth}
        endMonth={endMonth}
        setNavView={setNavView}
        navView={navView}
        className={className}
        {...props}
      />
    );
  }
  return (
    <table className={className} {...props}>
      {children}
    </table>
  );
}

function YearGrid({
  className,
  displayYears,
  startMonth,
  endMonth,
  setNavView,
  navView,
  ...props
}: {
  className?: string;
  displayYears: { from: number; to: number };
  startMonth?: Date;
  endMonth?: Date;
  setNavView: React.Dispatch<React.SetStateAction<NavView>>;
  navView: NavView;
} & React.HTMLAttributes<HTMLDivElement>) {
  const { goToMonth, selected, dayPickerProps } = useDayPicker();
  let selectedDate: Date | undefined;
  switch (dayPickerProps.mode) {
    case "single":
      selectedDate = selected as Date | undefined;
      break;
    case "range":
      selectedDate = (selected as DateRange | undefined)?.from;
      break;
    case "multiple":
      selectedDate = (selected as Date[] | undefined)?.[0];
      break;
  }

  return (
    <div className={cn("grid grid-cols-4 gap-y-2", className)} {...props}>
      {Array.from(
        { length: displayYears.to - displayYears.from + 1 },
        (_, i) => {
          const isBefore =
            differenceInCalendarDays(
              new Date(displayYears.from + i, 11, 31),
              startMonth!,
            ) < 0;

          const isAfter =
            differenceInCalendarDays(
              new Date(displayYears.from + i, 0, 0),
              endMonth!,
            ) > 0;

          const isDisabled = isBefore || isAfter;
          return (
            <Button
              key={i}
              className={cn(
                "h-7 w-full text-sm font-normal text-foreground",
                displayYears.from + i === new Date().getFullYear() &&
                  "bg-accent font-medium text-accent-foreground",
              )}
              variant="ghost"
              onClick={() => {
                setNavView("days");
                goToMonth(
                  new Date(
                    displayYears.from + i,
                    selectedDate?.getMonth() ?? 0,
                  ),
                );
              }}
              disabled={navView === "years" ? isDisabled : undefined}
            >
              {displayYears.from + i}
            </Button>
          );
        },
      )}
    </div>
  );
}

export { Calendar };
