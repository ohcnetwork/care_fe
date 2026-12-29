import { useQuery } from "@tanstack/react-query";
import { Building2, ChevronDown, Search } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

import { LocationTreeSkeleton } from "@/components/Location/LocationTreeSkeleton";

import query from "@/Utils/request/query";
import { useInfiniteList } from "@/hooks/useInfiniteList";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";
import facilityOrganizationApi from "@/types/facilityOrganization/facilityOrganizationApi";

interface OrganizationTreeNodeProps {
  organization: FacilityOrganizationRead;
  selectedOrganizationId: string | null;
  onSelect: (organization: FacilityOrganizationRead) => void;
  expandedOrganizations: Set<string>;
  onToggleExpand: (organizationId: string) => void;
  facilityId: string;
}

function OrganizationTreeNode({
  organization,
  selectedOrganizationId,
  onSelect,
  expandedOrganizations,
  onToggleExpand,
  facilityId,
}: OrganizationTreeNodeProps) {
  const { t } = useTranslation();
  const childrenId = useId();
  const isSelected = organization.id === selectedOrganizationId;
  const expanded =
    organization.has_children && expandedOrganizations.has(organization.id);

  const { data: children, isLoading } = useQuery({
    queryKey: ["facilityOrganization", "list", facilityId, organization.id],
    queryFn: query(facilityOrganizationApi.list, {
      pathParams: { facilityId },
      queryParams: { parent: organization.id },
    }),
    enabled: expanded,
  });
  const showChildren = expanded && !!children?.results.length;

  return (
    <li>
      <div
        className={cn(
          "flex min-h-11 min-w-0 items-center gap-2 rounded-md px-2 text-sm",
          isSelected
            ? "bg-primary/10 font-medium text-primary"
            : "hover:bg-muted",
        )}
      >
        <button
          type="button"
          aria-current={isSelected ? "true" : undefined}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md py-2 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          onClick={() => onSelect(organization)}
        >
          <Building2
            className={cn(
              "size-4 shrink-0",
              !isSelected && "text-muted-foreground",
            )}
            aria-hidden="true"
          />
          <span className="min-w-0 leading-tight wrap-anywhere">
            {organization.name}
          </span>
        </button>
        {organization.has_children && (
          <Button
            type="button"
            variant="tertiary"
            size="icon"
            className="size-9 shrink-0"
            aria-expanded={expanded}
            aria-busy={(expanded && isLoading) || undefined}
            aria-controls={showChildren ? childrenId : undefined}
            aria-label={`${t(expanded ? "collapse" : "expand")} ${organization.name}`}
            onClick={() => onToggleExpand(organization.id)}
          >
            {expanded && isLoading ? (
              <Spinner />
            ) : (
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "transition-transform motion-reduce:transition-none",
                  expanded && "rotate-180",
                )}
              />
            )}
          </Button>
        )}
      </div>
      {showChildren && (
        <ul id={childrenId} className="ms-2.5 min-w-0">
          {children.results.map((child) => (
            <OrganizationTreeNode
              key={child.id}
              organization={child}
              selectedOrganizationId={selectedOrganizationId}
              onSelect={onSelect}
              expandedOrganizations={expandedOrganizations}
              onToggleExpand={onToggleExpand}
              facilityId={facilityId}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function ErrorWithRetry({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="space-y-2 p-2 text-sm">
      <p className="text-destructive">{t("something_went_wrong")}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {t("retry")}
      </Button>
    </div>
  );
}

function OrganizationSearchResultRow({
  organization,
  onSelect,
}: {
  organization: FacilityOrganizationRead;
  onSelect: (organization: FacilityOrganizationRead) => void;
}) {
  const places: string[] = [];
  for (let parent = organization.parent; parent; parent = parent.parent) {
    places.unshift(parent.name);
  }

  return (
    <li>
      <button
        type="button"
        className="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        onClick={() => onSelect(organization)}
      >
        <Building2
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="min-w-0">
          <span className="block leading-tight wrap-anywhere">
            {organization.name}
          </span>
          {places.length > 0 && (
            <span className="block text-xs leading-tight wrap-anywhere text-muted-foreground">
              {places.join(" / ")}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

interface OrganizationSearchResultsProps {
  facilityId: string;
  term: string;
  onSelect: (organization: FacilityOrganizationRead) => void;
}

function OrganizationSearchResults({
  facilityId,
  term,
  onSelect,
}: OrganizationSearchResultsProps) {
  const { t } = useTranslation();
  const {
    data,
    isLoading,
    isError,
    isFetchNextPageError,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
    ref,
  } = useInfiniteList({
    queryKey: ["facilityOrganization", "tree-search", facilityId, term],
    ...query.infinite(facilityOrganizationApi.list, {
      pathParams: { facilityId },
      queryParams: { name: term },
      pageSize: 30,
      debounceInterval: 300,
    }),
  });
  const retryNextPage = () => {
    void fetchNextPage();
  };

  if (isLoading) return <LocationTreeSkeleton />;
  if (isError && !data) return <ErrorWithRetry onRetry={() => refetch()} />;

  const results = data?.results ?? [];
  if (!results.length) {
    return (
      <p className="p-2 text-sm text-muted-foreground">
        {t("no_departments_found")}
      </p>
    );
  }

  return (
    <>
      <ul aria-label={t("search_departments_placeholder")}>
        {results.map((organization) => (
          <OrganizationSearchResultRow
            key={organization.id}
            organization={organization}
            onSelect={onSelect}
          />
        ))}
      </ul>
      {isFetchNextPageError ? (
        <ErrorWithRetry onRetry={retryNextPage} />
      ) : (
        <div ref={ref} className="flex h-8 items-center justify-center">
          {isFetchingNextPage && <Spinner />}
        </div>
      )}
    </>
  );
}

interface FacilityOrganizationNavbarProps {
  facilityId: string;
  selectedOrganizationId: string | null;
  expandedOrganizations: Set<string>;
  onToggleExpand: (organizationId: string) => void;
  onOrganizationSelect: (organization: FacilityOrganizationRead) => void;
}

function OrganizationTree({
  facilityId,
  selectedOrganizationId,
  expandedOrganizations,
  onToggleExpand,
  onOrganizationSelect,
}: FacilityOrganizationNavbarProps) {
  const { t } = useTranslation();
  const {
    data: allOrganizations,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["facilityOrganization", "list", facilityId],
    queryFn: query(facilityOrganizationApi.list, {
      pathParams: { facilityId },
      queryParams: { parent: "", limit: 100 },
    }),
    refetchOnWindowFocus: false,
  });

  // A failed refresh keeps the tree that is already loaded.
  if (isError && !allOrganizations) {
    return <ErrorWithRetry onRetry={() => refetch()} />;
  }
  if (!allOrganizations) return <LocationTreeSkeleton />;
  if (!allOrganizations.results.length) {
    return (
      <p className="p-2 text-sm text-muted-foreground">
        {t("no_departments_found")}
      </p>
    );
  }

  return (
    <nav aria-label={t("departments_or_teams")}>
      <ul>
        {allOrganizations.results.map((organization) => (
          <OrganizationTreeNode
            key={organization.id}
            organization={organization}
            selectedOrganizationId={selectedOrganizationId}
            onSelect={onOrganizationSelect}
            expandedOrganizations={expandedOrganizations}
            onToggleExpand={onToggleExpand}
            facilityId={facilityId}
          />
        ))}
      </ul>
    </nav>
  );
}

export default function FacilityOrganizationNavbar(
  props: FacilityOrganizationNavbarProps,
) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const term = search.trim();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative shrink-0 border-b border-border p-2">
        <Search
          className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          className="pl-9 text-base sm:text-sm"
          aria-label={t("search_departments_placeholder")}
          placeholder={t("search_departments_placeholder")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto p-2",
          "[scrollbar-color:var(--color-border)_transparent] scrollbar-thin",
        )}
      >
        {term ? (
          <OrganizationSearchResults
            facilityId={props.facilityId}
            term={term}
            onSelect={(organization) => {
              props.onOrganizationSelect(organization);
              setSearch("");
            }}
          />
        ) : (
          <OrganizationTree {...props} />
        )}
      </div>
    </div>
  );
}
