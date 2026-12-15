import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { CareFilterValue, toDomainValues } from "./careuiAdapter";
import {
  type DateFilterHandle,
  SelectedDateBadge,
  applyDateDraftOnClose,
} from "./dateFilter";
import { CloseOnRepickContext } from "./filterChoiceItem";
import { FilterMenuSearchProvider } from "./filterMenuSearch";
import FilterRenderer from "./filterRenderer";
import { useFilterSurface, useOnFilterDismiss } from "./filterSurface";
import {
  FilterDateRange,
  FilterState,
  isSingleSelectFilter,
} from "./utils/Utils";

// Pickers with a search box that shares its text with the menu.
const SEARCHABLE_FILTER_TYPES = new Set<string>([
  "command",
  "tag",
  "department",
  "location",
  "care_team",
  "facility_user",
  "questionnaire",
  "organization",
  "activity_definition",
]);

interface DomainFilterValueProps {
  state: FilterState;
  values: CareFilterValue[];
  selectedFilters: Record<string, FilterState>;
  onChange: (values: CareFilterValue[]) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  facilityId?: string;
  className?: string;
  trigger?: React.ReactElement;
  finalFocus?: boolean;
  /** Shows the picker header with a back button (e.g. to the field list). */
  onBack?: () => void;
  /** Shows the picker header with a close button. */
  onClose?: () => void;
}

export function DomainFilterValue({
  state,
  values,
  selectedFilters,
  onChange,
  open,
  onOpenChange,
  facilityId,
  className,
  trigger,
  finalFocus,
  onBack,
  onClose,
}: DomainFilterValueProps) {
  const { t } = useTranslation();
  const selected = toDomainValues(state, values);
  const { filter } = state;
  const dateDraftRef = useRef<DateFilterHandle>(null);
  // The compact toolbar's popover or drawer hosts the picker itself.
  const inline = useFilterSurface() !== "menu";
  // Dismissing that popover or drawer applies a complete custom date range
  // left without Apply, as this picker's own menu does when it closes.
  const applyDateDraft = useCallback(
    () => dateDraftRef.current?.applyDraft(),
    [],
  );
  useOnFilterDismiss(inline ? applyDateDraft : undefined);

  // A single-select picker applies its pick and closes, as Done does in the
  // toolbar and as the built-in option lists do; picking the current choice
  // again closes it too. Clearing keeps it open.
  const closeOnPick = isSingleSelectFilter(filter);
  const closePicker = onClose ?? (() => onOpenChange?.(false));

  const picker = (
    <CloseOnRepickContext.Provider
      value={closeOnPick ? closePicker : undefined}
    >
      <FilterRenderer
        activeFilter={filter.key}
        dateDraftRef={dateDraftRef}
        selectedFilters={{
          ...selectedFilters,
          [filter.key]: { ...state, selected },
        }}
        facilityId={facilityId}
        handleBack={onBack}
        handleClose={onClose}
        onFilterChange={(_, next) => {
          const nextValues = Array.isArray(next) ? next : [next];
          onChange(nextValues);
          if (closeOnPick && nextValues.length > 0) closePicker();
        }}
      />
    </CloseOnRepickContext.Provider>
  );

  const menu = inline ? (
    picker
  ) : (
    <DropdownMenu
      open={open}
      onOpenChange={(next, details) => {
        applyDateDraftOnClose(dateDraftRef, next, details);
        onOpenChange?.(next);
      }}
    >
      <DropdownMenuTrigger asChild>
        {trigger ?? (
          <Button
            type="button"
            variant="outline"
            data-slot="filter-value"
            aria-label={t("filter_value", { field: t(filter.label) })}
            className={cn(
              "min-w-0 flex-1 justify-start font-normal shadow-sm md:flex-none",
              className,
            )}
          >
            <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
              {values.length === 0 ? (
                t("select")
              ) : filter.type === "date" ? (
                <SelectedDateBadge
                  selected={selected as FilterDateRange}
                  filter={filter}
                  interactive={false}
                />
              ) : (
                filter.renderSelected?.(selected, filter)
              )}
            </span>
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-80 p-0"
        align="start"
        finalFocus={finalFocus}
        aria-label={t(filter.label)}
      >
        {picker}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return SEARCHABLE_FILTER_TYPES.has(filter.type) ? (
    <FilterMenuSearchProvider>{menu}</FilterMenuSearchProvider>
  ) : (
    menu
  );
}
