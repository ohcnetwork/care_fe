import { format } from "date-fns";
import {
  ArrowLeftRight,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { ComboboxInput } from "@/components/ui/combobox-input";
import {
  DateRangePicker,
  type DateRangeValue,
} from "@/components/ui/date-range-picker";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  BoundsDuration,
  dateOnly,
  dateOnlyToIso,
  decodeDurationValue,
  DURATION_UNIT_LABELS,
  type DurationView,
  formatDurationLabel,
  formatTimingBounds,
  generateDurationSuggestions,
  initialDurationView,
  nextPeriodStart,
  nextRangeStart,
  nextRangeUnit,
  orderRange,
  parseDurationString,
  RANGE_UNITS,
  rangeDraftError,
  type RangeUnit,
  TimingBounds,
  validateTimingBounds,
} from "@/types/emr/medicationRequest/medicationRequest";
import { parseLocalDate } from "@/Utils/utils";

interface DurationInputProps {
  value?: TimingBounds;
  onChange: (bounds?: TimingBounds) => void;
  disabled?: boolean;
  hasError?: boolean;
  className?: string;
  /** The dose before's bound, in a taper: a day range or fixed dates there
   *  open this one on the same editor, starting where it ends. */
  previous?: TimingBounds;
}

/**
 * ↑ / ↓ in a range box: one more or one less, never below 1. An empty box
 * starts at `empty` (To starts at From).
 */
export function stepRangeValue(
  event: React.KeyboardEvent<HTMLInputElement>,
  value: string,
  set: (next: string) => void,
  empty = "1",
) {
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
  event.preventDefault();
  if (value === "") return set(empty || "1");
  const step = event.key === "ArrowUp" ? 1 : -1;
  set(String(Math.max(1, Number(value) + step)));
}

const BOUND_ICONS = {
  duration: Clock,
  range: ArrowLeftRight,
  period: CalendarIcon,
} as const;

/**
 * Duration field with scheduling bounds — Duration · Range · Period.
 *
 * Built on {@link ComboboxInput}: the field is a native input where the user
 * types a duration ("5 days") and picks from suggestions, exactly like the
 * dosage field. Two dedicated, visually distinct rows switch to a day-range
 * (`bounds_range`, days of the order: "Day 4–6") or fixed start/end dates
 * (`bounds_period`). Reopening a field that already holds a range or period
 * drops straight into that editor, seeded with the current value; an empty one
 * after a dose with a range or dates continues it. The three bounds are
 * mutually exclusive.
 */
export function DurationInput({
  value,
  onChange,
  disabled = false,
  hasError = false,
  className,
  previous,
}: DurationInputProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<DurationView>("list");
  // While the user is actively typing, the field shows their query; otherwise
  // it shows the committed bound's summary.
  const [typing, setTyping] = useState(false);
  const [search, setSearch] = useState("");

  // Range editor drafts: from day, to day (or hour, week, month).
  const [rLow, setRLow] = useState("");
  const [rHigh, setRHigh] = useState("");
  const [rUnit, setRUnit] = useState<RangeUnit>("d");

  const inputValue = typing ? search : value ? formatTimingBounds(value) : "";

  const suggestions = useMemo(() => {
    return generateDurationSuggestions(search)
      .map((s) => ({ label: s.label, decoded: decodeDurationValue(s.value) }))
      .filter(
        (s): s is { label: string; decoded: BoundsDuration } => !!s.decoded,
      );
  }, [search]);

  const customDuration = useMemo(() => {
    const parsed = parseDurationString(search);
    if (!parsed) return null;
    const n = Number(parsed.value);
    // Reject "0.", decimals and non-positive values at the source.
    if (!Number.isInteger(n) || n <= 0) return null;
    if (suggestions.some((s) => s.decoded.value === parsed.value)) return null;
    return parsed;
  }, [search, suggestions]);

  const currentDuration = value?.type === "duration" ? value.value : undefined;
  const isSelected = (d: BoundsDuration) =>
    !!currentDuration &&
    currentDuration.value === d.value &&
    currentDuration.unit === d.unit;

  // Same rule the submit gate enforces, so the editor and validation agree.
  const rangeValid =
    rLow !== "" &&
    rHigh !== "" &&
    validateTimingBounds(orderRange(Number(rLow), Number(rHigh), rUnit)) ===
      null;

  const rangeError = rangeDraftError(rLow, rHigh, rUnit);
  const rangeErrorId = `${id}-range-error`;

  const seedRange = () => {
    setRLow(
      value?.type === "range"
        ? value.value.low.value
        : nextRangeStart(previous),
    );
    setRHigh(value?.type === "range" ? value.value.high.value : "");
    setRUnit(nextRangeUnit(value?.type === "range" ? value : previous));
  };

  const periodValue: DateRangeValue | undefined =
    value?.type === "period"
      ? {
          from: parseLocalDate(dateOnly(value.value.start)),
          to: parseLocalDate(dateOnly(value.value.end)),
        }
      : nextPeriodStart(previous)
        ? { from: nextPeriodStart(previous) }
        : undefined;

  // Preload the editor matching the current bound when the dropdown opens.
  const preloadView = () => {
    if (typing) return setView("list");
    const next = initialDurationView(value, previous);
    if (next === "range") seedRange();
    setView(next);
  };

  // The view stays as it is: the dropdown is still animating out, and going
  // back to the list now would flash it. Opening picks the view again.
  const reset = () => {
    setTyping(false);
    setSearch("");
  };

  const handleValueChange = (next: string) => {
    // Hard-block decimal points (and therefore "0.") in the duration field.
    if (next.includes(".")) return;
    setTyping(true);
    setSearch(next);
    setView("list");
    setOpen(true);
    if (next.trim() === "") onChange(undefined);
  };

  const commitDuration = (d: BoundsDuration) => {
    onChange({ type: "duration", value: d });
    setOpen(false);
    reset();
  };

  const commitRange = () => {
    if (!rangeValid) return;
    onChange(orderRange(Number(rLow), Number(rHigh), rUnit));
    setOpen(false);
    reset();
  };

  const commitPeriod = (range: DateRangeValue) => {
    if (!range.from || !range.to) return;
    onChange({
      type: "period",
      value: {
        start: dateOnlyToIso(format(range.from, "yyyy-MM-dd")),
        end: dateOnlyToIso(format(range.to, "yyyy-MM-dd"), true),
      },
    });
    setOpen(false);
    reset();
  };

  const BoundIcon = value && !typing ? BOUND_ICONS[value.type] : null;

  return (
    <ComboboxInput
      value={inputValue}
      onValueChange={handleValueChange}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) preloadView();
        else reset();
      }}
      inputRef={inputRef}
      type="text"
      inputMode="numeric"
      placeholder={t("duration_placeholder")}
      disabled={disabled}
      aria-invalid={hasError}
      aria-label={t("duration")}
      drawerOnMobile
      title={t("duration")}
      onFocus={() => inputRef.current?.select()}
      contentClassName={cn(
        // The popover transitions every property: a view of another width
        // would grow into place, its first frames squeezed into the old one.
        "max-w-[calc(100vw-2rem)] transition-none",
        view === "period"
          ? "w-80 max-h-(--available-height) overflow-y-auto"
          : "w-72",
      )}
      className={cn(
        "text-sm",
        BoundIcon && "pl-9",
        hasError && "border-red-500",
        className,
      )}
      startAdornment={
        BoundIcon ? (
          <BoundIcon className="pointer-events-none absolute ml-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        ) : null
      }
    >
      {view === "list" && (
        <>
          {/* Room for every suggestion (at most seven), so none is cut off. */}
          <div className="sm:max-h-72 overflow-y-auto py-1">
            {customDuration && (
              <Button
                variant="ghost"
                type="button"
                onClick={() => commitDuration(customDuration)}
                className="justify-start whitespace-normal flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm hover:bg-accent"
              >
                {t("use_duration", {
                  duration: formatDurationLabel(customDuration),
                })}
              </Button>
            )}
            {suggestions.map((s) => (
              <Button
                variant="ghost"
                type="button"
                key={`${s.decoded.value}-${s.decoded.unit}`}
                onClick={() => commitDuration(s.decoded)}
                className={cn(
                  "justify-start whitespace-normal",
                  cn(
                    "flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-accent",
                    isSelected(s.decoded) && "bg-accent",
                  ),
                )}
              >
                {s.label}
                {isSelected(s.decoded) && (
                  <Check className="size-3.5 shrink-0 text-primary" />
                )}
              </Button>
            ))}
            {!customDuration && suggestions.length === 0 && (
              <div className="px-3.5 py-2 text-sm text-muted-foreground">
                {t("no_duration_found")}
              </div>
            )}
          </div>
          {/* Dedicated, visually distinct range & period actions. */}
          <div className="border-t py-1">
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                seedRange();
                setView("range");
              }}
              className="justify-start whitespace-normal flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-muted-foreground hover:bg-accent"
            >
              <ArrowLeftRight className="size-4 shrink-0" />
              <span className="flex-1">{t("duration_set_range")}</span>
              <ChevronRight className="size-3.5 shrink-0" />
            </Button>
            <Button
              variant="ghost"
              type="button"
              onClick={() => setView("period")}
              className="justify-start whitespace-normal flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-muted-foreground hover:bg-accent"
            >
              <CalendarIcon className="size-4 shrink-0" />
              <span className="flex-1">{t("duration_set_period")}</span>
              <ChevronRight className="size-3.5 shrink-0" />
            </Button>
          </div>
        </>
      )}

      {view === "range" && (
        // One block, so the popover's gap doesn't open space under the back row.
        <div className="flex flex-col">
          <Button
            variant="ghost"
            type="button"
            onClick={() => setView("list")}
            className="justify-start whitespace-normal flex w-full items-center gap-2 border-b px-3 py-2.5 text-left text-sm font-medium"
          >
            <ChevronLeft className="size-4 text-muted-foreground" />
            {t("duration_range_title")}
          </Button>
          <form
            className="flex flex-col gap-3 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              // Submit bubbles through the popover's portal in React: keep it
              // from reaching a form the field sits in.
              event.stopPropagation();
              commitRange();
            }}
          >
            <div className="grid grid-cols-3 gap-2">
              <Field className="gap-1.5">
                <FieldLabel htmlFor={`${id}-from`}>
                  {t("range_from", {
                    unit: t(`range_unit_${rUnit}`),
                  })}
                </FieldLabel>
                <Input
                  id={`${id}-from`}
                  inputMode="numeric"
                  placeholder={t("eg_value", { value: 1 })}
                  autoFocus={!rLow}
                  aria-invalid={rangeError?.field === "low"}
                  aria-describedby={
                    rangeError?.field === "low" ? rangeErrorId : undefined
                  }
                  value={rLow}
                  onKeyDown={(e) => stepRangeValue(e, rLow, setRLow)}
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  onChange={(e) => setRLow(e.target.value.replace(/\D/g, ""))}
                  className="text-sm tabular-nums"
                />
              </Field>
              <Field className="gap-1.5">
                <FieldLabel htmlFor={`${id}-to`}>
                  {t("range_to", { unit: t(`range_unit_${rUnit}`) })}
                </FieldLabel>
                <Input
                  id={`${id}-to`}
                  inputMode="numeric"
                  placeholder={t("eg_value", { value: 3 })}
                  autoFocus={!!rLow}
                  aria-invalid={rangeError?.field === "high"}
                  aria-describedby={
                    rangeError?.field === "high" ? rangeErrorId : undefined
                  }
                  value={rHigh}
                  onKeyDown={(e) => stepRangeValue(e, rHigh, setRHigh, rLow)}
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  onChange={(e) => setRHigh(e.target.value.replace(/\D/g, ""))}
                  className="text-sm tabular-nums"
                />
              </Field>
              <Field className="gap-1.5">
                <FieldLabel htmlFor={`${id}-unit`}>{t("unit")}</FieldLabel>
                <Select
                  value={rUnit}
                  onValueChange={(unit: RangeUnit) => setRUnit(unit)}
                >
                  <SelectTrigger id={`${id}-unit`} className="w-full text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RANGE_UNITS.map((unit) => (
                      <SelectItem key={unit} value={unit}>
                        {DURATION_UNIT_LABELS[unit].plural}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {rangeError && (
              <p
                id={rangeErrorId}
                role="alert"
                className="text-xs text-destructive"
              >
                {t(rangeError.key, rangeError.values)}
              </p>
            )}
            {previous?.type === "range" && (
              <p className="text-xs text-muted-foreground">
                {t("dose_before_runs", {
                  duration: formatTimingBounds(previous),
                })}
              </p>
            )}
            <Button type="submit" size="sm" disabled={!rangeValid}>
              {rangeValid
                ? t("set_duration_to", {
                    duration: formatTimingBounds(
                      orderRange(Number(rLow), Number(rHigh), rUnit),
                    ),
                  })
                : t("set_range")}
            </Button>
          </form>
        </div>
      )}

      {view === "period" && (
        <DateRangePicker
          variant="panel"
          title={t("custom_date_range")}
          onBack={() => setView("list")}
          autoFocus
          allowOpenEnded={false}
          value={periodValue}
          onApply={commitPeriod}
          className="md:w-full"
        />
      )}
    </ComboboxInput>
  );
}
