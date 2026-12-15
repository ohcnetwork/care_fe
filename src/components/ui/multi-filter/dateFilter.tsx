import { format, isSameDay, isValid } from "date-fns";
import type { TFunction } from "i18next";
import { CalendarDays, Check, ChevronRight } from "lucide-react";
import {
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import {
  DateRangePicker,
  type DateRangePickerHandle,
} from "@/components/ui/date-range-picker";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import FilterFooter from "./filterFooter";
import FilterHeader from "./filterHeader";
import {
  FilterMenuItem,
  FilterSurfaceContext,
  useFilterSurface,
} from "./filterSurface";
import NavigationHelper from "./utils/navigation-helper";
import useMultiFilterNavigationShortcuts from "./utils/useMultiFilterNavigationShortcuts";
import {
  DateFilterMeta,
  DateRangeOption,
  FilterConfig,
  FilterDateRange,
  FilterValues,
  isSameDateRange,
  longDateRangeOptions,
} from "./utils/Utils";

function DateRangeOptions({
  options,
  handleBack,
  handleClose,
  setView,
  isCustomDateRangeSelected,
  filter,
  handleDateRangeSelect,
  isSameRange,
  hasSelection,
  onClear,
}: {
  options: DateRangeOption[];
  handleBack?: () => void;
  handleClose?: () => void;
  setView: (view: "options" | "custom") => void;
  isCustomDateRangeSelected: boolean;
  filter: FilterConfig;
  handleDateRangeSelect: (option: DateRangeOption) => void;
  isSameRange: (option: DateRangeOption) => boolean;
  hasSelection: boolean;
  onClear?: () => void;
}) {
  const { t } = useTranslation();
  const [focusItemRef, setFocusItemRef] = useState<HTMLDivElement | null>(null);
  const { focusItemIndex, setFocusItemIndex } =
    useMultiFilterNavigationShortcuts(options.length + 1, handleBack);

  useEffect(() => {
    if (focusItemRef) {
      focusItemRef.focus();
    }
  }, [focusItemRef]);

  return (
    <>
      {(handleBack || handleClose) && (
        <FilterHeader
          label={t(filter.label)}
          icon={filter.icon}
          onBack={handleBack}
          onClose={handleClose}
        />
      )}
      <div className="flex flex-col gap-1 p-2">
        {options.map((option, index) => (
          <FilterMenuItem
            key={index}
            ref={index === focusItemIndex ? setFocusItemRef : null}
            onFocus={() => setFocusItemIndex(index)}
            onSelect={() => handleDateRangeSelect(option)}
            aria-current={isSameRange(option) || undefined}
            className="w-full justify-start px-3 font-medium text-sm text-gray-950"
          >
            {option.count
              ? t(option.label, { count: option.count })
              : t(option.label)}
            {isSameRange(option) && (
              <Check aria-hidden="true" className="ms-auto" />
            )}
          </FilterMenuItem>
        ))}
        <FilterMenuItem
          ref={options.length === focusItemIndex ? setFocusItemRef : null}
          aria-current={isCustomDateRangeSelected || undefined}
          className="w-full justify-start px-3 font-medium text-sm text-gray-950"
          onSelect={() => setView("custom")}
          onFocus={() => setFocusItemIndex(options.length)}
        >
          {t("custom_date_range")}
          {isCustomDateRangeSelected && (
            <Check aria-hidden="true" className="ms-auto" />
          )}
          <ChevronRight
            aria-hidden="true"
            className={cn(!isCustomDateRangeSelected && "ms-auto")}
          />
        </FilterMenuItem>
      </div>
      {handleClose ? (
        // No Done: picking a preset, or applying a custom range, closes.
        <FilterFooter
          multiple={false}
          selectedCount={hasSelection ? 1 : 0}
          onClear={onClear}
        />
      ) : (
        <NavigationHelper isActiveFilter={true} />
      )}
    </>
  );
}

export interface DateFilterHandle {
  /** Applies a complete custom range left without pressing Apply. */
  applyDraft: () => void;
}

/** Menus hosting the date filter call this so closing, except by Escape, applies the draft. */
export const applyDateDraftOnClose = (
  draftRef: { current: DateFilterHandle | null },
  open: boolean,
  details: { reason: string },
) => {
  if (!open && details.reason !== "escape-key") draftRef.current?.applyDraft();
};

export default function RenderDateFilter({
  filter,
  selected,
  onFilterChange,
  handleBack,
  handleClose,
  defaultView,
  ref,
}: {
  filter: FilterConfig;
  selected: FilterDateRange;
  onFilterChange: (filterKey: string, values: FilterValues) => void;
  handleBack?: () => void;
  handleClose?: () => void;
  defaultView?: "options" | "custom";
  ref?: Ref<DateFilterHandle>;
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<"options" | "custom">(
    defaultView || "options",
  );
  const pickerRef = useRef<DateRangePickerHandle>(null);
  const surface = useFilterSurface();
  useImperativeHandle(ref, () => ({
    applyDraft: () => {
      const range = pickerRef.current?.dismissRange;
      if (range) onFilterChange(filter.key, range);
    },
  }));
  const meta = filter.meta as DateFilterMeta;
  const options = meta?.presetOptions || longDateRangeOptions;

  const handleDateRangeSelect = (option: DateRangeOption) => {
    const { from, to } = option.getDateRange();
    onFilterChange(filter.key, { from, to });
  };

  const isSameRange = (option: DateRangeOption) =>
    isSameDateRange(selected, option.getDateRange());

  const isCustomDateRangeSelected =
    selected.from || selected.to
      ? !options.some((option) => isSameRange(option))
      : false;

  return (
    <div
      className={cn(
        surface === "drawer" &&
          "min-h-0 flex-1 overflow-y-auto overscroll-contain",
      )}
    >
      {view == "custom" ? (
        <DateRangePicker
          ref={pickerRef}
          variant="panel"
          title={t("custom_date_range")}
          onBack={() => setView("options")}
          autoFocus
          value={selected}
          minDate={meta?.minDate}
          maxDate={meta?.maxDate}
          // Applying closes the picker; the calendar stays on screen while
          // it fades out rather than switching back to the presets.
          onApply={(range) => onFilterChange(filter.key, range)}
        />
      ) : (
        <DateRangeOptions
          options={options}
          handleBack={handleBack}
          handleClose={handleClose}
          setView={setView}
          isCustomDateRangeSelected={isCustomDateRangeSelected}
          filter={filter}
          handleDateRangeSelect={handleDateRangeSelect}
          isSameRange={isSameRange}
          hasSelection={Boolean(selected.from || selected.to)}
          onClear={
            filter.disableClear
              ? undefined
              : () => onFilterChange(filter.key, [])
          }
        />
      )}
    </div>
  );
}

export const getDateOperations = (selected: FilterDateRange) => {
  if (selected.from && selected.to) {
    if (isSameDay(selected.from, selected.to)) {
      return [{ label: "is_on" }];
    } else {
      return [{ label: "b/w" }];
    }
  } else if (selected.from) {
    return [{ label: "after" }];
  } else if (selected.to) {
    return [{ label: "before" }];
  }
  return [];
};

/**
 * Wraps a date picker's change handler so a picked range (a preset, or an
 * applied custom range) closes the picker; clearing keeps it open.
 */
function closeOnDatePick(
  onFilterChange: (key: string, values: FilterValues) => void,
  close: () => void,
) {
  return (key: string, values: FilterValues) => {
    onFilterChange(key, values);
    if (!Array.isArray(values)) close();
  };
}

export function DateFilterButton({
  filter,
  selected,
  onFilterChange,
  className,
}: {
  filter: FilterConfig;
  selected: FilterDateRange;
  onFilterChange: (key: string, values: FilterValues) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const draftRef = useRef<DateFilterHandle>(null);
  const isMobile = useIsMobile();
  // One open state for the menu and the drawer, so a pick can close either.
  const [open, setOpen] = useState(false);
  const pick = closeOnDatePick(onFilterChange, () => setOpen(false));
  const hasDate = Boolean(selected.from || selected.to);
  const button = (
    <Button
      variant="outline"
      className={cn("ml-auto max-w-48 shrink-0 shadow-2xs", className)}
    >
      <CalendarDays />
      <span className={hasDate ? "sr-only" : undefined}>{t(filter.label)}</span>
      {hasDate && (
        <span className="block min-w-0 truncate whitespace-nowrap">
          {dateRangeSummary(selected, filter, t)}
        </span>
      )}
    </Button>
  );

  if (isMobile) {
    return (
      <Drawer
        open={open}
        onOpenChange={(next, details) => {
          applyDateDraftOnClose(draftRef, next, details);
          setOpen(next);
        }}
      >
        <DrawerTrigger asChild>{button}</DrawerTrigger>
        <DrawerContent aria-label={t(filter.label)}>
          <FilterSurfaceContext.Provider value="drawer">
            <RenderDateFilter
              ref={draftRef}
              filter={filter}
              selected={selected}
              onFilterChange={pick}
              handleClose={() => setOpen(false)}
            />
          </FilterSurfaceContext.Provider>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next, details) => {
        applyDateDraftOnClose(draftRef, next, details);
        setOpen(next);
      }}
    >
      <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <RenderDateFilter
          ref={draftRef}
          filter={filter}
          selected={selected}
          onFilterChange={pick}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A date range as text: its preset's name, or the dates. Empty if unset. */
export function dateRangeLabel(
  selected: FilterDateRange,
  filter: FilterConfig,
  t: TFunction,
): string {
  const hasValidFrom = !!selected.from && isValid(selected.from);
  const hasValidTo = !!selected.to && isValid(selected.to);
  if (!hasValidFrom && !hasValidTo) return "";
  const isSameDate =
    selected.from && selected.to && isSameDay(selected.from, selected.to);
  const presentDate = isSameDate ? selected.from : selected.from || selected.to;

  const preset = findDatePreset(selected, filter);
  if (preset) return t(preset.label, { count: preset.count });
  if (selected.from && selected.to && !isSameDate) {
    const needsYear = selected.from.getFullYear() !== selected.to.getFullYear();
    return [selected.from, selected.to]
      .map((date) => format(date, needsYear ? "d MMM yy" : "d MMM"))
      .join(" - ");
  }
  return presentDate ? format(presentDate, "d MMM yyyy") : "";
}

const findDatePreset = (selected: FilterDateRange, filter: FilterConfig) =>
  (filter.meta as DateFilterMeta)?.presetOptions?.find((option) =>
    isSameDateRange(selected, option.getDateRange()),
  );

/**
 * A date range where no operator shows beside it (the compact toolbar's
 * summary, the date button): its label, or for a custom range with one end
 * "On or after" or "On or before" the date, as the range picker words it,
 * with the year only when it isn't this year, as a range's dates show it.
 */
export function dateRangeSummary(
  selected: FilterDateRange,
  filter: FilterConfig,
  t: TFunction,
): string {
  const hasFrom = !!selected.from && isValid(selected.from);
  const hasTo = !!selected.to && isValid(selected.to);
  const date = hasFrom ? selected.from : hasTo ? selected.to : undefined;
  if (!date || hasFrom === hasTo || findDatePreset(selected, filter)) {
    return dateRangeLabel(selected, filter, t);
  }
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return t(hasFrom ? "date_range_on_or_after" : "date_range_on_or_before", {
    date: format(date, thisYear ? "d MMM" : "d MMM yy"),
  });
}

export const SelectedDateBadge = ({
  selected,
  filter,
  onFilterChange,
  interactive = true,
}: {
  selected: FilterDateRange;
  filter: FilterConfig;
  onFilterChange?: (filterKey: string, values: FilterValues) => void;
  interactive?: boolean;
}) => {
  const { t } = useTranslation();
  const draftRef = useRef<DateFilterHandle>(null);
  const [open, setOpen] = useState(false);
  const selectedDateLabel = dateRangeLabel(selected, filter, t);
  if (!selectedDateLabel) return <></>;

  if (!interactive || !onFilterChange) {
    return (
      <span className="block min-w-0 truncate whitespace-nowrap">
        {selectedDateLabel}
      </span>
    );
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next, details) => {
        applyDateDraftOnClose(draftRef, next, details);
        setOpen(next);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-auto min-w-0 flex-1 justify-start rounded-none border-0 p-0 font-normal shadow-none hover:bg-transparent focus-visible:outline-offset-0"
        >
          <span className="block min-w-0 truncate whitespace-nowrap">
            {selectedDateLabel}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={15} className="w-80 p-0">
        <RenderDateFilter
          ref={draftRef}
          filter={filter}
          selected={selected}
          onFilterChange={closeOnDatePick(onFilterChange, () => setOpen(false))}
          defaultView="custom"
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
