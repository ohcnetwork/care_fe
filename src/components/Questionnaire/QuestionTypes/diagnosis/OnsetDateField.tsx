import { useTranslation } from "react-i18next";

import { DatePickerSingle } from "@/components/ui/date-picker-single";

/**
 * The onset date in a diagnosis row: DatePickerSingle with future dates
 * blocked, opened from a field trigger like the Selects beside it.
 */
export function OnsetDateField({
  value,
  onChange,
  disabled,
  labelId,
}: {
  value?: Date;
  /** The picked day, or undefined when Clear removes the onset. */
  onChange: (date: Date | undefined) => void;
  disabled?: boolean;
  /** The field's label; the trigger is named "<label> <date>". */
  labelId?: string;
}) {
  const { t } = useTranslation();
  return (
    <DatePickerSingle
      value={value}
      onChange={onChange}
      disabled={disabled}
      disableFuture
      futureErrorText={t("onset_cant_be_future")}
      emptySummaryText={t("onset_future_blocked")}
      aria-labelledby={labelId}
      className="w-full min-w-0"
    />
  );
}
