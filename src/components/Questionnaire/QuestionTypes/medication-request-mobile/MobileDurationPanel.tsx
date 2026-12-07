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
import { Separator } from "@/components/ui/separator";

import {
  BoundsDuration,
  dateOnly,
  dateOnlyToIso,
  decodeDurationValue,
  DURATION_UNIT_LABELS,
  formatDurationLabel,
  formatTimingBounds,
  generateDurationSuggestions,
  parseDurationString,
  TimingBounds,
  validateTimingBounds,
} from "@/types/emr/medicationRequest/medicationRequest";
import { parseLocalDate } from "@/Utils/utils";

import { MobileDateRangePanel } from "./MobileDateRangePanel";
import { MobileDrawerHeader } from "./MobileDrawerHeader";
import { MobileOptionList } from "./MobileOptionList";
import { MobilePickFooter } from "./MobilePickFooter";
import { MobileSegmentedButtons } from "./MobileSegmentedButtons";

export type DurationView = "list" | "range" | "period";

// The desktop range editor offers day-granularity units only.
const RANGE_UNITS = ["d", "wk", "mo"] as const;
type RangeUnit = (typeof RANGE_UNITS)[number];

const durationKey = (duration: BoundsDuration) =>
  `${duration.value}-${duration.unit}`;

/** Where a duration opens: in the editor of the bound it already holds. */
export function initialDurationView(value?: TimingBounds): DurationView {
  if (value?.type === "range") return "range";
  if (value?.type === "period") return "period";
  return "list";
}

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
}: MobileDurationPanelProps) {
  const { t } = useTranslation();
  const id = useId();
  const [search, setSearch] = useState("");
  const [low, setLow] = useState(
    value?.type === "range" ? value.value.low.value : "5",
  );
  const [high, setHigh] = useState(
    value?.type === "range" ? value.value.high.value : "7",
  );
  const [unit, setUnit] = useState<RangeUnit>(
    value?.type === "range" ? (value.value.high.unit as RangeUnit) : "d",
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

  const rangeBounds: TimingBounds = {
    type: "range",
    value: {
      low: { value: String(Number(low)), unit },
      high: { value: String(Number(high)), unit },
    },
  };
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
        <DrawerBody className="flex flex-col gap-4 pt-0">
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-low`}>{t("start")}</FieldLabel>
              <Input
                id={`${id}-low`}
                inputMode="numeric"
                enterKeyHint="next"
                value={low}
                onChange={(event) =>
                  setLow(event.target.value.replace(/\D/g, ""))
                }
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-high`}>{t("end")}</FieldLabel>
              <Input
                id={`${id}-high`}
                inputMode="numeric"
                enterKeyHint="done"
                value={high}
                onChange={(event) =>
                  setHigh(event.target.value.replace(/\D/g, ""))
                }
              />
            </Field>
          </div>
          <MobileSegmentedButtons<RangeUnit>
            label={t("duration")}
            value={unit}
            onChange={setUnit}
            options={RANGE_UNITS.map((option) => ({
              value: option,
              label: DURATION_UNIT_LABELS[option].plural,
            }))}
          />
          <FieldDescription>
            {t("duration_range_help", {
              low: low || "—",
              high: high || "—",
              unit: DURATION_UNIT_LABELS[unit].plural,
            })}
          </FieldDescription>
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
      <div className="mx-auto w-full max-w-lg px-4 pb-2">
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
      <DrawerBody className="flex flex-col gap-2 pt-0">
        {error}
        {warning}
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
            {t("no_duration_found")}
          </p>
        )}
        <Separator />
        {navRows.map((row) => {
          const Icon = row.icon;
          const active = value?.type === row.view;
          return (
            <Item
              key={row.view}
              asChild
              size="sm"
              className="min-h-12 flex-nowrap text-left active:bg-muted"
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
