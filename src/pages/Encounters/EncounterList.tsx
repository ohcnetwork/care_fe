import { useQuery } from "@tanstack/react-query";
import { useAtom } from "jotai";
import { LayoutGrid, List as ListIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  encounterFilterStorageKey,
  encounterListFiltersAtom,
} from "@/atoms/encounterFilterAtom";

import { Badge } from "@/components/ui/badge";
import {
  Frame,
  FrameFooter,
  FrameHeader,
  FramePanel,
} from "@/components/ui/frame";
import { DateFilterButton } from "@/components/ui/multi-filter/dateFilter";
import {
  careTeamFilter,
  dateFilter,
  departmentFilter,
  encounterClassFilter,
  encounterPriorityFilter,
  encounterStatusFilter,
  tagFilter,
} from "@/components/ui/multi-filter/filterConfigs";
import MultiFilter from "@/components/ui/multi-filter/MultiFilter";
import useMultiFilterState from "@/components/ui/multi-filter/utils/useMultiFilterState";
import {
  FilterDateRange,
  longDateRangeOptions,
} from "@/components/ui/multi-filter/utils/Utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import useAuthUser from "@/hooks/useAuthUser";
import { useIsNarrowerThan } from "@/hooks/useIsNarrowerThan";

import Page from "@/components/Common/Page";
import { CardGridSkeleton } from "@/components/Common/SkeletonLoading";
import EncounterInfoCard from "@/components/Encounter/EncounterInfoCard";
import {
  ENCOUNTER_TABLE_MIN_WIDTH,
  EncounterTable,
} from "@/components/Encounter/EncounterTable";

import useFilters from "@/hooks/useFilters";
import { encounterListSearch } from "@/lib/router/search/encounter";

import { EncounterListEmptyState } from "@/pages/Encounters/encounter-search/EncounterListEmptyState";
import {
  EncounterSearch,
  EncounterSearchChips,
  SelectedPatient,
  VisitField,
} from "@/pages/Encounters/encounter-search/EncounterSearch";
import {
  EncounterClass,
  EncounterListRead,
  EncounterRead,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import encounterApi from "@/types/emr/encounter/encounterApi";
import { TagConfig, TagResource } from "@/types/emr/tagConfig/tagConfig";
import useTagConfigs from "@/types/emr/tagConfig/useTagConfig";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";
import { UserReadMinimal } from "@/types/user/user";
import query from "@/Utils/request/query";
import {
  dateQueryString,
  dateTimeQueryString,
  parseLocalDate,
} from "@/Utils/utils";
import careConfig from "@careConfig";
import { subDays } from "date-fns";

interface EncounterListProps {
  encounters?: EncounterListRead[];
  facilityId: string;
  encounterClass?: EncounterClass;
}

// URL calendar dates are local days; timestamps retain their explicit offset.
const parseDateFilterValue = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) ? parseLocalDate(value) : new Date(value);

const buildQueryParams = (
  facilityId: string,
  status?: string,
  priority?: string,
  created_date_after?: string,
  created_date_before?: string,
  organization?: string,
  care_team_user?: string,
) => {
  const params: Record<string, string | undefined> = {};
  if (facilityId) {
    params.facility = facilityId;
  }
  if (status && ["live", "ended"].includes(status)) {
    params.live = status === "live" ? "true" : undefined;
  } else if (status) {
    params.status = status;
  }
  if (priority) {
    params.priority = priority;
  }
  if (created_date_after) {
    // Convert date string to datetime for API call
    params.created_date_after = dateTimeQueryString(
      parseDateFilterValue(created_date_after),
    );
  }
  if (created_date_before) {
    // Convert date string to datetime for API call (end of day)
    params.created_date_before = dateTimeQueryString(
      parseDateFilterValue(created_date_before),
      true,
    );
  }
  if (organization) {
    params.organization = organization;
  }
  if (care_team_user) {
    params.care_team_user = care_team_user;
  }
  return params;
};

type EncounterListView = "cards" | "list";

// The chosen view is a display preference: it lives in localStorage, not in
// the URL or the query key, so switching never refetches.
const VIEW_STORAGE_KEY = "care_encounter_list_view";

function readStoredView(): EncounterListView {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === "list" ? "list" : "cards";
  } catch {
    return "cards";
  }
}

function storeView(view: EncounterListView) {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    // Private mode or a full store: the choice just isn't remembered.
  }
}

function EncounterViewTabs({
  view,
  onChange,
  className,
}: {
  view: EncounterListView;
  onChange: (view: EncounterListView) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const options: {
    value: EncounterListView;
    label: string;
    icon: typeof LayoutGrid;
  }[] = [
    { value: "cards", label: t("encounter_view_cards"), icon: LayoutGrid },
    { value: "list", label: t("encounter_view_list"), icon: ListIcon },
  ];
  return (
    <Tabs
      value={view}
      onValueChange={(next) => onChange(next as EncounterListView)}
      className={className}
    >
      <TabsList aria-label={t("view")}>
        {options.map(({ value, label, icon: Icon }) => (
          <TabsTrigger key={value} value={value}>
            <Icon aria-hidden="true" />
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function EncounterList({
  encounters: propEncounters,
  facilityId,
  encounterClass,
}: EncounterListProps) {
  const { qParams, updateQuery, Pagination, resultsPerPage } = useFilters({
    schema: encounterListSearch,
    limit: 15,
    cacheBlacklist: [
      "name",
      "encounter_id",
      "external_identifier",
      "tags",
      "patient_filter",
    ],
  });
  const { t } = useTranslation();
  const user = useAuthUser();
  const isMobile = useIsMobile();
  const filterScope = `${user.id}:${facilityId}`;
  const storageKey = encounterFilterStorageKey("list", filterScope);
  const [, setSavedFilters] = useAtom(encounterListFiltersAtom(filterScope));
  const hasRestoredFilters = useRef<string | null>(null);
  const hasAppliedDefaultStatus = useRef(false);
  const {
    status,
    priority,
    encounter_id,
    patient_filter,
    created_date_after,
    created_date_before,
    organization,
    care_team_user,
  } = qParams;

  // Class-specific lists fix the class in the route, so only the All list
  // filters by, saves and restores an encounter class. A stray
  // ?encounter_class= on a class-specific list is ignored.
  const filtersByEncounterClass = !encounterClass;
  const [preferredView, setPreferredView] =
    useState<EncounterListView>(readStoredView);
  const changeView = (next: EncounterListView) => {
    setPreferredView(next);
    storeView(next);
  };
  // The frame's width, not the viewport's, decides whether the table fits:
  // the sidebar changes the room it gets. The panel adds a 1px border on
  // each side of the table.
  const [frameRef, frameTooNarrowForTable] = useIsNarrowerThan<HTMLDivElement>(
    ENCOUNTER_TABLE_MIN_WIDTH + 2,
  );
  // Mobile, and a frame too narrow for the table, show only cards, without
  // the view tabs; the saved choice returns when there is room again.
  const cardsOnly = isMobile || frameTooNarrowForTable;
  const view: EncounterListView = cardsOnly ? "cards" : preferredView;

  // A patient or a visit searched for is found whatever its date: these skip
  // the default date range.
  const searchesAnyDate = !!(
    patient_filter ||
    qParams.name ||
    qParams.external_identifier
  );

  const getDefaultDateRange = () => {
    const today = new Date();
    const defaultDays = careConfig.encounterDateFilter;
    return {
      created_date_after: dateQueryString(
        defaultDays === 0 ? today : subDays(today, defaultDays),
      ),
      created_date_before: dateQueryString(today),
    };
  };

  // Restore filters from sessionStorage on mount AND set default dates if needed
  useEffect(() => {
    if (hasRestoredFilters.current === storageKey) return;
    hasRestoredFilters.current = storageKey;

    const urlParams = new URLSearchParams(window.location.search);
    const restoredParams: Record<string, string | undefined> = {};

    // Restore filters from session storage if no URL filters
    const hasUrlFilters =
      status ||
      priority ||
      (filtersByEncounterClass && qParams.encounter_class) ||
      organization ||
      care_team_user ||
      qParams.tags ||
      searchesAnyDate;

    if (!hasUrlFilters) {
      try {
        const stored = sessionStorage.getItem(storageKey);
        if (stored) {
          const filters = JSON.parse(stored);
          if (filters.status) restoredParams.status = filters.status;
          if (filters.priority) restoredParams.priority = filters.priority;
          if (filtersByEncounterClass && filters.encounterClass)
            restoredParams.encounter_class = filters.encounterClass;
          if (filters.selectedOrg)
            restoredParams.organization = filters.selectedOrg.id;
          if (filters.selectedCareTeamMember)
            restoredParams.care_team_user =
              filters.selectedCareTeamMember.username;
          if (filters.selectedTags?.length > 0)
            restoredParams.tags = filters.selectedTags
              .map((t: TagConfig) => t.id)
              .join(",");
          if (filters.tagsBehavior)
            restoredParams.tags_behavior = filters.tagsBehavior;
          if (filters.dateFrom)
            restoredParams.created_date_after = dateQueryString(
              new Date(filters.dateFrom),
            );
          if (filters.dateTo)
            restoredParams.created_date_before = dateQueryString(
              new Date(filters.dateTo),
            );
        }
      } catch {
        // Ignore parsing errors
      }
    }

    const hasAnyDates =
      urlParams.get("created_date_after") ||
      urlParams.get("created_date_before") ||
      restoredParams.created_date_after ||
      restoredParams.created_date_before;
    const hasPatientFilter = urlParams.get("patient_filter");

    if (
      !hasAnyDates &&
      !hasPatientFilter &&
      !searchesAnyDate &&
      encounterClass !== "imp"
    ) {
      Object.assign(restoredParams, getDefaultDateRange());
    }

    if (Object.keys(restoredParams).length > 0) {
      updateQuery(restoredParams);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // The list's filters without its search text; the search previews its
  // visit counts with the same ones.
  const listFilterParams = {
    ...buildQueryParams(
      facilityId,
      status,
      priority,
      created_date_after,
      created_date_before,
      organization,
      care_team_user,
    ),
    encounter_class: filtersByEncounterClass
      ? qParams.encounter_class
      : encounterClass,
    tags: qParams.tags,
    tags_behavior: qParams.tags_behavior,
    patient_filter: patient_filter,
  };
  const { data: queryEncounters, isFetching } = useQuery({
    queryKey: ["encounters", facilityId, qParams, encounterClass],
    queryFn: query.debounced(encounterApi.list, {
      queryParams: {
        ...listFilterParams,
        external_identifier: qParams.external_identifier,
        limit: resultsPerPage,
        offset: ((qParams.page || 1) - 1) * resultsPerPage,
        name: qParams.name,
      },
    }),
    enabled: !propEncounters && !encounter_id,
  });

  const { data: queryEncounter } = useQuery({
    queryKey: ["encounter", encounter_id],
    queryFn: query(encounterApi.get, {
      pathParams: { id: encounter_id ?? "" },
      queryParams: {
        facility: facilityId,
      },
    }),
    enabled: !!encounter_id,
  });

  const encounters =
    propEncounters ||
    queryEncounters?.results ||
    (queryEncounter ? [queryEncounter] : []);

  const tagIds = qParams.tags?.split(",") || [];
  const tagQueries = useTagConfigs({ ids: tagIds, facilityId });
  // A pending detail lookup is not an empty selection: keep the open tag picker mounted.
  const selectedTags = tagQueries.some((query) => query.isPending)
    ? undefined
    : tagQueries.flatMap((query) => (query.data ? [query.data] : []));

  // Fetch organization data if organization ID is in URL params
  const { data: selectedOrg } = useQuery({
    queryKey: ["facilityOrganization", facilityId, organization],
    queryFn: query(
      {
        path: "/api/v1/facility/{facilityId}/organizations/{organizationId}/",
        method: "GET",
        TRes: {} as FacilityOrganizationRead,
      },
      {
        pathParams: { facilityId, organizationId: organization },
      },
    ),
    enabled: !!organization && !!facilityId,
  });

  // Fetch user data if care_team_user (username) is in URL params
  const { data: selectedCareTeamUser } = useQuery({
    queryKey: ["user", care_team_user],
    queryFn: query(
      {
        path: "/api/v1/users/{username}/",
        method: "GET",
        TRes: {} as UserReadMinimal,
      },
      {
        pathParams: { username: care_team_user },
      },
    ),
    enabled: !!care_team_user,
  });

  const filters = [
    encounterStatusFilter("status", "multi"),
    encounterPriorityFilter("priority"),
    ...(filtersByEncounterClass
      ? [encounterClassFilter("encounter_class")]
      : []),
    departmentFilter("organization"),
    careTeamFilter("care_team"),
    tagFilter("tags", TagResource.ENCOUNTER, "multi", t("tags", { count: 2 })),
    dateFilter("created_date", t("date"), longDateRangeOptions, true),
  ];

  // Query params to apply with the next filter update, so clearing the
  // filters and the search together is one navigation.
  const queuedQuery = useRef<Record<string, string | undefined>>({});
  const onFilterUpdate = (filterQuery: Record<string, unknown>) => {
    // Save to sessionStorage atom
    setSavedFilters((prev) => {
      const updates = { ...prev };
      for (const [key, value] of Object.entries(filterQuery)) {
        switch (key) {
          case "status":
            updates.status = Array.isArray(value)
              ? (value as string[]).join(",")
              : (value as string) || undefined;
            break;
          case "priority":
            updates.priority = (value as string) || undefined;
            break;
          case "encounter_class":
            updates.encounterClass = (value as string) || undefined;
            break;
          case "tags":
            updates.selectedTags = (value as TagConfig[]) ?? [];
            break;
          case "tags_behavior":
            updates.tagsBehavior = (value as string) || "any";
            break;
          case "organization":
            updates.selectedOrg =
              (value as FacilityOrganizationRead) || undefined;
            break;
          case "care_team":
            updates.selectedCareTeamMember =
              (value as UserReadMinimal) || undefined;
            break;
          case "created_date":
            if (
              value &&
              typeof value === "object" &&
              "from" in value &&
              "to" in value
            ) {
              const dateRange = value as FilterDateRange;
              updates.dateFrom = dateRange.from?.toISOString();
              updates.dateTo = dateRange.to?.toISOString();
            } else {
              updates.dateFrom = undefined;
              updates.dateTo = undefined;
            }
            break;
        }
      }
      return updates;
    });

    // Update URL query params
    for (const [key, value] of Object.entries(filterQuery)) {
      switch (key) {
        case "status":
          filterQuery.status = Array.isArray(value)
            ? (value as string[]).join(",")
            : value;
          break;
        case "tags":
          filterQuery.tags = (value as TagConfig[])
            ?.map((tag) => tag.id)
            .join(",");
          break;
        case "tags_behavior":
          // tags_behavior is already handled by the filter system
          break;
        case "organization":
          filterQuery.organization =
            (value as FacilityOrganizationRead)?.id || undefined;
          break;
        case "care_team":
          filterQuery.care_team_user =
            (value as UserReadMinimal)?.username || undefined;
          filterQuery.care_team = undefined;
          break;
        case "created_date":
          {
            const dateRange = value as FilterDateRange;
            filterQuery = {
              ...filterQuery,
              created_date: undefined,
              created_date_after: dateRange?.from
                ? dateQueryString(dateRange?.from as Date)
                : undefined,
              created_date_before: dateRange?.to
                ? dateQueryString(dateRange?.to as Date)
                : undefined,
            };
          }
          break;
      }
    }
    updateQuery({ ...filterQuery, ...queuedQuery.current });
    queuedQuery.current = {};
  };

  const {
    selectedFilters,
    handleFilterChange,
    handleOperationChange,
    handleClearFilters,
    handleClearFilter,
  } = useMultiFilterState(filters, onFilterUpdate, {
    // A filter the URL doesn't apply is passed empty, which clears it in the
    // toolbar; undefined (a record still loading) keeps it. A visit search
    // from the global search opens this list with only its term.
    ...qParams,
    status: status ? status.split(",") : [],
    priority: priority || [],
    encounter_class: qParams.encounter_class || [],
    tags: qParams.tags ? selectedTags : [],
    organization: organization ? selectedOrg && [selectedOrg] : [],
    care_team: care_team_user
      ? selectedCareTeamUser && [selectedCareTeamUser]
      : [],
    created_date:
      created_date_after || created_date_before
        ? {
            from: created_date_after
              ? parseDateFilterValue(created_date_after)
              : undefined,
            to: created_date_before
              ? parseDateFilterValue(created_date_before)
              : undefined,
          }
        : [],
  });

  useEffect(() => {
    if (encounterClass === "imp") {
      if (!status && !hasAppliedDefaultStatus.current) {
        hasAppliedDefaultStatus.current = true;
        handleFilterChange("status", [
          EncounterStatus.PLANNED,
          EncounterStatus.IN_PROGRESS,
        ]);
      }
    } else {
      hasAppliedDefaultStatus.current = false;
    }
  }, [encounterClass, status, handleFilterChange]);

  useEffect(() => {
    if (!hasRestoredFilters.current) return;
    if (created_date_after || created_date_before || searchesAnyDate) return;
    if (encounterClass === "imp") return;

    const urlParams = new URLSearchParams(window.location.search);
    if (
      urlParams.get("created_date_after") ||
      urlParams.get("created_date_before")
    ) {
      return;
    }

    updateQuery(getDefaultDateRange());
  }, [
    created_date_after,
    created_date_before,
    searchesAnyDate,
    encounterClass,
    updateQuery,
  ]);

  const applySearchText = (field: VisitField, term: string) =>
    updateQuery(
      field === "name"
        ? { name: term, external_identifier: "" }
        : { name: "", external_identifier: term },
    );
  const removeSearchText = () =>
    updateQuery({ name: "", external_identifier: "" });

  // Selecting a patient clears the dates, as before, and any text search:
  // one search applies at a time (a scan may replace a name filter).
  const selectPatient = (patient: SelectedPatient) =>
    updateQuery({
      patient_filter: patient.id,
      patient_name: patient.name,
      name: "",
      external_identifier: "",
      created_date_after: undefined,
      created_date_before: undefined,
    });
  // Removing the patient: the default dates resume.
  const removePatient = () =>
    updateQuery({ patient_filter: undefined, patient_name: undefined });
  // Everything the search applied, in one update.
  const clearSearch = () =>
    updateQuery({
      name: "",
      external_identifier: "",
      patient_filter: undefined,
      patient_name: undefined,
    });
  const scannedPatient =
    qParams.patient_name === t("scanned_patient") ||
    qParams.patient_name === t("patient_search_scanned_patient");
  // Inside the search on desktop; on mobile, a row below the toolbar.
  const appliedSearch = {
    name: qParams.name,
    visitId: qParams.external_identifier,
    patient: patient_filter
      ? { id: patient_filter, name: qParams.patient_name }
      : undefined,
  };

  const { created_date: dateState, ...toolbarFilters } = selectedFilters;
  // What the empty state names, from the URL alone: toolbar fields, then
  // the search text and the patient.
  const appliedFilterKeys = Object.entries(toolbarFilters)
    .filter(
      ([, state]) => Array.isArray(state.selected) && state.selected.length,
    )
    .map(([key]) => key);
  const appliedNames = [
    ...appliedFilterKeys.map((key) => t(toolbarFilters[key].filter.label)),
    ...(qParams.name ? [t("encounter_search_field_name")] : []),
    ...(qParams.external_identifier
      ? [t("encounter_search_field_visit_id")]
      : []),
    ...(patient_filter
      ? [
          scannedPatient || !qParams.patient_name
            ? t("patient_search_patient_fallback")
            : qParams.patient_name,
        ]
      : []),
  ];
  // Clears the toolbar fields, the search text and the patient in one
  // navigation. Without a patient the default dates return.
  const clearEmptyStateFilters = () => {
    queuedQuery.current = {
      name: "",
      external_identifier: "",
      patient_filter: undefined,
      patient_name: undefined,
    };
    if (appliedFilterKeys.length) handleClearFilters(appliedFilterKeys);
    else onFilterUpdate({});
  };
  // The date range can only be lifted for a patient.
  const showAnyDate =
    patient_filter && (created_date_after || created_date_before)
      ? () =>
          updateQuery({
            created_date_after: undefined,
            created_date_before: undefined,
          })
      : undefined;

  // The frame footer and header read the page's own data only.
  const totalCount = propEncounters
    ? propEncounters.length
    : queryEncounters?.count;
  const hasMorePages =
    !propEncounters &&
    !!queryEncounters &&
    queryEncounters.count > resultsPerPage;
  const rangeFrom = ((qParams.page || 1) - 1) * resultsPerPage + 1;
  const showingRange =
    !isFetching && totalCount && encounters.length
      ? t("encounters_showing_range", {
          from: propEncounters ? 1 : rangeFrom,
          to: propEncounters
            ? encounters.length
            : rangeFrom + encounters.length - 1,
          total: totalCount,
        })
      : undefined;
  const dateRange =
    Array.isArray(dateState.selected) ||
    ((patient_filter || encounterClass === "imp") &&
      !created_date_after &&
      !created_date_before)
      ? {}
      : dateState.selected;

  return (
    <Page
      title={t("encounter_class_encounters", {
        encounterClassName: encounterClass
          ? t(`encounter_class__${encounterClass}`)
          : t("all"),
      })}
      componentRight={
        <Badge variant="neutral" className="ml-2 w-max">
          {isFetching
            ? t("loading")
            : t("entity_count", {
                count: queryEncounters?.count ?? 0,
                entity: "Encounter",
              })}
        </Badge>
      }
    >
      <Frame ref={frameRef} className="mt-4">
        {/* Search and filters on the left, view tabs on the right, and
            mobile applied-search chips below. */}
        <FrameHeader className="@container/toolbar gap-2">
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 @4xl/toolbar:flex-nowrap">
            <div className="flex w-full min-w-0 items-center gap-2 @4xl/toolbar:w-auto @4xl/toolbar:min-w-96 @4xl/toolbar:max-w-144 @4xl/toolbar:flex-1 @4xl/toolbar:has-[[data-slot=patient-search-applied]+[data-slot=patient-search-applied]]:max-w-160">
              <EncounterSearch
                className="w-full"
                previewQueryParams={listFilterParams}
                applied={isMobile ? {} : appliedSearch}
                onApplyText={applySearchText}
                onRemoveText={removeSearchText}
                onSelectPatient={selectPatient}
                onRemovePatient={removePatient}
                onClearAll={clearSearch}
              />
            </div>
            {/* On mobile the filters and Date share their row equally. Both
              halves are unpadded wrappers, so flex-basis 0 splits it evenly. */}
            <div className="shrink-0 max-md:min-w-0 max-md:flex-1 max-md:basis-0">
              <MultiFilter
                compact
                className="max-md:w-full"
                selectedFilters={toolbarFilters}
                onFilterChange={handleFilterChange}
                onOperationChange={handleOperationChange}
                onClearAll={() =>
                  handleClearFilters(Object.keys(toolbarFilters))
                }
                onClearFilter={handleClearFilter}
                facilityId={facilityId}
              />
            </div>
            <div className="shrink-0 max-md:min-w-0 max-md:flex-1 max-md:basis-0">
              <DateFilterButton
                filter={dateState.filter}
                selected={dateRange}
                onFilterChange={handleFilterChange}
                className="max-md:w-full max-md:max-w-none max-md:justify-start"
              />
            </div>
            {!cardsOnly && (
              <EncounterViewTabs
                view={view}
                onChange={changeView}
                className="ml-auto shrink-0"
              />
            )}
          </div>

          {isMobile && (
            <EncounterSearchChips
              applied={appliedSearch}
              onRemoveText={removeSearchText}
              onRemovePatient={removePatient}
            />
          )}
        </FrameHeader>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={view}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            // The card grid counts columns from the frame's width, which the
            // sidebar changes, not the viewport's.
            className="@container"
          >
            {!isFetching && encounters.length === 0 ? (
              <EncounterListEmptyState
                hasDateRange={!!(created_date_after || created_date_before)}
                applied={appliedNames}
                onClearFilters={clearEmptyStateFilters}
                onShowAnyDate={showAnyDate}
              />
            ) : view === "list" ? (
              // One panel holds the table; its own container border is
              // dropped so only the frame and the panel draw borders.
              <FramePanel className="overflow-hidden p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0">
                <EncounterTable
                  encounters={encounters}
                  facilityId={facilityId}
                  loading={isFetching}
                />
              </FramePanel>
            ) : (
              <div className="grid grid-cols-1 gap-2 @2xl:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-4">
                {isFetching ? (
                  <CardGridSkeleton count={6} />
                ) : (
                  encounters.map(
                    (encounter: EncounterListRead | EncounterRead) => (
                      <EncounterInfoCard
                        key={encounter.id}
                        encounter={encounter}
                        facilityId={facilityId}
                      />
                    ),
                  )
                )}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
        {(showingRange || hasMorePages) && (
          <FrameFooter className="flex-row flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {showingRange}
            </span>
            {hasMorePages && queryEncounters && (
              <Pagination totalCount={queryEncounters.count} noMargin />
            )}
          </FrameFooter>
        )}
      </Frame>
    </Page>
  );
}
