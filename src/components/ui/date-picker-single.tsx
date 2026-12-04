import { isSameDay, startOfDay, subDays, subMonths, subYears } from "date-fns";
import { type AriaAttributes, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  type DateInputError,
  EARLIEST_DATE,
  parseDateInput,
  relativeDistance,
} from "@/components/ui/date-input-parser";
import {
  CALENDAR_DAYS_PROPS,
  DATE_FIELD_LABEL_CLASS,
  DATE_PICKER_POPOVER_CLASS,
  DatePickerCalendar,
  DatePickerFooter,
  DatePickerTrigger,
  PREVIEW_DAY_CLASS,
  useCalendarNavigation,
  useDateLabel,
} from "@/components/ui/date-picker-parts";
import { InputGroup, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface DatePreset {
  label: string;
  /** The preset's day, from the local start of today. */
  date: (today: Date) => Date;
}

export interface DatePickerSingleProps {
  value?: Date;
  /** Called with the picked day (local start of day), or undefined on Clear. */
  onChange: (date: Date | undefined) => void;
  /** Quick picks under the input. Defaults to today back to a year ago. */
  presets?: DatePreset[];
  disableFuture?: boolean;
  disablePast?: boolean;
  minDate?: Date;
  maxDate?: Date;
  placeholder?: string;
  /** Accept durations such as "3 weeks ago" in the input. Default true. */
  allowRelativeInput?: boolean;
  /** Show Clear in the footer. Default true. */
  clearable?: boolean;
  disabled?: boolean;
  /** Replaces "Date can't be in the future", e.g. to name the field. */
  futureErrorText?: string;
  /** The footer's text while no date is selected. */
  emptySummaryText?: string;
  className?: string;
  id?: string;
  /** Names the trigger; the selected date is appended to this label. */
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: AriaAttributes["aria-invalid"];
}

/** Today, yesterday, then a week, a month, six months and a year ago. */
function useDefaultPresets(): DatePreset[] {
  const { t, i18n } = useTranslation();
  const ago = new Intl.RelativeTimeFormat(i18n.language, { numeric: "always" });
  return [
    { label: t("today"), date: (today) => today },
    { label: t("yesterday"), date: (today) => subDays(today, 1) },
    { label: ago.format(-1, "week"), date: (today) => subDays(today, 7) },
    { label: ago.format(-1, "month"), date: (today) => subMonths(today, 1) },
    { label: ago.format(-6, "month"), date: (today) => subMonths(today, 6) },
    { label: ago.format(-1, "year"), date: (today) => subYears(today, 1) },
  ];
}

/**
 * One date, from DateRangePicker's parts: the same field, popover, calendar
 * and footer, with a typed date ("14/11/2026", "12 Mar 2025", "3 weeks
 * ago") and quick picks above the calendar. A typed date previews on the
 * calendar until Enter; a quick pick or a day saves and closes.
 */
export function DatePickerSingle({
  value,
  onChange,
  placeholder,
  disabled,
  className,
  id,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  ...props
}: DatePickerSingleProps) {
  const { t } = useTranslation();
  const formatDate = useDateLabel();
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <DatePickerTrigger
        id={id}
        disabled={disabled}
        label={value ? formatDate(value) : (placeholder ?? t("pick_a_date"))}
        empty={!value}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        className={className}
      />
      <PopoverContent
        ref={contentRef}
        align="start"
        initialFocus={() =>
          contentRef.current?.querySelector<HTMLInputElement>(
            "input[data-date-input]",
          ) ?? false
        }
        className={DATE_PICKER_POPOVER_CLASS}
      >
        {open && (
          <SinglePanel
            {...props}
            value={value}
            onPick={(date) => {
              onChange(date);
              setOpen(false);
            }}
            onClear={() => onChange(undefined)}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

function SinglePanel({
  value,
  onPick,
  onClear,
  presets: customPresets,
  disableFuture,
  disablePast,
  minDate,
  maxDate,
  allowRelativeInput = true,
  clearable = true,
  futureErrorText,
  emptySummaryText,
}: Omit<
  DatePickerSingleProps,
  "onChange" | "placeholder" | "disabled" | "className" | "id"
> & {
  onPick: (date: Date) => void;
  onClear: () => void;
}) {
  const { t, i18n } = useTranslation();
  const formatDate = useDateLabel();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const defaultPresets = useDefaultPresets();
  const presets = customPresets ?? defaultPresets;

  const today = startOfDay(new Date());
  const latest = (...dates: (Date | false | undefined)[]) =>
    dates.filter((date): date is Date => !!date).sort((a, b) => +b - +a)[0];
  const earliest = (...dates: (Date | false | undefined)[]) =>
    dates.filter((date): date is Date => !!date).sort((a, b) => +a - +b)[0];
  const bounds = {
    min: startOfDay(
      latest(EARLIEST_DATE, minDate, disablePast && today) ?? EARLIEST_DATE,
    ),
    max: earliest(maxDate && startOfDay(maxDate), disableFuture && today),
  };
  const inBounds = (date: Date) =>
    date >= bounds.min && (!bounds.max || date <= bounds.max);

  const nav = useCalendarNavigation({
    initial: value ?? today,
    min: bounds.min,
    max: bounds.max,
  });
  const [text, setText] = useState("");
  const result = parseDateInput(text, today, {
    relative: allowRelativeInput,
    disableFuture,
    disablePast,
    minDate: bounds.min,
    maxDate: bounds.max,
  });
  const preview = "date" in result ? result.date : undefined;
  const error: DateInputError | undefined =
    "error" in result &&
    result.error !== "empty" &&
    result.error !== "incomplete"
      ? result.error
      : undefined;

  const relative = (date: Date) => {
    const { value: amount, unit } = relativeDistance(date, today);
    return new Intl.RelativeTimeFormat(i18n.language, {
      numeric: unit === "day" ? "auto" : "always",
    }).format(amount, unit);
  };
  const errorText = (code: DateInputError) => {
    switch (code) {
      case "nonexistent":
        return t("date_input_nonexistent");
      case "future":
        return futureErrorText ?? t("date_input_future");
      case "past":
        return t("date_input_past");
      case "before_min":
        return t("date_range_before_min", { date: formatDate(bounds.min) });
      case "after_max":
        return bounds.max
          ? t("date_range_after_max", { date: formatDate(bounds.max) })
          : t("date_input_unrecognised");
      default:
        return t(
          allowRelativeInput
            ? "date_input_unrecognised_relative"
            : "date_input_unrecognised",
        );
    }
  };

  const hintId = `${id}-hint`;
  const hint = preview ? (
    <span className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate">
        {formatDate(preview, { weekday: true })} · {relative(preview)}
      </span>
      <Kbd aria-hidden="true">{t("key_enter")}</Kbd>
      <span className="sr-only">{t("date_input_press_enter")}</span>
    </span>
  ) : error ? (
    errorText(error)
  ) : (
    t(allowRelativeInput ? "date_input_example_relative" : "date_input_example")
  );

  const disabledDays = [
    { before: bounds.min },
    ...(bounds.max ? [{ after: bounds.max }] : []),
  ];

  return (
    <div
      data-slot="date-picker-single"
      className="flex max-w-full flex-col bg-background text-foreground md:w-80"
      // Keys stay in the picker; Escape still closes it.
      onKeyDown={(event) => {
        if (event.key !== "Escape") event.stopPropagation();
      }}
    >
      <div className="px-3 pt-3">
        <label htmlFor={`${id}-input`} className={DATE_FIELD_LABEL_CLASS}>
          {t(
            allowRelativeInput
              ? "date_input_label_relative"
              : "date_input_label",
          )}
        </label>
        <InputGroup>
          <InputGroupInput
            ref={inputRef}
            id={`${id}-input`}
            data-date-input=""
            type="text"
            autoComplete="off"
            placeholder={t(
              allowRelativeInput
                ? "date_input_placeholder_relative"
                : "date_input_placeholder",
            )}
            aria-invalid={!!error}
            aria-describedby={hintId}
            value={text}
            onChange={(event) => {
              const next = event.target.value;
              setText(next);
              const parsed = parseDateInput(next, today, {
                relative: allowRelativeInput,
                disableFuture,
                disablePast,
                minDate: bounds.min,
                maxDate: bounds.max,
              });
              if ("date" in parsed) nav.showDate(parsed.date);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (preview) onPick(preview);
            }}
          />
        </InputGroup>
        <p
          id={hintId}
          aria-live="polite"
          className={cn(
            "mt-1 min-h-5 text-xs",
            error ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {hint}
        </p>
      </div>

      <div
        role="group"
        aria-label={t("date_picker_quick_picks")}
        className="flex flex-wrap gap-1.5 px-3 pt-2"
      >
        {presets.map((preset) => {
          const date = startOfDay(preset.date(today));
          const active = !!value && isSameDay(date, value);
          return (
            <Button
              key={preset.label}
              type="button"
              variant="outline"
              size="sm"
              aria-current={active ? "date" : undefined}
              data-active={active || undefined}
              disabled={!inBounds(date)}
              className="max-md:h-10 data-active:border-primary data-active:bg-primary/5 data-active:text-primary"
              onClick={() => onPick(date)}
            >
              {preset.label}
            </Button>
          );
        })}
      </div>

      <DatePickerCalendar nav={nav} markedDates={[value, preview]}>
        <Calendar
          mode="single"
          month={nav.month}
          onMonthChange={nav.setMonth}
          selected={value}
          // The clicked day, even when it is already selected.
          onSelect={(_, day) => onPick(startOfDay(day))}
          disabled={disabledDays}
          startMonth={bounds.min}
          endMonth={bounds.max}
          {...CALENDAR_DAYS_PROPS}
          modifiers={{
            preview: (day) => !!preview && isSameDay(day, preview),
          }}
          modifiersClassNames={{ preview: PREVIEW_DAY_CLASS }}
        />
      </DatePickerCalendar>

      <DatePickerFooter
        summary={
          <span className="text-muted-foreground">
            {value
              ? t("date_picker_selected", {
                  date: formatDate(value),
                  relative: relative(value),
                })
              : (emptySummaryText ??
                t(
                  disableFuture
                    ? "date_picker_future_blocked"
                    : "date_picker_none_selected",
                ))}
          </span>
        }
      >
        {clearable && (
          <Button
            type="button"
            variant="ghost"
            size="default"
            disabled={!value}
            onClick={() => {
              setText("");
              onClear();
              inputRef.current?.focus();
            }}
          >
            {t("clear")}
          </Button>
        )}
      </DatePickerFooter>
    </div>
  );
}
