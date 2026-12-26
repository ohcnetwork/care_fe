import { isBefore, parse } from "date-fns";

export function isScheduleTimeBefore(
  startTime: string | undefined,
  endTime: string | undefined,
) {
  // Recurring wall-clock ranges must not depend on today's DST transition.
  const referenceDate = new Date(2000, 0, 1);
  return isBefore(
    parse(startTime ?? "", "HH:mm", referenceDate),
    parse(endTime ?? "", "HH:mm", referenceDate),
  );
}
