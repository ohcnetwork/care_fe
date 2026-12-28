import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MapPin,
} from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { InputGroupInput } from "@/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  drawerList,
  drawerListGroup,
  drawerListHeader,
  popoverList,
  popoverListGroup,
  popoverListHeader,
  popoverListItem,
  popoverListLabel,
} from "@/components/ui/popover-list-styles";
import { Spinner } from "@/components/ui/spinner";

import { SearchFilterField } from "@/components/Common/SearchFilterField";

import useBreakpoints from "@/hooks/useBreakpoints";

import { LocationRead } from "@/types/location/location";
import locationApi from "@/types/location/locationApi";
import { buildLocationPath, getLocationPath } from "@/types/location/utils";
import query from "@/Utils/request/query";

const RECENTS_LIMIT = 3;
const recentsKey = (facilityId: string) =>
  `care:dispense-location:${facilityId}`;

function readRecents(facilityId: string): LocationRead[] {
  try {
    const stored = JSON.parse(
      localStorage.getItem(recentsKey(facilityId)) ?? "[]",
    );
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

/** The locations last dispensed from at a facility, newest first. */
export function useDispenseLocationRecents(facilityId: string) {
  const [recents, setRecents] = useState(() => readRecents(facilityId));

  const remember = (location: LocationRead) => {
    const { current_encounter: _, ...stored } = location;
    const next = [
      stored as LocationRead,
      ...recents.filter(({ id }) => id !== location.id),
    ].slice(0, RECENTS_LIMIT);
    setRecents(next);
    localStorage.setItem(recentsKey(facilityId), JSON.stringify(next));
  };

  return { recents, remember };
}

/**
 * The location to dispense from without asking: the last one used while it
 * still exists, else the user's only location. Undefined once resolved means
 * the user has to pick.
 */
export function useAutoDispenseLocation(
  facilityId: string,
  lastUsed: LocationRead | undefined,
  enabled: boolean,
) {
  const lastUsedQuery = useQuery({
    queryKey: ["location", facilityId, lastUsed?.id],
    queryFn: query(locationApi.get, {
      pathParams: { facility_id: facilityId, id: lastUsed?.id ?? "" },
      silent: true,
    }),
    enabled: enabled && !!lastUsed,
    retry: false,
  });
  const lastUsedValid =
    lastUsedQuery.data?.status === "active" ? lastUsedQuery.data : undefined;

  const mineQuery = useQuery({
    queryKey: ["locations", facilityId, "dispense-mine"],
    queryFn: query(locationApi.list, {
      pathParams: { facility_id: facilityId },
      queryParams: { mode: "kind", mine: true, limit: 2 },
    }),
    enabled: enabled && !lastUsedValid && !lastUsedQuery.isLoading,
  });
  const only =
    mineQuery.data?.count === 1 && !mineQuery.data.results[0].has_sub_locations
      ? mineQuery.data.results[0]
      : undefined;

  return {
    location: (lastUsedValid as LocationRead | undefined) ?? only,
    isResolving:
      (!!lastUsed && lastUsedQuery.isLoading) ||
      (!lastUsedValid && mineQuery.isLoading),
  };
}

interface LocationListProps {
  facilityId: string;
  recents: LocationRead[];
  current?: LocationRead;
  onSelect: (location: LocationRead) => void;
  /** In a drawer: rows and borders span it. */
  inDrawer?: boolean;
}

/**
 * Locations to dispense from, as one list: tapping a row picks it; the
 * chevron at its end opens what's inside it. While inside a location, the
 * trail above the list leads back out. Searching lists every location by
 * name, each with its path.
 */
export function DispenseLocationList({
  facilityId,
  recents,
  current,
  onSelect,
  inDrawer = false,
}: LocationListProps) {
  const { t } = useTranslation();
  const isMobile = useBreakpoints({ default: true, md: false });
  const [search, setSearch] = useState("");
  const [trail, setTrail] = useState<LocationRead[]>([]);
  const parent = trail.at(-1);

  const { data, isFetching } = useQuery({
    queryKey: ["locations", facilityId, "dispense", parent?.id, search],
    queryFn: query.debounced(locationApi.list, {
      pathParams: { facility_id: facilityId },
      queryParams: {
        mode: "kind",
        limit: 50,
        parent: !search && parent ? parent.id : undefined,
        mine: !search && !parent ? true : undefined,
        name: search || undefined,
      },
    }),
  });

  const atTop = !search && !parent;
  const recentIds = new Set(atTop ? recents.map(({ id }) => id) : []);
  const locations = (data?.results ?? []).filter(
    ({ id }) => !recentIds.has(id),
  );
  const groupClassName = inDrawer ? drawerListGroup : popoverListGroup;

  const openLocation = (location: LocationRead) => {
    setTrail(buildLocationPath(location));
    setSearch("");
  };

  /** A location with sub-locations opens on tap (the whole row); one
   *  without is picked. Recents are always picked: they were used before. */
  const row = (
    location: LocationRead,
    { showPath, pickOnly = false }: { showPath: boolean; pickOnly?: boolean },
  ) => {
    const opens = location.has_sub_locations && !pickOnly;
    const path = showPath ? getLocationPath(location, " › ", true) : "";
    const selected = current?.id === location.id;
    const details = [
      t(`location_form__${location.form}`),
      path && path !== location.name ? path : "",
      opens ? t("dispense_location_has_sub_locations") : "",
    ].filter(Boolean);
    return (
      <CommandItem
        key={location.id}
        value={location.id}
        onSelect={() => (opens ? openLocation(location) : onSelect(location))}
        data-checked={selected || undefined}
        className={cn(
          popoverListItem,
          "cursor-pointer [&>svg:last-child]:hidden",
          selected && "bg-primary/5",
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium">{location.name}</span>
          <span className="text-xs text-muted-foreground">
            {details.join(" · ")}
          </span>
        </span>
        {selected && (
          <>
            <Check aria-hidden="true" className="size-4 text-primary" />
            <span className="sr-only">{t("selected")}</span>
          </>
        )}
        {opens && (
          <ChevronRight
            aria-hidden="true"
            className="size-4 text-muted-foreground"
          />
        )}
      </CommandItem>
    );
  };

  return (
    <Command
      label={t("select_location")}
      shouldFilter={false}
      className="min-h-0 flex-1 bg-transparent"
    >
      <div
        className={cn(
          inDrawer ? "shrink-0 px-2 pt-1 pb-2" : popoverListHeader,
          "flex flex-col gap-2",
        )}
      >
        <SearchFilterField>
          <InputGroupInput
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Backspace" && !search && trail.length > 0) {
                event.preventDefault();
                setTrail(trail.slice(0, -1));
              }
            }}
            placeholder={t("search_locations")}
            aria-label={t("search_locations")}
            enterKeyHint="search"
            // The keyboard opens when the user taps the field, not before.
            autoFocus={!isMobile}
          />
        </SearchFilterField>
        {parent && !search && (
          <nav
            aria-label={t("location")}
            className="flex min-w-0 items-center gap-1 text-sm"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("back")}
              onClick={() => setTrail(trail.slice(0, -1))}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <ol className="flex min-w-0 flex-wrap items-center gap-x-1 text-muted-foreground">
              <li>
                <button
                  type="button"
                  className="rounded-sm hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  onClick={() => setTrail([])}
                >
                  {t("my_locations")}
                </button>
              </li>
              {trail.map((location, index) => (
                <li key={location.id} className="flex items-center gap-1">
                  <ChevronRight aria-hidden="true" className="size-3" />
                  {index === trail.length - 1 ? (
                    <span
                      aria-current="location"
                      className="font-medium text-foreground"
                    >
                      {location.name}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="rounded-sm hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                      onClick={() => setTrail(trail.slice(0, index + 1))}
                    >
                      {location.name}
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        )}
      </div>
      <CommandList
        className={cn(
          popoverList,
          inDrawer ? cn(drawerList, "min-h-0 flex-1") : "max-h-80",
        )}
      >
        {isFetching && !data ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"
          >
            <Spinner className="size-4" />
            {t("searching")}
          </div>
        ) : (
          <CommandEmpty>
            <p className="p-4 text-sm text-muted-foreground">
              {t("no_locations_found")}
            </p>
          </CommandEmpty>
        )}
        {parent && !search && (
          <CommandGroup className={groupClassName}>
            <CommandItem
              value={`use:${parent.id}`}
              onSelect={() => onSelect(parent)}
              data-checked={current?.id === parent.id || undefined}
              className={cn(
                popoverListItem,
                "cursor-pointer [&>svg:last-child]:hidden",
              )}
            >
              <MapPin aria-hidden="true" className="size-4 text-primary" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-medium">{t("use_this_location")}</span>
                <span className="text-xs text-muted-foreground">
                  {getLocationPath(parent, " › ")}
                </span>
              </span>
              {current?.id === parent.id && (
                <>
                  <Check aria-hidden="true" className="size-4 text-primary" />
                  <span className="sr-only">{t("selected")}</span>
                </>
              )}
            </CommandItem>
          </CommandGroup>
        )}
        {atTop && recents.length > 0 && (
          <CommandGroup className={groupClassName}>
            <div className={popoverListLabel}>{t("recent")}</div>
            {recents.map((location) =>
              row(location, { showPath: true, pickOnly: true }),
            )}
          </CommandGroup>
        )}
        {locations.length > 0 && (
          <CommandGroup className={groupClassName}>
            <div className={popoverListLabel}>
              {search
                ? t("results")
                : parent
                  ? t("dispense_location_inside", { name: parent.name })
                  : t("my_locations")}
            </div>
            {locations.map((location) => row(location, { showPath: !!search }))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

/**
 * The dispensing location, compact in the drawer's header: pressing it opens
 * the location list, in a popover on desktop and a drawer on mobile.
 */
export function DispenseLocationChip({
  location,
  open,
  onOpenChange,
  ...listProps
}: Omit<LocationListProps, "current" | "inDrawer"> & {
  location: LocationRead;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const isMobile = useBreakpoints({ default: true, md: false });
  const path = getLocationPath(location, " › ");
  // After a pick, focus goes on to the item search, not back to the chip.
  const pickedRef = useRef(false);
  const finalFocus = () => {
    const restore = !pickedRef.current;
    pickedRef.current = false;
    return restore;
  };
  const onSelect = (next: LocationRead) => {
    pickedRef.current = true;
    listProps.onSelect(next);
  };

  const chipProps = {
    type: "button",
    variant: "ghost",
    size: "sm",
    "aria-label": `${t("location")}: ${path}`,
    title: path,
    // A line under the title that says where the stock comes from; the
    // chevron shows it can change. The negative margin lines the pin up
    // with the title's first letter.
    className:
      "-ms-2 max-w-full min-w-0 justify-start px-2 font-normal text-muted-foreground has-data-[icon=inline-end]:pr-1.5",
    children: (
      <>
        <MapPin aria-hidden="true" />
        <span className="truncate text-foreground">{location.name}</span>
        <ChevronDown aria-hidden="true" data-icon="inline-end" />
      </>
    ),
  } as const;

  const list = (
    <DispenseLocationList
      {...listProps}
      onSelect={onSelect}
      current={location}
      inDrawer={isMobile}
    />
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <Button
          {...chipProps}
          aria-haspopup="dialog"
          onClick={() => onOpenChange(true)}
        />
        <DrawerContent height="fixed" finalFocus={finalFocus}>
          <DrawerHeader showCloseButton className={drawerListHeader}>
            <DrawerTitle>{t("select_location")}</DrawerTitle>
          </DrawerHeader>
          {list}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button {...chipProps} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        finalFocus={finalFocus}
        className="flex max-h-(--available-height) w-96 flex-col gap-0 overflow-clip p-0"
      >
        {list}
      </PopoverContent>
    </Popover>
  );
}
