import { addMonths, isSameMonth, startOfDay, startOfMonth } from "date-fns";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import FilterHeader from "@/components/ui/multi-filter/filterHeader";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const YEARS_PER_PAGE = 12;
const FIRST_MONTH = new Date(1900, 0, 1);

/**
 * One date, picked on a calendar: the mobile "Other date" view, built like
 * DateRangePicker's panel. The date sits on top as a toggle (no typed input,
 * so the keyboard never covers the calendar), then month and year jumps,
 * Today, and a sticky summary with Apply. Dates after `maxDate` are blocked.
 */
export function OnsetDatePanel({
  title,
  value,
  maxDate,
  onApply,
  onBack,
}: {
  title: string;
  value?: Date;
  maxDate: Date;
  onApply: (date: Date) => void;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const today = startOfDay(new Date());
  const lastMonth = startOfMonth(maxDate);
  const clampMonth = (date: Date) => {
    const month = startOfMonth(date);
    if (month < FIRST_MONTH) return FIRST_MONTH;
    return month > lastMonth ? lastMonth : month;
  };
  const [date, setDate] = useState(value && startOfDay(value));
  const [month, setMonth] = useState(() => clampMonth(date ?? today));
  const [view, setView] = useState<"days" | "years" | "months">("days");
  const [year, setYear] = useState(month.getFullYear());
  const firstYear = year - (YEARS_PER_PAGE / 2 - 1);
  const lastYear = firstYear + YEARS_PER_PAGE - 1;
  const captionRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Moving into the year or month grid focuses its current choice.
  useLayoutEffect(() => {
    gridRef.current
      ?.querySelector<HTMLButtonElement>(
        'button[aria-pressed="true"]:enabled, button:enabled',
      )
      ?.focus({ preventScroll: true });
  }, [view]);

  const showDate = (target: Date) => {
    setMonth(clampMonth(target));
    setView("days");
  };
  const closeNavigation = (target: Date) => {
    showDate(target);
    captionRef.current?.focus({ preventScroll: true });
  };

  const longDate = (target: Date) =>
    new Intl.DateTimeFormat(i18n.language, {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(target);
  const yearLabel = (option: number) =>
    option.toLocaleString(i18n.language, { useGrouping: false });
  const yearRangeLabel = (start: number) =>
    `${yearLabel(start)} – ${yearLabel(start + YEARS_PER_PAGE - 1)}`;

  const navigationStep = (direction: -1 | 1) => {
    const previous = direction === -1;
    if (view === "days") {
      const next = addMonths(month, direction);
      return {
        label: t(previous ? "previous_month" : "next_month"),
        disabled: next < FIRST_MONTH || next > lastMonth,
        navigate: () => setMonth(next),
      };
    }
    if (view === "years") {
      const nextStart = firstYear + direction * YEARS_PER_PAGE;
      return {
        label: `${t(previous ? "previous" : "next")}: ${yearRangeLabel(nextStart)}`,
        disabled: previous
          ? firstYear <= FIRST_MONTH.getFullYear()
          : lastYear >= lastMonth.getFullYear(),
        navigate: () => setYear(year + direction * YEARS_PER_PAGE),
      };
    }
    return {
      label: t(previous ? "previous_year" : "next_year"),
      disabled: previous
        ? year <= FIRST_MONTH.getFullYear()
        : year >= lastMonth.getFullYear(),
      navigate: () => setYear(year + direction),
    };
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <FilterHeader label={title} onBack={onBack} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="px-3 pt-3">
          {/* Tapping the date brings its month back into view. */}
          <ToggleGroup
            variant="outline"
            spacing={1}
            className="w-full"
            value={["onset"]}
            onValueChange={() => date && showDate(date)}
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

        <div className="relative z-10 flex items-center px-3 pt-2">
          <Button
            ref={captionRef}
            type="button"
            variant="ghost"
            className="min-w-0 shrink"
            aria-expanded={view !== "days"}
            aria-controls={`${id}-calendar`}
            onClick={() => {
              if (view === "days") setYear(month.getFullYear());
              setView(view === "years" ? "days" : "years");
            }}
          >
            <span className="truncate tabular-nums">
              {view === "days"
                ? new Intl.DateTimeFormat(i18n.language, {
                    month: "short",
                    year: "numeric",
                  }).format(month)
                : view === "years"
                  ? yearRangeLabel(firstYear)
                  : yearLabel(year)}
            </span>
            <ChevronDown aria-hidden="true" className="size-3.5" />
          </Button>
          <div className="ms-auto flex shrink-0 items-center">
            {!isSameMonth(month, today) && (
              <Button
                type="button"
                variant="ghost"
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

        <div id={`${id}-calendar`}>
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
                      option < FIRST_MONTH.getFullYear() ||
                      option > lastMonth.getFullYear()
                    }
                    onClick={() => {
                      setYear(option);
                      setView("months");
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
                const option = new Date(year, index, 1);
                const shown = isSameMonth(option, month);
                return (
                  <Button
                    key={index}
                    type="button"
                    variant={
                      shown
                        ? "primary"
                        : isSameMonth(option, today)
                          ? "outline"
                          : "ghost"
                    }
                    aria-pressed={shown}
                    disabled={option < FIRST_MONTH || option > lastMonth}
                    onClick={() => closeNavigation(option)}
                  >
                    {new Intl.DateTimeFormat(i18n.language, {
                      month: "short",
                    }).format(option)}
                  </Button>
                );
              })}
            </div>
          ) : (
            <Calendar
              mode="single"
              month={month}
              onMonthChange={setMonth}
              selected={date}
              onSelect={(next) => next && setDate(startOfDay(next))}
              disabled={[{ before: FIRST_MONTH }, { after: maxDate }]}
              startMonth={FIRST_MONTH}
              endMonth={maxDate}
              fixedWeeks
              hideNavigation
              showYearSwitcher={false}
              monthCaptionClassName="hidden"
              monthGridClassName="mt-0"
              weekClassName="mt-0"
              weekdaysClassName="h-8 items-center"
              className="w-full px-3 pt-0 pb-2 [--cell-size:--spacing(10)]"
            />
          )}
        </div>
      </div>
      <div className="sticky bottom-0 z-10 flex shrink-0 items-center gap-2 border-t bg-background p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div aria-live="polite" className="min-w-0 flex-1 text-sm">
          {date ? longDate(date) : t("pick_a_date")}
        </div>
        <Button
          type="button"
          variant="primary"
          disabled={!date}
          onClick={() => date && onApply(date)}
        >
          {t("apply")}
        </Button>
      </div>
    </div>
  );
}
