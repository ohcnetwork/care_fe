import {
  addMonths,
  differenceInCalendarDays,
  isSameMonth,
  startOfDay,
  startOfMonth,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { DrawerBody } from "@/components/ui/drawer";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
import { drawerList } from "@/components/ui/popover-list-styles";

import { CHECKED_ROW_CLASS } from "./MobileOptionList";
import { MobilePickFooter } from "./MobilePickFooter";

type Edge = "from" | "to";

export interface MobileDateRange {
  from?: Date;
  to?: Date;
}

interface MobileDateRangePanelProps {
  value?: MobileDateRange;
  onApply: (range: Required<MobileDateRange>) => void;
}

/**
 * Fixed start and end dates on a phone: Start and End on top choose what the
 * next tap sets, then the month with touch-sized controls, then a full-width
 * calendar, and a footer with the range, its length and Apply.
 */
export function MobileDateRangePanel({
  value,
  onApply,
}: MobileDateRangePanelProps) {
  const { t, i18n } = useTranslation();
  const today = startOfDay(new Date());
  const [range, setRange] = useState<MobileDateRange>({
    from: value?.from,
    to: value?.to,
  });
  const [edge, setEdge] = useState<Edge>(value?.from ? "to" : "from");
  const [month, setMonth] = useState(() => startOfMonth(value?.from ?? today));

  const dateLabel = (date: Date, withYear = true) =>
    new Intl.DateTimeFormat(i18n.language, {
      weekday: withYear ? "short" : undefined,
      day: "numeric",
      month: "short",
      year: withYear ? "numeric" : undefined,
    }).format(date);

  const aimAt = (next: Edge) => {
    setEdge(next);
    const date = range[next];
    if (date) setMonth(startOfMonth(date));
  };

  const pick = (day: Date) => {
    const date = startOfDay(day);
    if (edge === "from") {
      // A start after the end clears the end, so it's picked again.
      setRange({
        from: date,
        to: range.to && range.to >= date ? range.to : undefined,
      });
      setEdge("to");
    } else if (range.from && date < range.from) {
      // An end before the start becomes the start, as on desktop.
      setRange({ from: date, to: range.from });
    } else {
      setRange({ ...range, to: date });
    }
  };

  // Dates copied in can be the wrong way round: not applied as they are.
  const reversed = !!(range.from && range.to && range.to < range.from);
  const complete = range.from && range.to && !reversed ? range : undefined;
  const summary = reversed
    ? t("invalid_period_dates")
    : complete
      ? `${dateLabel(complete.from!, false)} – ${dateLabel(complete.to!, false)} · ${t("count_days", { count: differenceInCalendarDays(complete.to!, complete.from!) + 1 })}`
      : range.from
        ? t("pick_end_date")
        : t("pick_start_date");

  return (
    <>
      {/* As the list drawers: the date boxes 8px from the drawer's edges,
          the month 16px in, in line with the title. */}
      <DrawerBody className={cn(drawerList, "flex flex-col gap-2 pt-0")}>
        {/* Toggle buttons, each its own tab stop: Start or End is pressed. */}
        <div
          role="group"
          aria-label={t("custom_date_range")}
          className="grid grid-cols-2 gap-2"
        >
          {(["from", "to"] as const).map((which) => {
            const checked = edge === which;
            return (
              <Item
                key={which}
                asChild
                size="sm"
                variant="outline"
                className={cn(
                  "min-h-12 min-w-0 text-left",
                  checked && CHECKED_ROW_CLASS,
                )}
              >
                <button
                  type="button"
                  aria-pressed={checked}
                  onClick={() => aimAt(which)}
                >
                  <ItemContent className="min-w-0 gap-0">
                    <ItemDescription>
                      {t(which === "from" ? "start_date" : "end_date")}
                    </ItemDescription>
                    <ItemTitle className="line-clamp-none">
                      {range[which] ? (
                        dateLabel(range[which]!)
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </ItemTitle>
                  </ItemContent>
                </button>
              </Item>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <p className="min-w-0 flex-1 truncate px-2 text-sm font-medium">
            {new Intl.DateTimeFormat(i18n.language, {
              month: "long",
              year: "numeric",
            }).format(month)}
          </p>
          {!isSameMonth(month, today) && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setMonth(startOfMonth(today))}
            >
              {t("today")}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("previous_month")}
            onClick={() => setMonth(addMonths(month, -1))}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("next_month")}
            onClick={() => setMonth(addMonths(month, 1))}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>

        {/* Taps go through pick(), so Start/End decides what a tap sets. */}
        <Calendar
          mode="range"
          selected={{ from: range.from, to: range.to }}
          onSelect={(_, day) => pick(day)}
          month={month}
          onMonthChange={setMonth}
          fixedWeeks
          hideNavigation
          showYearSwitcher={false}
          monthCaptionClassName="hidden"
          monthGridClassName="mt-0 table-fixed"
          className="w-full bg-transparent p-0 [--cell-size:--spacing(12)]"
        />
      </DrawerBody>
      <MobilePickFooter
        status={summary}
        onDone={() =>
          complete && onApply({ from: complete.from!, to: complete.to! })
        }
        doneLabel={t("apply")}
        doneDisabled={!complete}
      />
    </>
  );
}
