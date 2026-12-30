import {
  differenceInCalendarDays,
  format,
  isSameMonth,
  isValid,
  startOfDay,
} from "date-fns";
import {
  type AriaAttributes,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  EARLIEST_DATE,
  parseDateInput,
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import FilterHeader from "@/components/ui/multi-filter/filterHeader";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { SegmentedDateInput } from "@/components/ui/segmented-date-input";
import { cn } from "@/lib/utils";

export interface DateRangeValue {
  from?: Date;
  to?: Date;
}

export interface DateRangePickerProps {
  variant?: "panel" | "popover";
  value?: DateRangeValue;
  onApply: (range: DateRangeValue) => void;
  minDate?: Date;
  maxDate?: Date;
  allowOpenEnded?: boolean;
  title?: string;
  onBack?: () => void;
  /** Focus the start date when a `panel` mounts; popovers always do this on open. */
  autoFocus?: boolean;
  placeholder?: string;
  className?: string;
  /** Forwarded to the popover trigger so `FormControl` can label and describe it. */
  id?: string;
  /** Names the popover trigger; the current range is appended to this label. */
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: AriaAttributes["aria-invalid"];
  /** Lets a `panel` host apply the draft when it closes, as the popover does. */
  ref?: Ref<DateRangePickerHandle>;
}

export interface DateRangePickerHandle {
  /**
   * The draft to apply when the picker closes for any reason except Escape:
   * a complete, valid range that differs from `value`, otherwise undefined.
   */
  readonly dismissRange?: DateRangeValue;
}

type Edge = "from" | "to";
type FieldText = Record<Edge, string>;

const fieldDate = (date?: Date) => (date ? format(date, "dd/MM/yyyy") : "");
const localDate = (date?: Date) =>
  date && isValid(date) ? startOfDay(date) : undefined;
const sameDay = (a?: Date, b?: Date) =>
  localDate(a)?.getTime() === localDate(b)?.getTime();

/** The numeric forms only: no month names, dates without a year, or durations. */
function parseDate(text: string): Date | undefined {
  const result = parseDateInput(text, new Date(), {
    relative: false,
    loose: false,
  });
  return "date" in result ? result.date : undefined;
}

function maskDate(next: string, previous: string) {
  if (previous.endsWith("/") && next === `${previous}/`) return previous;
  if (next.length <= previous.length) return next;
  if (/^\d{2}$/.test(next) || /^\d{2}\/\d{2}$/.test(next)) {
    return `${next}/`;
  }
  if (/^\d{8}$/.test(next)) {
    return `${next.slice(0, 2)}/${next.slice(2, 4)}/${next.slice(4)}`;
  }
  return next;
}

function hasFullYear(text: string) {
  return /^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(text) || /^\d{8}$/.test(text);
}

function rangeText(
  range: DateRangeValue,
  dateLabel: (date: Date, year?: boolean) => string,
) {
  if (!range.from || !range.to) return "";
  return `${dateLabel(range.from, range.from.getFullYear() !== range.to.getFullYear())} – ${dateLabel(range.to)}`;
}

/**
 * A local-date range editor. Apply commits any valid draft. Closing the
 * picker for any reason except Escape applies a complete, changed range:
 * popovers do this themselves; `panel` hosts read `dismissRange` via `ref`.
 */
export function DateRangePicker({
  variant = "popover",
  className,
  id,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  ref,
  ...props
}: DateRangePickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<DateRangePickerHandle>(null);
  useImperativeHandle(
    ref,
    () => ({
      get dismissRange() {
        return panelRef.current?.dismissRange;
      },
    }),
    [],
  );
  const formatDate = useDateLabel();
  const dateLabel = (date: Date, year = true) => formatDate(date, { year });
  const { from, to } = props.value ?? {};
  const label =
    from && to
      ? rangeText({ from, to }, dateLabel)
      : from
        ? t("date_range_on_or_after", { date: dateLabel(from) })
        : to
          ? t("date_range_on_or_before", { date: dateLabel(to) })
          : (props.placeholder ?? t("select_date_range"));
  const panel = (
    <RangePanel
      key={`${from?.getTime() ?? ""}:${to?.getTime() ?? ""}:${props.minDate?.getTime() ?? ""}:${props.maxDate?.getTime() ?? ""}`}
      {...props}
      ref={panelRef}
      className={variant === "panel" ? className : undefined}
      onApply={(range) => {
        props.onApply(range);
        setOpen(false);
      }}
    />
  );
  if (variant === "panel") return panel;
  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        if (!next && details.reason !== "escape-key") {
          const range = panelRef.current?.dismissRange;
          if (range) props.onApply(range);
        }
        setOpen(next);
      }}
    >
      <DatePickerTrigger
        id={id}
        label={label}
        empty={!from && !to}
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
            'input[data-range-edge="from"]',
          ) ?? false
        }
        className={DATE_PICKER_POPOVER_CLASS}
      >
        {open && panel}
      </PopoverContent>
    </Popover>
  );
}

function RangePanel({
  value,
  onApply,
  minDate,
  maxDate,
  allowOpenEnded = true,
  title,
  onBack,
  autoFocus,
  className,
  ref,
}: Omit<DateRangePickerProps, "variant" | "placeholder">) {
  const { t } = useTranslation();
  const formatDate = useDateLabel();
  const id = useId();
  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const applyRef = useRef<HTMLButtonElement>(null);
  const initial = { from: localDate(value?.from), to: localDate(value?.to) };
  const [range, setRange] = useState<DateRangeValue>(initial);
  // A commit can trigger another field's blur commit within one event,
  // before React re-renders, so handlers read the latest draft from here.
  const latestRange = useRef<DateRangeValue>(initial);
  const saveRange = (next: DateRangeValue) => {
    latestRange.current = next;
    setRange(next);
  };
  const [text, setText] = useState<FieldText>({
    from: fieldDate(initial.from),
    to: fieldDate(initial.to),
  });
  const [errors, setErrors] = useState<FieldText>({ from: "", to: "" });
  // Opened on a start alone (where a range has to begin), End is next.
  const [activeEdge, setActiveEdge] = useState<Edge>(
    initial.from && !initial.to ? "to" : "from",
  );
  const [hovered, setHovered] = useState<Date>();
  // Only End previews a range. Remember the pointer while choosing Start
  // in case the user tabs to End without moving it.
  const lastHover = useRef<Date | undefined>(undefined);
  const trackHover = (day: Date | undefined) => {
    lastHover.current = day;
    if (activeEdge === "to") setHovered(day);
  };
  const activate = (edge: Edge) => {
    setActiveEdge(edge);
    if (edge === "to") setHovered(lastHover.current);
  };

  useEffect(() => {
    if (!autoFocus) return;
    (latestRange.current.from && !latestRange.current.to
      ? toRef
      : fromRef
    ).current?.focus();
  }, [autoFocus]);
  // Apply may only become enabled once the completed range renders.
  const focusApply = useRef(false);
  useLayoutEffect(() => {
    if (!focusApply.current) return;
    focusApply.current = false;
    applyRef.current?.focus({ preventScroll: true });
  });
  const minimum = minDate?.getTime();
  const maximum = maxDate?.getTime();
  const bounds = useMemo(
    () => ({
      min: localDate(minimum === undefined ? undefined : new Date(minimum)),
      max: localDate(maximum === undefined ? undefined : new Date(maximum)),
    }),
    [minimum, maximum],
  );
  const today = startOfDay(new Date());
  const nav = useCalendarNavigation({
    initial: initial.from ?? initial.to ?? today,
    min: bounds.min,
    max: bounds.max,
  });
  const { month, view, showDate } = nav;
  // Set while a day click moves focus to End, so the calendar stays put.
  const keepMonth = useRef(false);

  const dateLabel = (date: Date, includeYear = true) =>
    formatDate(date, { year: includeYear });
  const validate = (input: string) => {
    if (!input.trim()) return "";
    const date = parseDate(input);
    if (!date) return t("date_format_hint_dd_mm_yyyy");
    if (bounds.min && date < bounds.min) {
      return t("date_range_before_min", { date: dateLabel(bounds.min) });
    }
    if (bounds.max && date > bounds.max) {
      return t("date_range_after_max", { date: dateLabel(bounds.max) });
    }
    return "";
  };
  const updateRange = (next: DateRangeValue) => {
    saveRange(next);
    setText({ from: fieldDate(next.from), to: fieldDate(next.to) });
    setErrors({ from: "", to: "" });
    trackHover(undefined);
  };
  const commit = (edge: Edge, input: string) => {
    const error = validate(input);
    setErrors((previous) => ({ ...previous, [edge]: error }));
    if (error) return false;
    const date = parseDate(input);
    const current = latestRange.current;
    let next = { ...current, [edge]: date };
    if (next.from && next.to && next.to < next.from) {
      next = { from: next.to, to: next.from };
    }
    saveRange(next);
    setText((previous) => ({
      ...previous,
      [edge]: fieldDate(next[edge]),
      ...(next.from !== current.from && edge === "to"
        ? { from: fieldDate(next.from) }
        : {}),
      ...(next.to !== current.to && edge === "from"
        ? { to: fieldDate(next.to) }
        : {}),
    }));
    // Blur re-commits unchanged text; moving the month then would swallow a day click.
    if (date && !sameDay(date, current[edge])) showDate(date);
    return true;
  };
  const handleDay = (day: Date) => {
    const date = startOfDay(day);
    const current = latestRange.current;
    if (activeEdge === "from") {
      updateRange({
        from: date,
        to: current.to && current.to >= date ? current.to : undefined,
      });
      activate("to");
      keepMonth.current = true;
      toRef.current?.focus({ preventScroll: true });
      keepMonth.current = false;
    } else if (current.from && date < current.from && current.to) {
      updateRange({ from: date, to: current.to });
    } else {
      // Picking End before Start swaps them, as typing an earlier End does.
      updateRange(
        current.from && date < current.from
          ? { from: date, to: current.from }
          : { ...current, to: date },
      );
      focusApply.current = true;
    }
  };
  const parsedRange = {
    from: parseDate(text.from),
    to: parseDate(text.to),
  };
  const canApply =
    !errors.from &&
    !errors.to &&
    !validate(text.from) &&
    !validate(text.to) &&
    (allowOpenEnded
      ? !!(parsedRange.from || parsedRange.to)
      : !!(parsedRange.from && parsedRange.to));
  const pendingRange = !canApply
    ? undefined
    : parsedRange.from && parsedRange.to && parsedRange.from > parsedRange.to
      ? { from: parsedRange.to, to: parsedRange.from }
      : parsedRange;
  // Only a complete range applies on dismissal; a lone date may be mid-selection.
  const dismissRange =
    pendingRange?.from &&
    pendingRange.to &&
    !(
      sameDay(pendingRange.from, value?.from) &&
      sameDay(pendingRange.to, value?.to)
    )
      ? pendingRange
      : undefined;
  useImperativeHandle(ref, () => ({ dismissRange }));
  const summary =
    range.from && range.to
      ? rangeText(range, dateLabel)
      : range.from
        ? t("date_range_on_or_after", { date: dateLabel(range.from) })
        : range.to
          ? t("date_range_on_or_before", { date: dateLabel(range.to) })
          : t("pick_start_date");
  const preview =
    activeEdge === "to" && range.from && hovered
      ? {
          from: range.from < hovered ? range.from : hovered,
          to: range.from < hovered ? hovered : range.from,
        }
      : undefined;
  const disabled = [
    { before: bounds.min ?? EARLIEST_DATE },
    ...(bounds.max ? [{ after: bounds.max }] : []),
  ];
  return (
    <div
      data-slot="date-range-picker"
      className={cn(
        "flex md:w-80 max-w-full flex-col bg-background text-foreground",
        className,
      )}
      onKeyDown={(event) => {
        if (event.key !== "Escape") event.stopPropagation();
      }}
    >
      {onBack ? (
        <FilterHeader label={title ?? t("custom_date_range")} onBack={onBack} />
      ) : title ? (
        <div className="border-b px-3 py-2 text-sm font-medium">{title}</div>
      ) : null}
      <div className="grid gap-2 px-3 pt-3 md:grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))]">
        {(["from", "to"] as const).map((edge) => (
          <Field key={edge} data-invalid={!!errors[edge]} className="min-w-0">
            <FieldLabel htmlFor={`${id}-${edge}`}>
              {t(edge === "from" ? "start_date" : "end_date")}
            </FieldLabel>
            <SegmentedDateInput
              inputRef={edge === "from" ? fromRef : toRef}
              id={`${id}-${edge}`}
              edge={edge}
              label={t(edge === "from" ? "start_date" : "end_date")}
              value={text[edge]}
              minDate={bounds.min}
              maxDate={bounds.max}
              active={activeEdge === edge}
              invalid={!!errors[edge]}
              describedBy={errors[edge] ? `${id}-${edge}-error` : undefined}
              onFocus={() => {
                activate(edge);
                const date = latestRange.current[edge];
                if (
                  date &&
                  !keepMonth.current &&
                  (view !== "days" || !isSameMonth(date, month))
                ) {
                  showDate(date);
                }
              }}
              onChange={(value) => {
                const next = maskDate(value, text[edge]);
                setText((previous) => ({ ...previous, [edge]: next }));
                setErrors((previous) => ({ ...previous, [edge]: "" }));
                if (hasFullYear(next) || !next) commit(edge, next);
              }}
              onCommit={(value) => commit(edge, value)}
              onEnter={() => {
                if (edge === "from") {
                  activate("to");
                  toRef.current?.focus();
                } else {
                  applyRef.current?.focus();
                }
              }}
            />
            {errors[edge] && (
              <FieldError id={`${id}-${edge}-error`}>{errors[edge]}</FieldError>
            )}
          </Field>
        ))}
      </div>
      <DatePickerCalendar
        nav={nav}
        markedDates={[range.from, range.to]}
        onNavigate={() => trackHover(undefined)}
        onMouseLeave={() => trackHover(undefined)}
      >
        <Calendar
          mode="range"
          month={month}
          onMonthChange={nav.setMonth}
          selected={{ from: range.from, to: range.to }}
          // onSelect (not onDayClick) keeps DayPicker's selection controlled by this draft.
          onSelect={(_, day) => handleDay(day)}
          onDayMouseEnter={(day, modifiers) => {
            if (!modifiers.disabled) trackHover(startOfDay(day));
          }}
          disabled={disabled}
          startMonth={bounds.min}
          endMonth={bounds.max}
          {...CALENDAR_DAYS_PROPS}
          modifiers={{
            preview: (day) =>
              !!preview && day >= preview.from && day <= preview.to,
          }}
          modifiersClassNames={{ preview: PREVIEW_DAY_CLASS }}
        />
      </DatePickerCalendar>
      <DatePickerFooter
        summary={
          <>
            <div>{summary}</div>
            {range.from && range.to ? (
              <div className="mt-0.5 text-muted-foreground">
                {t("count_days", {
                  count: differenceInCalendarDays(range.to, range.from) + 1,
                })}
              </div>
            ) : range.from ? (
              <div className="mt-0.5 text-muted-foreground">
                {t("pick_end_date")}
              </div>
            ) : null}
          </>
        }
      >
        <Button
          ref={applyRef}
          type="button"
          variant="primary"
          size="default"
          disabled={!canApply}
          onClick={() => {
            if (pendingRange) onApply(pendingRange);
          }}
        >
          {t("apply")}
        </Button>
      </DatePickerFooter>
    </div>
  );
}
