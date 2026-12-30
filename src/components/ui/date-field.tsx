import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import dayjs from "@/Utils/dayjs";
import { cn } from "@/lib/utils";

interface DateFieldProps {
  date?: Date;
  onChange?: (date?: Date) => void;
  disabled?: boolean;
  hideLabels?: boolean;
}

const isValidDate = (year: string, month: string, day: string): boolean => {
  const parsedDate = dayjs(`${year}-${month}-${day}`, "YYYY-MM-DD", true);
  return parsedDate.isValid();
};

export default function DateField({
  date,
  onChange,
  disabled,
  hideLabels,
}: DateFieldProps) {
  const { t } = useTranslation();
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");

  // Set when our own incomplete input made the value undefined, so the effect
  // below keeps what the user typed.
  const keepInput = useRef(false);

  useEffect(() => {
    if (date) {
      setDay(date.getDate().toString().padStart(2, "0"));
      setMonth((date.getMonth() + 1).toString().padStart(2, "0"));
      setYear(date.getFullYear().toString());
    } else if (!keepInput.current) {
      setDay("");
      setMonth("");
      setYear("");
    }
    keepInput.current = false;
  }, [date]);

  const updateDate = (year: string, month: string, day: string) => {
    if (parseInt(year) >= 1900 && isValidDate(year, month, day)) {
      onChange?.(new Date(parseInt(year), parseInt(month) - 1, parseInt(day)));
    } else {
      keepInput.current = !!date;
      onChange?.(undefined);
    }
  };

  // Spinner clicks (stepUp/stepDown) give unpadded values
  const padIfSpinner = (e: React.ChangeEvent<HTMLInputElement>) =>
    e.nativeEvent instanceof InputEvent &&
    e.nativeEvent.inputType === "insertReplacementText"
      ? e.target.value.padStart(2, "0")
      : e.target.value;

  const handleDayChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newDay = padIfSpinner(e);
    setDay(newDay);
    updateDate(year, month, newDay);
  };

  const handleMonthChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newMonth = padIfSpinner(e);
    setMonth(newMonth);
    updateDate(year, newMonth, day);
  };

  const handleYearChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newYear = e.target.value;
    setYear(newYear);
    updateDate(newYear, month, day);
  };

  // Handle day blur to pad single digit values
  const handleDayBlur = () => {
    if (/^[1-9]$/.test(day)) {
      const paddedDay = day.padStart(2, "0");
      setDay(paddedDay);
      updateDate(year, month, paddedDay);
    }
  };

  // Handle month blur to pad single digit values
  const handleMonthBlur = () => {
    if (/^[1-9]$/.test(month)) {
      const paddedMonth = month.padStart(2, "0");
      setMonth(paddedMonth);
      updateDate(year, paddedMonth, day);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">
        <Label className={cn("mb-1", hideLabels && "hidden")}>{t("day")}</Label>
        <Input
          type="number"
          inputMode="numeric"
          pattern="[0-9]*"
          placeholder="DD"
          value={day}
          onChange={handleDayChange}
          onBlur={handleDayBlur}
          min={1}
          max={31}
          disabled={disabled}
        />
      </div>

      <div className="flex-1">
        <Label className={cn("mb-1", hideLabels && "hidden")}>
          {t("month")}
        </Label>
        <Input
          type="number"
          inputMode="numeric"
          pattern="[0-9]*"
          placeholder="MM"
          value={month}
          onChange={handleMonthChange}
          onBlur={handleMonthBlur}
          min={1}
          max={12}
          disabled={disabled}
        />
      </div>

      <div className="flex-2">
        <Label className={cn("mb-1", hideLabels && "hidden")}>
          {t("year")}
        </Label>
        <Input
          type="number"
          inputMode="numeric"
          pattern="[0-9]*"
          placeholder="YYYY"
          value={year}
          onChange={handleYearChange}
          min={1900}
          max={new Date().getFullYear()}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
