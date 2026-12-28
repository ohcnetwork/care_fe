import { useQuery } from "@tanstack/react-query";
import { ChevronDown, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";

import query from "@/Utils/request/query";
import useBreakpoints from "@/hooks/useBreakpoints";
import {
  LocationForm,
  LocationMode,
  LocationRead,
} from "@/types/location/location";
import locationApi from "@/types/location/locationApi";
import { getLocationPath } from "@/types/location/utils";

interface LocationSearchProps {
  facilityId: string;
  mode?: LocationMode;
  form?: LocationForm;
  onSelect: (location: LocationRead) => void;
  /** Shows a clear button next to the selected location. */
  onClear?: () => void;
  disabled?: boolean;
  value: LocationRead | null;
}

export function LocationSearch({
  facilityId,
  mode,
  form,
  onSelect,
  onClear,
  disabled,
  value,
}: LocationSearchProps) {
  const { t } = useTranslation();

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const isMobile = useBreakpoints({ default: true, sm: false });

  const { data: locations, isLoading } = useQuery({
    queryKey: ["locations", facilityId, mode, search],
    queryFn: query.debounced(locationApi.list, {
      pathParams: { facility_id: facilityId },
      queryParams: { mode, name: search, form },
    }),
    enabled: facilityId !== "preview",
  });
  const displayText = value?.name ?? "";
  const triggerTitle = value ? getLocationPath(value) : undefined;

  const triggerButton = (
    <Button
      type="button"
      variant="outline"
      role="combobox"
      aria-expanded={open}
      disabled={disabled}
      title={triggerTitle}
      aria-label={t("select_location")}
      className="min-w-0 flex-1 shrink justify-between font-normal"
    >
      <span
        className={cn(
          "truncate",
          !displayText && "text-placeholder-foreground",
        )}
      >
        {displayText || t("select_location")}
      </span>
      <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
    </Button>
  );

  const commandContent = (
    <Command shouldFilter={false}>
      <CommandInput
        placeholder={t("search_locations")}
        aria-label={t("search_locations")}
        value={search}
        wrapperClassName="border-b border-gray-100 shadow-xs"
        className="text-base sm:text-sm"
        onValueChange={setSearch}
        autoFocus
      />
      <CommandList className="scrollbar-gutter-auto">
        {isLoading ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : (
          <CommandEmpty>{t("no_locations_found")}</CommandEmpty>
        )}
        <CommandGroup>
          {locations?.results.map((location) => {
            const parentPath = getLocationPath(location, " → ", true);
            return (
              <CommandItem
                key={location.id}
                value={location.id}
                data-checked={value?.id === location.id}
                onSelect={() => {
                  onSelect(location);
                  setOpen(false);
                }}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{location.name}</span>
                  {parentPath && (
                    <span className="text-xs text-muted-foreground wrap-anywhere">
                      {parentPath}
                    </span>
                  )}
                </span>
              </CommandItem>
            );
          })}
        </CommandGroup>
      </CommandList>
    </Command>
  );

  const picker = isMobile ? (
    <Drawer open={open} onOpenChange={setOpen} direction="bottom">
      <DrawerTrigger asChild>{triggerButton}</DrawerTrigger>
      <DrawerContent
        aria-describedby={undefined}
        height="fixed"
        className="p-1.5"
      >
        <DrawerHeader showCloseButton>
          <DrawerTitle>{t("select_location")}</DrawerTitle>
        </DrawerHeader>
        <div className="flex min-h-0 flex-1 flex-col pb-[env(safe-area-inset-bottom)]">
          {commandContent}
        </div>
      </DrawerContent>
    </Drawer>
  ) : (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      <PopoverContent className="pointer-events-auto w-[var(--anchor-width)] p-0 gap-0 overflow-clip">
        {commandContent}
      </PopoverContent>
    </Popover>
  );

  return (
    <ButtonGroup className="w-full min-w-0">
      {picker}
      {value && onClear && (
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-auto w-10 shrink-0"
          aria-label={t("clear_selection")}
          disabled={disabled}
          onClick={onClear}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </ButtonGroup>
  );
}
