import { cn } from "@/lib/utils";
import { format } from "date-fns";
import {
  ArrowLeftRight,
  CalendarDays,
  ChevronRight,
  Clock,
} from "lucide-react";
import { ReactNode, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { DrawerBody } from "@/components/ui/drawer";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { drawerList, drawerListRow } from "@/components/ui/popover-list-styles";
import { Separator } from "@/components/ui/separator";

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

import { stepRangeValue } from "@/components/Medicine/DurationInput";

import { MobileDateRangePanel } from "./MobileDateRangePanel";
import { MobileDrawerHeader } from "./MobileDrawerHeader";
import { MobileOptionList } from "./MobileOptionList";
import { MobilePickFooter } from "./MobilePickFooter";
import { MobileSegmentedButtons } from "./MobileSegmentedButtons";

const durationKey = (duration: BoundsDuration) =>
  `${duration.value}-${duration.unit}`;

interface MobileDurationPanelProps {
  value?: TimingBounds;
  view: DurationView;
  onViewChange: (view: DurationView) => void;
  description: string;
  /** Picks a bound (or clears it); the caller closes the drawer. */
  onPick: (next?: TimingBounds) => void;
  /** Closes without changing anything. */
  onClose: () => void;
  onBack?: () => void;
  error?: ReactNode;
  warning?: ReactNode;
  /** The dose before's bound, in a taper: a day range or fixed dates there
   *  continue here, starting where it ends. */
  previous?: TimingBounds;
}

/**
 * The desktop DurationInput's choices on a phone: suggested durations, a
 * typed one, a range of days, or fixed start and end dates.
 */
export function MobileDurationPanel({
  value,
  view,
  onViewChange,
  description,
  onPick,
  onClose,
  onBack,
  error,
  warning,
  previous,
}: MobileDurationPanelProps) {
  const { t } = useTranslation();
  const id = useId();
  const [search, setSearch] = useState("");
  const [low, setLow] = useState(
    value?.type === "range" ? value.value.low.value : nextRangeStart(previous),
  );
  const [high, setHigh] = useState(
    value?.type === "range" ? value.value.high.value : "",
  );
  const [unit, setUnit] = useState<RangeUnit>(() =>
    nextRangeUnit(value?.type === "range" ? value : previous),
  );

  const suggestions = useMemo(
    () =>
      generateDurationSuggestions(search)
        .map((s) => ({ label: s.label, decoded: decodeDurationValue(s.value) }))
        .filter(
          (s): s is { label: string; decoded: BoundsDuration } => !!s.decoded,
        ),
    [search],
  );
  const custom = useMemo(() => {
    const parsed = parseDurationString(search);
    if (!parsed) return null;
    const n = Number(parsed.value);
    if (!Number.isInteger(n) || n <= 0) return null;
    if (suggestions.some((s) => s.decoded.value === parsed.value)) return null;
    return parsed;
  }, [search, suggestions]);

  const rangeBounds = orderRange(Number(low), Number(high), unit);
  const rangeError = rangeDraftError(low, high, unit);
  const rangeErrorId = `${id}-range-error`;
  const rangeValid =
    low !== "" && high !== "" && validateTimingBounds(rangeBounds) === null;

  if (view === "range") {
    return (
      <>
        <MobileDrawerHeader
          title={t("duration_range_title")}
          description={description}
          onBack={() => onViewChange("list")}
          backLabel={t("back")}
        />
        {/* As the list drawers: fields 8px from the drawer's edges, their
            labels 16px in, in line with the title. */}
        <DrawerBody className={cn(drawerList, "flex flex-col gap-4 pt-0")}>
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-low`} className="px-2">
                {t("range_from", { unit: t(`range_unit_${unit}`) })}
              </FieldLabel>
              <Input
                id={`${id}-low`}
                inputMode="numeric"
                enterKeyHint="next"
                placeholder={t("eg_value", { value: 1 })}
                autoFocus={!low}
                aria-invalid={rangeError?.field === "low"}
                aria-describedby={
                  rangeError?.field === "low" ? rangeErrorId : undefined
                }
                value={low}
                onKeyDown={(event) => stepRangeValue(event, low, setLow)}
                aria-keyshortcuts="ArrowUp ArrowDown"
                onChange={(event) =>
                  setLow(event.target.value.replace(/\D/g, ""))
                }
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-high`} className="px-2">
                {t("range_to", { unit: t(`range_unit_${unit}`) })}
              </FieldLabel>
              <Input
                id={`${id}-high`}
                inputMode="numeric"
                enterKeyHint="done"
                placeholder={t("eg_value", { value: 3 })}
                autoFocus={!!low}
                aria-invalid={rangeError?.field === "high"}
                aria-describedby={
                  rangeError?.field === "high" ? rangeErrorId : undefined
                }
                value={high}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && rangeValid) onPick(rangeBounds);
                  stepRangeValue(event, high, setHigh, low);
                }}
                aria-keyshortcuts="ArrowUp ArrowDown"
                onChange={(event) =>
                  setHigh(event.target.value.replace(/\D/g, ""))
                }
              />
            </Field>
          </div>
          {rangeError && (
            <p
              id={rangeErrorId}
              role="alert"
              className="text-destructive -mt-2 px-2 text-sm"
            >
              {t(rangeError.key, rangeError.values)}
            </p>
          )}
          <MobileSegmentedButtons<RangeUnit>
            label={t("unit")}
            value={unit}
            onChange={setUnit}
            options={RANGE_UNITS.map((option) => ({
              value: option,
              label: DURATION_UNIT_LABELS[option].plural,
            }))}
          />
          {previous?.type === "range" && (
            <FieldDescription className="px-2">
              {t("dose_before_runs", {
                duration: formatTimingBounds(previous),
              })}
            </FieldDescription>
          )}
        </DrawerBody>
        <MobilePickFooter
          status={rangeValid ? formatTimingBounds(rangeBounds) : ""}
          onDone={() => rangeValid && onPick(rangeBounds)}
          doneDisabled={!rangeValid}
        />
      </>
    );
  }

  if (view === "period") {
    return (
      <>
        <MobileDrawerHeader
          title={t("duration_set_period")}
          description={description}
          onBack={() => onViewChange("list")}
          backLabel={t("back")}
        />
        <MobileDateRangePanel
          value={
            value?.type === "period"
              ? {
                  from: parseLocalDate(dateOnly(value.value.start)),
                  to: parseLocalDate(dateOnly(value.value.end)),
                }
              : nextPeriodStart(previous)
                ? { from: nextPeriodStart(previous) }
                : undefined
          }
          onApply={({ from, to }) =>
            onPick({
              type: "period",
              value: {
                start: dateOnlyToIso(format(from, "yyyy-MM-dd"))!,
                end: dateOnlyToIso(format(to, "yyyy-MM-dd"), true)!,
              },
            })
          }
        />
      </>
    );
  }

  const current = value?.type === "duration" ? value.value : undefined;
  const options = [
    ...(custom
      ? [
          {
            value: durationKey(custom),
            label: t("use_duration", { duration: formatDurationLabel(custom) }),
          },
        ]
      : []),
    ...suggestions.map((s) => ({
      value: durationKey(s.decoded),
      label: s.label,
    })),
  ];
  const navRows = [
    {
      view: "range" as const,
      icon: ArrowLeftRight,
      label: t("duration_set_range"),
    },
    {
      view: "period" as const,
      icon: CalendarDays,
      label: t("duration_set_period"),
    },
  ];

  return (
    <>
      <MobileDrawerHeader
        title={t("duration")}
        description={description}
        onBack={onBack}
        backLabel={t("back")}
      />
      <div className="mx-auto w-full max-w-lg px-2 pb-2">
        <Input
          type="text"
          inputMode="numeric"
          enterKeyHint="done"
          aria-label={t("duration")}
          placeholder={t("duration_placeholder")}
          value={search}
          onChange={(event) => {
            // Durations are whole numbers, as on desktop.
            if (!event.target.value.includes(".")) {
              setSearch(event.target.value);
            }
          }}
        />
      </div>
      <DrawerBody className={cn(drawerList, "flex flex-col gap-2 pt-0")}>
        {(error || warning) && (
          <div className="flex flex-col gap-2 px-2">
            {error}
            {warning}
          </div>
        )}
        {options.length > 0 ? (
          <MobileOptionList
            label={t("duration")}
            value={current ? durationKey(current) : undefined}
            options={options}
            onSelect={(key) => {
              const picked = decodeDurationValue(key);
              if (picked) onPick({ type: "duration", value: picked });
            }}
          />
        ) : (
          <p
            role="status"
            className="text-muted-foreground py-4 text-center text-sm"
          >
            {/* No typed ranges or dates here: the rows below set them. */}
            {t("no_duration_found_mobile")}
          </p>
        )}
        <Separator className="-mx-2 w-auto" />
        {navRows.map((row) => {
          const Icon = row.icon;
          const active = value?.type === row.view;
          return (
            <Item
              key={row.view}
              asChild
              size="sm"
              className={cn(
                drawerListRow,
                "flex-nowrap text-left active:bg-muted",
              )}
            >
              <button type="button" onClick={() => onViewChange(row.view)}>
                <ItemMedia variant="icon">
                  <Icon aria-hidden="true" />
                </ItemMedia>
                <ItemContent className="min-w-0 gap-0">
                  <ItemTitle className="line-clamp-none">{row.label}</ItemTitle>
                  {active && value && (
                    <span className="text-muted-foreground text-sm">
                      {formatTimingBounds(value)}
                    </span>
                  )}
                </ItemContent>
                <ChevronRight
                  aria-hidden="true"
                  className="text-muted-foreground size-5 shrink-0"
                />
              </button>
            </Item>
          );
        })}
      </DrawerBody>
      <MobilePickFooter
        status={
          value ? (
            <span className="flex items-center gap-1.5">
              <Clock aria-hidden="true" className="size-4 shrink-0" />
              <span className="truncate">{formatTimingBounds(value)}</span>
            </span>
          ) : undefined
        }
        onClear={() => onPick(undefined)}
        clearDisabled={!value}
        onDone={onClose}
      />
    </>
  );
}
