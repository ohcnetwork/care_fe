import { isSameDay, startOfDay, subDays, subMonths, subYears } from "date-fns";
import { CalendarDays, Check, ChevronRight } from "lucide-react";
import {
  type AriaAttributes,
  type KeyboardEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
  DATE_PICKER_POPOVER_CLASS,
  DatePickerCalendar,
  DatePickerFooter,
  DatePickerTrigger,
  PREVIEW_DAY_CLASS,
  useCalendarNavigation,
  useDateLabel,
} from "@/components/ui/date-picker-parts";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { InputGroup, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import FilterHeader from "@/components/ui/multi-filter/filterHeader";
import {
  FILTER_DRAWER_ITEM_SELECTOR,
  FilterMenuItem,
  FilterSurfaceContext,
} from "@/components/ui/multi-filter/filterSurface";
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
  /** Rows under the input. Defaults to today back to a year ago. */
  presets?: DatePreset[];
  disableFuture?: boolean;
  disablePast?: boolean;
  minDate?: Date;
  maxDate?: Date;
  placeholder?: string;
  /** Accept durations such as "3 weeks ago" in the input. Default true. */
  allowRelativeInput?: boolean;
  /** Show Clear in the footer. Default true; turn it off for a required date. */
  clearable?: boolean;
  disabled?: boolean;
  /** Replaces "Date can't be in the future", e.g. to name the field. */
  futureErrorText?: string;
  /** The footer's text while no date is selected. */
  emptySummaryText?: string;
  /**
   * The typed input's label, placeholder and the example under it, for a
   * field that says what its date is ("Type when it was prescribed").
   */
  inputCopy?: { label: string; placeholder: string; example: string };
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
 * One date, laid out like the date range filter: a typed date ("14/11/2026",
 * "12 Mar 2025", "3 weeks ago") that Enter saves, then preset rows, then
 * "Custom Date", which opens DateRangePicker's calendar in the same popover.
 * A preset or a calendar day saves and closes.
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
  inputCopy,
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
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const customRef = useRef<HTMLDivElement>(null);
  const defaultPresets = useDefaultPresets();
  const presets = customPresets ?? defaultPresets;
  const [view, setView] = useState<"options" | "calendar">("options");

  const today = startOfDay(new Date());
  const latest = (...dates: (Date | false | undefined)[]) =>
    dates.filter((date): date is Date => !!date).sort((a, b) => +b - +a)[0];
  const earliest = (...dates: (Date | false | undefined)[]) =>
    dates.filter((date): date is Date => !!date).sort((a, b) => +a - +b)[0];
  const boundsFor = (day: Date) => ({
    min: startOfDay(
      latest(EARLIEST_DATE, minDate, disablePast && day) ?? EARLIEST_DATE,
    ),
    max: earliest(maxDate && startOfDay(maxDate), disableFuture && day),
  });
  const bounds = boundsFor(today);
  const inBounds = (date: Date) =>
    date >= bounds.min && (!bounds.max || date <= bounds.max);

  const nav = useCalendarNavigation({
    initial: value ?? today,
    min: bounds.min,
    max: bounds.max,
  });
  const [text, setText] = useState("");
  // A pick that today's bounds no longer allow; see `pick`.
  const [pickError, setPickError] = useState<DateInputError>();
  const parseOptions = {
    relative: allowRelativeInput,
    disableFuture,
    disablePast,
    minDate: bounds.min,
    maxDate: bounds.max,
  };
  const result = parseDateInput(text, today, parseOptions);
  const preview = "date" in result ? result.date : undefined;
  const error: DateInputError | undefined =
    ("error" in result &&
    result.error !== "empty" &&
    result.error !== "incomplete"
      ? result.error
      : undefined) ?? pickError;

  // The panel may have stayed open past midnight, so a pick is checked
  // against the bounds as they are now; one they no longer allow stays open
  // and says why.
  const pick = (date: Date) => {
    const now = startOfDay(new Date());
    const { min, max } = boundsFor(now);
    const problem: DateInputError | undefined =
      date < min
        ? disablePast && date < now
          ? "past"
          : "before_min"
        : max && date > max
          ? disableFuture && date > now
            ? "future"
            : "after_max"
          : undefined;
    if (problem) {
      setPickError(problem);
      return;
    }
    onPick(date);
  };

  // Opening the calendar focuses its selected (or current) day; going back
  // focuses Custom Date.
  const viewChanged = useRef(false);
  useLayoutEffect(() => {
    if (!viewChanged.current) return;
    viewChanged.current = false;
    if (view === "options") {
      customRef.current?.focus({ preventScroll: true });
      return;
    }
    rootRef.current
      ?.querySelector<HTMLButtonElement>('[data-day] button[tabindex="0"]')
      ?.focus({ preventScroll: true });
  }, [view]);
  const showView = (next: "options" | "calendar") => {
    viewChanged.current = true;
    setView(next);
  };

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

  const presetDates = presets.map((preset) => startOfDay(preset.date(today)));
  const customSelected =
    !!value && !presetDates.some((date) => isSameDay(date, value));
  const selectedSummary = value
    ? t("date_picker_selected", {
        date: formatDate(value),
        relative: relative(value),
      })
    : (emptySummaryText ??
      t(
        disableFuture
          ? "date_picker_future_blocked"
          : "date_picker_none_selected",
      ));

  // The rows step with the arrow keys, as the date range filter's do;
  // ArrowDown from the input enters them and ArrowUp from the first leaves.
  const moveThroughRows = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const fromInput = event.target === inputRef.current;
    if (fromInput && event.key !== "ArrowDown") return;
    const rows = Array.from(
      rootRef.current?.querySelectorAll<HTMLElement>(
        FILTER_DRAWER_ITEM_SELECTOR,
      ) ?? [],
    );
    const index = rows.indexOf(event.target as HTMLElement);
    if (!fromInput && index < 0) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && index === 0) {
      inputRef.current?.focus();
      return;
    }
    const next =
      fromInput || event.key === "Home"
        ? 0
        : event.key === "End"
          ? rows.length - 1
          : Math.min(
              rows.length - 1,
              Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)),
            );
    rows[next]?.focus();
  };

  const clearButton = clearable && (
    <Button
      type="button"
      variant="ghost"
      size="default"
      disabled={!value}
      onClick={() => {
        setText("");
        setPickError(undefined);
        onClear();
        if (view === "options") inputRef.current?.focus();
      }}
    >
      {t("clear")}
    </Button>
  );

  const hintId = `${id}-hint`;
  const rowClass = "w-full justify-start px-3 text-sm font-medium";

  return (
    <div
      ref={rootRef}
      data-slot="date-picker-single"
      className="flex max-w-full flex-col bg-background text-foreground md:w-80"
      // Keys stay in the picker; Escape still closes it.
      onKeyDown={(event) => {
        if (event.key !== "Escape") event.stopPropagation();
        if (view === "options") moveThroughRows(event);
      }}
    >
      {view === "calendar" ? (
        <>
          <FilterHeader
            label={t("custom_date")}
            onBack={() => showView("options")}
          />
          <DatePickerCalendar nav={nav} markedDates={[value, preview]}>
            <Calendar
              mode="single"
              month={nav.month}
              onMonthChange={nav.setMonth}
              selected={value}
              // The clicked day, even when it is already selected.
              onSelect={(_, day) => pick(startOfDay(day))}
              disabled={[
                { before: bounds.min },
                ...(bounds.max ? [{ after: bounds.max }] : []),
              ]}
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
              pickError ? (
                <span className="text-destructive">{errorText(pickError)}</span>
              ) : (
                <span className="text-muted-foreground">{selectedSummary}</span>
              )
            }
          >
            {clearButton}
          </DatePickerFooter>
        </>
      ) : (
        <>
          <Field data-invalid={!!error} className="px-3 pt-3">
            <FieldLabel htmlFor={`${id}-input`}>
              {inputCopy?.label ??
                t(
                  allowRelativeInput
                    ? "date_input_label_relative"
                    : "date_input_label",
                )}
            </FieldLabel>
            <InputGroup>
              <InputGroupInput
                ref={inputRef}
                id={`${id}-input`}
                data-date-input=""
                type="text"
                autoComplete="off"
                placeholder={
                  inputCopy?.placeholder ??
                  t(
                    allowRelativeInput
                      ? "date_input_placeholder_relative"
                      : "date_input_placeholder",
                  )
                }
                aria-invalid={!!error}
                aria-describedby={hintId}
                aria-keyshortcuts="ArrowDown"
                value={text}
                onChange={(event) => {
                  const next = event.target.value;
                  setText(next);
                  setPickError(undefined);
                  const parsed = parseDateInput(next, today, parseOptions);
                  if ("date" in parsed) nav.showDate(parsed.date);
                  // A preview that stops parsing gives the calendar back to
                  // the saved date, or today; otherwise it stays where it is.
                  else if (preview) nav.showDate(value ?? today);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  if (preview) pick(preview);
                }}
              />
            </InputGroup>
            {/* One live region, so a hint replacing an error (or the other way)
                is announced; the error itself is not an alert per keystroke. */}
            <div id={hintId} aria-live="polite" className="min-h-6">
              {error ? (
                <FieldError role={undefined}>{errorText(error)}</FieldError>
              ) : (
                <FieldDescription className="flex items-center gap-2">
                  {preview ? (
                    <>
                      <span className="min-w-0 flex-1 truncate">
                        {formatDate(preview, { weekday: true })} ·{" "}
                        {relative(preview)}
                      </span>
                      <Kbd aria-hidden="true">{t("key_enter")}</Kbd>
                      <span className="sr-only">
                        {t("date_input_press_enter")}
                      </span>
                    </>
                  ) : (
                    (inputCopy?.example ??
                    t(
                      allowRelativeInput
                        ? "date_input_example_relative"
                        : "date_input_example",
                    ))
                  )}
                </FieldDescription>
              )}
            </div>
          </Field>
          <FilterSurfaceContext.Provider value="popup">
            <div
              role="menu"
              aria-label={t("date_picker_quick_picks")}
              className="flex flex-col gap-1 p-2"
            >
              {presets.map((preset, index) => {
                const date = presetDates[index];
                const active = !!value && isSameDay(date, value);
                return (
                  <FilterMenuItem
                    key={preset.label}
                    disabled={!inBounds(date)}
                    aria-current={active ? "date" : undefined}
                    className={rowClass}
                    onSelect={() => pick(date)}
                  >
                    {preset.label}
                    <span className="ms-auto text-xs font-normal text-muted-foreground tabular-nums">
                      {formatDate(date)}
                    </span>
                    <Check
                      aria-hidden="true"
                      className={cn(!active && "invisible")}
                    />
                  </FilterMenuItem>
                );
              })}
              <FilterMenuItem
                ref={customRef}
                aria-current={customSelected ? "date" : undefined}
                className={rowClass}
                onSelect={() => showView("calendar")}
              >
                <CalendarDays
                  aria-hidden="true"
                  className="text-muted-foreground"
                />
                {t("custom_date")}
                {customSelected && value && (
                  <span className="ms-auto text-xs font-normal text-muted-foreground tabular-nums">
                    {formatDate(value)}
                  </span>
                )}
                {customSelected && <Check aria-hidden="true" />}
                <ChevronRight
                  aria-hidden="true"
                  className={cn(!customSelected && "ms-auto")}
                />
              </FilterMenuItem>
            </div>
          </FilterSurfaceContext.Provider>
          {clearButton && (
            <DatePickerFooter
              summary={
                <span className="text-muted-foreground">{selectedSummary}</span>
              }
            >
              {clearButton}
            </DatePickerFooter>
          )}
        </>
      )}
    </div>
  );
}
