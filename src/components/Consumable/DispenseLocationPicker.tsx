import { useQueries, useQuery } from "@tanstack/react-query";
import { Command as CommandPrimitive } from "cmdk";
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useRef, useState } from "react";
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
import { useInfiniteList } from "@/hooks/useInfiniteList";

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
    try {
      localStorage.setItem(recentsKey(facilityId), JSON.stringify(next));
    } catch {
      // Storage full or blocked: the list holds for this session only.
    }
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
 * Locations to dispense from, as one list: tapping a location picks it, or
 * opens it when it has locations inside. While inside one, a back button
 * names where it leads, and a panel shows the location with a button to use
 * it. Searching lists every location by name, each with its path.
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
  const backName = trail.at(-2)?.name ?? t("my_locations");
  const id = useId();

  // A stored recent may since be deleted, retired or out of reach: offer
  // only those the API still returns as active.
  const recentChecks = useQueries({
    queries: recents.map(({ id }) => ({
      queryKey: ["location", facilityId, id],
      queryFn: query(locationApi.get, {
        pathParams: { facility_id: facilityId, id },
        silent: true,
      }),
      retry: false,
    })),
  });
  const liveRecents = recents.filter(
    (_, index) => recentChecks[index]?.data?.status === "active",
  );

  // Pages of 50, the next loaded as the list scrolls to its end.
  const {
    data,
    isFetching,
    isFetchingNextPage,
    ref: loadMoreRef,
  } = useInfiniteList({
    queryKey: ["locations", facilityId, "dispense", parent?.id, search],
    ...query.infinite(locationApi.list, {
      pathParams: { facility_id: facilityId },
      queryParams: {
        mode: "kind",
        parent: !search && parent ? parent.id : undefined,
        mine: !search && !parent ? true : undefined,
        name: search || undefined,
      },
      pageSize: 50,
      debounceInterval: 500,
    }),
  });

  const atTop = !search && !parent;
  const recentIds = new Set(atTop ? liveRecents.map(({ id }) => id) : []);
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
          <span className="text-base font-medium md:text-sm">
            {location.name}
          </span>
          <span className="text-sm text-muted-foreground md:text-xs">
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
          inDrawer ? "shrink-0 px-2 pt-1 pb-2 md:pt-3" : popoverListHeader,
          "flex flex-col gap-2",
        )}
      >
        <SearchFilterField>
          {/* cmdk's input, so the active option is announced as it moves. */}
          <CommandPrimitive.Input
            value={search}
            onValueChange={setSearch}
            onKeyDown={(event) => {
              if (event.key === "Backspace" && !search && trail.length > 0) {
                event.preventDefault();
                setTrail(trail.slice(0, -1));
              }
            }}
            asChild
          >
            <InputGroupInput
              data-slot="command-input"
              type="search"
              placeholder={t("search_locations")}
              aria-label={t("search_locations")}
              enterKeyHint="search"
              // The keyboard opens when the user taps the field, not before.
              autoFocus={!isMobile}
            />
          </CommandPrimitive.Input>
        </SearchFilterField>
        {parent && !search && (
          <section
            aria-labelledby={`${id}-current`}
            // One compact row: step out, where you are, and use it.
            className="flex min-w-0 items-center gap-1 rounded-lg border border-border bg-muted-background/50 p-1"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="shrink-0"
              aria-label={t("dispense_location_back", { name: backName })}
              title={t("dispense_location_back", { name: backName })}
              onClick={() => setTrail(trail.slice(0, -1))}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <div className="min-w-0 flex-1 py-1">
              <h3
                id={`${id}-current`}
                className="text-sm font-semibold wrap-anywhere"
              >
                {parent.name}
              </h3>
              <p className="truncate text-xs text-muted-foreground">
                {t(`location_form__${parent.form}`)}
                {" · "}
                {t("dispense_location_within", { name: backName })}
              </p>
            </div>
            {current?.id === parent.id ? (
              <span className="flex shrink-0 items-center gap-1 px-3 text-sm font-medium text-primary">
                <Check aria-hidden="true" className="size-4" />
                {t("selected")}
              </span>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="lg"
                className="shrink-0 text-sm shadow-none"
                aria-label={t("dispense_select_location", {
                  name: parent.name,
                })}
                onClick={() => onSelect(parent)}
              >
                {t("select")}
              </Button>
            )}
          </section>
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
        {atTop && liveRecents.length > 0 && (
          <CommandGroup className={groupClassName}>
            <div className={popoverListLabel}>{t("recent")}</div>
            {liveRecents.map((location) =>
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
        <div ref={loadMoreRef} aria-hidden="true" />
        {isFetchingNextPage && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-3 text-sm text-muted-foreground"
          >
            <Spinner className="size-4" />
            {t("loading_more")}
          </div>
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
    variant: "outline",
    "aria-label": `${t("dispense_from")}: ${path}`,
    title: path,
    // On a phone it fills the header beside the title, so where the stock
    // comes from is always in view and one easy target. Flat, as the search
    // field below it. Labelled "From" as the lot field is labelled "Lot", so
    // it reads "Dispense · From Main Building", not a destination.
    className:
      "min-w-0 flex-1 justify-start font-normal shadow-none md:max-w-sm md:flex-initial",
    children: (
      <>
        <span className="shrink-0 text-muted-foreground">
          {t("dispense_from")}
        </span>
        <span className="min-w-0 flex-1 truncate text-left font-medium">
          {location.name}
        </span>
        <ChevronDown aria-hidden="true" className="text-muted-foreground" />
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
