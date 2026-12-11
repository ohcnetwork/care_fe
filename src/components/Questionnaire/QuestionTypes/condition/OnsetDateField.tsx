import { useTranslation } from "react-i18next";

import { DatePickerSingle } from "@/components/ui/date-picker-single";

/**
 * The onset date in a diagnosis or symptom row: DatePickerSingle with
 * future dates blocked, opened from a field trigger like the Selects beside
 * it. A new row starts with today's onset and keeps one, so there is no Clear.
 */
export function OnsetDateField({
  value,
  onChange,
  disabled,
  labelId,
}: {
  value?: Date;
  onChange: (date: Date) => void;
  disabled?: boolean;
  /** The field's label; the trigger is named "<label> <date>". */
  labelId?: string;
}) {
  const { t } = useTranslation();
  return (
    <DatePickerSingle
      value={value}
      onChange={(date) => date && onChange(date)}
      disabled={disabled}
      disableFuture
      clearable={false}
      futureErrorText={t("onset_cant_be_future")}
      emptySummaryText={t("onset_future_blocked")}
      aria-labelledby={labelId}
      className="w-full min-w-0"
    />
  );
}
