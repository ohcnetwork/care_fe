import {
  ArrowLeftRight,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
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
  decodeDurationValue,
  DURATION_UNIT_LABELS,
  type DurationView,
  editableTimingBoundsLabel,
  formatDurationLabel,
  formatTimingBounds,
  generateDurationSuggestions,
  initialDurationView,
  nextPeriodStart,
  nextRangeStart,
  nextRangeUnit,
  orderRange,
  parseDurationString,
  parseTypedBounds,
  periodBounds,
  RANGE_UNITS,
  rangeDraftError,
  RangeMeaning,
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
  /** What a range means: as saved, how long the step lasts ("5–7 days");
   *  "order" while a new order is written, which saves it as days of the
   *  order ("Day 4–6"). */
  ranges?: RangeMeaning;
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

/** A row of the list, sized and styled as CareUI's menu rows (and the
 *  frequency list): 44px to tap on a phone, 40px from md. */
const LIST_ROW =
  "relative flex min-h-11 w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground md:min-h-10 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

/** A row of the list: a duration, a range or dates typed, or the way to the
 *  range or dates editor. */
type ListEntry =
  | { kind: "duration"; duration: BoundsDuration; label: string }
  | { kind: "bound"; bound: TimingBounds; label: string }
  | { kind: "range" }
  | { kind: "period" };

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
  ranges = "length",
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

  // The row the keyboard is on; null follows the list: the first duration
  // while typing (Enter takes it), else none.
  const [highlight, setHighlight] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Dates show their years where the short label would read back as others.
  const inputValue = typing
    ? search
    : value
      ? value.type === "range"
        ? formatTimingBounds(value, ranges)
        : editableTimingBoundsLabel(value)
      : "";

  const suggestions = useMemo(() => {
    return generateDurationSuggestions(search)
      .map((s) => ({ label: s.label, decoded: decodeDurationValue(s.value) }))
      .filter(
        (s): s is { label: string; decoded: BoundsDuration } => !!s.decoded,
      );
  }, [search]);

  // "1-3", "12/12 - 20/12": a range or dates typed.
  const typedBounds = useMemo(() => parseTypedBounds(search), [search]);

  const customDuration = useMemo(() => {
    // A number and a unit only: "12/12" is not 12 days.
    if (!/^\d+ ?[a-z]*$/i.test(search.trim())) return null;
    const parsed = parseDurationString(search);
    if (!parsed) return null;
    const n = Number(parsed.value);
    // Reject "0.", decimals and non-positive values at the source.
    if (!Number.isInteger(n) || n <= 0) return null;
    if (suggestions.some((s) => s.decoded.value === parsed.value)) return null;
    return parsed;
  }, [search, suggestions]);

  const entries: ListEntry[] = [
    ...typedBounds.map((bound) => ({
      kind: "bound" as const,
      bound,
      label: formatTimingBounds(bound, ranges),
    })),
    ...(customDuration
      ? [
          {
            kind: "duration" as const,
            duration: customDuration,
            label: t("use_duration", {
              duration: formatDurationLabel(customDuration),
            }),
          },
        ]
      : []),
    ...suggestions.map((s) => ({
      kind: "duration" as const,
      duration: s.decoded,
      label: s.label,
    })),
    { kind: "range" },
    { kind: "period" },
  ];
  // Rows before the range and dates rows.
  const suggestionCount = entries.length - 2;
  const active = highlight ?? (typing && suggestionCount > 0 ? 0 : -1);
  const optionId = (index: number) => `${id}-option-${index}`;
  const listId = `${id}-list`;

  // Keep the row the keyboard is on in view.
  useEffect(() => {
    if (active < 0) return;
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const currentDuration = value?.type === "duration" ? value.value : undefined;
  const isSelected = (d: BoundsDuration) =>
    !!currentDuration &&
    currentDuration.value === d.value &&
    currentDuration.unit === d.unit;
  const isBoundSelected = (bound: TimingBounds) =>
    value?.type === bound.type &&
    formatTimingBounds(value) === formatTimingBounds(bound);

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
    setHighlight(null);
    setTyping(true);
    setSearch(next);
    setView("list");
    setOpen(true);
    if (next.trim() === "") onChange(undefined);
  };

  const commitBound = (bound: TimingBounds) => {
    onChange(bound);
    setOpen(false);
    reset();
  };

  const commitDuration = (d: BoundsDuration) =>
    commitBound({ type: "duration", value: d });

  const commitRange = () => {
    if (!rangeValid) return;
    onChange(orderRange(Number(rLow), Number(rHigh), rUnit));
    setOpen(false);
    reset();
  };

  const commitPeriod = (range: DateRangeValue) => {
    if (!range.from || !range.to) return;
    commitBound(periodBounds(range.from, range.to));
  };

  const openRange = () => {
    seedRange();
    setView("range");
  };

  /** From an editor back to the list, and to the field, where its keys work. */
  const backToList = () => {
    setView("list");
    setHighlight(null);
    inputRef.current?.focus();
  };

  const pick = (entry: ListEntry) => {
    if (entry.kind === "duration") commitDuration(entry.duration);
    else if (entry.kind === "bound") commitBound(entry.bound);
    else if (entry.kind === "range") openRange();
    else setView("period");
  };

  const openList = () => {
    setOpen(true);
    preloadView();
    // On the chosen duration, if one is listed; else the first row.
    const chosen = entries.findIndex(
      (entry) => entry.kind === "duration" && isSelected(entry.duration),
    );
    setHighlight(Math.max(chosen, 0));
  };

  /** ↑ ↓ move through the list (↓ opens it), Enter takes the row. */
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return openList();
      if (view !== "list") return;
      const down = event.key === "ArrowDown";
      setHighlight(
        active < 0
          ? down
            ? 0
            : entries.length - 1
          : (active + (down ? 1 : -1) + entries.length) % entries.length,
      );
    } else if (event.key === "Enter" && open && view === "list") {
      // Not the form the field sits in.
      event.preventDefault();
      if (active >= 0) pick(entries[active]);
    }
  };

  /** A row of the list, as an option of the field's listbox. */
  const optionProps = (index: number) => ({
    id: optionId(index),
    role: "option",
    "aria-selected": index === active,
    "data-index": index,
    "data-highlighted": index === active ? "" : undefined,
    onPointerMove: () => {
      if (index !== active) setHighlight(index);
    },
    // Focus stays in the field, where the list's keys work.
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
  });

  const BoundIcon = value && !typing ? BOUND_ICONS[value.type] : null;

  return (
    <ComboboxInput
      value={inputValue}
      onValueChange={handleValueChange}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setHighlight(null);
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
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={open && view === "list"}
      aria-controls={open && view === "list" ? listId : undefined}
      aria-activedescendant={
        open && view === "list" && active >= 0 ? optionId(active) : undefined
      }
      onKeyDown={handleKeyDown}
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
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={t("duration")}
          // As CareUI's menus and the frequency list: inset rows.
          className="p-1"
        >
          {/* Room for every suggestion (at most seven), so none is cut off. */}
          <div className="overflow-y-auto sm:max-h-72">
            {entries.slice(0, suggestionCount).map((entry, index) =>
              entry.kind === "duration" ? (
                <div
                  {...optionProps(index)}
                  key={`${index}-${entry.duration.value}-${entry.duration.unit}`}
                  onClick={() => commitDuration(entry.duration)}
                  className={cn(LIST_ROW, "pr-8")}
                >
                  {entry.label}
                  {isSelected(entry.duration) && (
                    <Check aria-hidden="true" className="absolute right-2" />
                  )}
                </div>
              ) : entry.kind === "bound" ? (
                <div
                  {...optionProps(index)}
                  key={`${index}-${entry.label}`}
                  onClick={() => commitBound(entry.bound)}
                  className={cn(LIST_ROW, "pr-8")}
                >
                  {/* Range or dates, as the editors' rows below say. */}
                  {entry.bound.type === "period" ? (
                    <CalendarIcon
                      aria-hidden="true"
                      className="text-muted-foreground"
                    />
                  ) : (
                    <ArrowLeftRight
                      aria-hidden="true"
                      className="text-muted-foreground"
                    />
                  )}
                  {entry.label}
                  {isBoundSelected(entry.bound) && (
                    <Check aria-hidden="true" className="absolute right-2" />
                  )}
                </div>
              ) : null,
            )}
            {suggestionCount === 0 && (
              <p className="px-2 py-2 text-sm text-muted-foreground">
                {t("no_duration_found")}
              </p>
            )}
          </div>
          {/* Dedicated, visually distinct range & period actions. */}
          <div aria-hidden="true" className="-mx-1 my-1 h-px bg-border" />
          <div
            {...optionProps(suggestionCount)}
            onClick={openRange}
            className={LIST_ROW}
          >
            <ArrowLeftRight
              aria-hidden="true"
              className="text-muted-foreground"
            />
            <span className="flex-1">{t("duration_set_range")}</span>
            <ChevronRight
              aria-hidden="true"
              className="text-muted-foreground"
            />
          </div>
          <div
            {...optionProps(suggestionCount + 1)}
            onClick={() => setView("period")}
            className={LIST_ROW}
          >
            <CalendarIcon
              aria-hidden="true"
              className="text-muted-foreground"
            />
            <span className="flex-1">{t("duration_set_period")}</span>
            <ChevronRight
              aria-hidden="true"
              className="text-muted-foreground"
            />
          </div>
        </div>
      )}

      {view === "range" && (
        // One block, so the popover's gap doesn't open space under the back row.
        <div className="flex flex-col">
          <Button
            variant="ghost"
            type="button"
            onClick={backToList}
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
                  duration: formatTimingBounds(previous, ranges),
                })}
              </p>
            )}
            <Button type="submit" size="sm" disabled={!rangeValid}>
              {rangeValid
                ? t("set_duration_to", {
                    duration: formatTimingBounds(
                      orderRange(Number(rLow), Number(rHigh), rUnit),
                      ranges,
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
          onBack={backToList}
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
