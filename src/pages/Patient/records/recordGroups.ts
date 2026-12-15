import dayjs from "dayjs";
import { TFunction } from "i18next";

function dateGroupLabel(date: string, t: TFunction) {
  const day = dayjs(date);
  if (day.isSame(dayjs(), "day")) return t("today");
  if (day.isSame(dayjs().subtract(1, "day"), "day")) return t("yesterday");
  return day.format("MMMM YYYY");
}

export function uniqueById<T extends { id: string }>(records: T[]) {
  return [...new Map(records.map((record) => [record.id, record])).values()];
}

/** Newest first, under "Today", "Yesterday" or the month. */
export function groupByDate<T extends { id: string; created_date: string }>(
  records: T[],
  t: TFunction,
) {
  const groups = new Map<string, T[]>();
  // A record added while scrolling shifts the pages, so one can repeat.
  const sorted = uniqueById(records).sort((a, b) =>
    b.created_date.localeCompare(a.created_date),
  );
  for (const record of sorted) {
    const label = dateGroupLabel(record.created_date, t);
    groups.set(label, [...(groups.get(label) ?? []), record]);
  }
  return [...groups];
}
