import { isSameDay, subDays } from "date-fns";
import { TFunction } from "i18next";

import { DatePreset } from "@/components/ui/date-picker-single";

/**
 * A prescription is dated the day it is written, today nearly always. An
 * earlier day is for an order written before it was entered: a night's or a
 * weekend's orders, entered on the next round, a few days back at most. An
 * older one (a paper prescription copied in) is typed or picked on the
 * calendar.
 */
export function authoredOnPresets(
  t: TFunction,
  language: string,
): DatePreset[] {
  const ago = new Intl.RelativeTimeFormat(language, { numeric: "always" });
  return [
    { label: t("today"), date: (today) => today },
    { label: t("yesterday"), date: (today) => subDays(today, 1) },
    { label: ago.format(-2, "day"), date: (today) => subDays(today, 2) },
    { label: ago.format(-3, "day"), date: (today) => subDays(today, 3) },
  ];
}

/** The typed date's label, placeholder and example, said of a prescription. */
export function authoredOnInputCopy(t: TFunction) {
  return {
    label: t("authored_on_input_label"),
    placeholder: t("authored_on_input_placeholder"),
    example: t("authored_on_input_example"),
  };
}

/**
 * The picked day at the time of day the order had, so changing the date
 * keeps it; never later than now, as an order can't be authored ahead.
 */
/**
 * The authored_on for a picked `day`: the order's own, unchanged, when the
 * day is the same; else `authoredOnDay`'s.
 */
export function authoredOnForDay(day: Date, previous?: string): string {
  if (previous) {
    const current = new Date(previous);
    if (isSameDay(day, current) && current <= new Date()) return previous;
  }
  return authoredOnDay(day, previous).toISOString();
}

export function authoredOnDay(day: Date, previous?: string): Date {
  const time = previous ? new Date(previous) : new Date();
  const next = new Date(day);
  next.setHours(
    time.getHours(),
    time.getMinutes(),
    time.getSeconds(),
    time.getMilliseconds(),
  );
  const now = new Date();
  return next > now ? now : next;
}
