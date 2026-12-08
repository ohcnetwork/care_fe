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

interface FacilityOrganizationNavbarProps {
  facilityId: string;
  selectedOrganizationId: string | null;
  expandedOrganizations: Set<string>;
  onToggleExpand: (organizationId: string) => void;
  onOrganizationSelect: (organization: FacilityOrganizationRead) => void;
}

export default function FacilityOrganizationNavbar({
  facilityId,
  selectedOrganizationId,
  expandedOrganizations,
  onToggleExpand,
  onOrganizationSelect,
}: FacilityOrganizationNavbarProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const term = search.trim();
  const { data: allOrganizations, isError } = useQuery({
    queryKey: ["facilityOrganization", "list", facilityId],
    queryFn: query(facilityOrganizationApi.list, {
      pathParams: { facilityId },
      queryParams: { parent: "", limit: 100 },
    }),
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });
  const {
    data: searchData,
    isLoading: isSearching,
    isFetchingNextPage,
    ref,
  } = useInfiniteList({
    queryKey: ["facilityOrganization", "tree-search", facilityId, term],
    ...query.infinite(facilityOrganizationApi.list, {
      pathParams: { facilityId },
      queryParams: { name: term },
      pageSize: 30,
      debounceInterval: 300,
    }),
    enabled: !!term,
  });
  const searchResults = searchData?.results ?? [];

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
          isSearching ? (
            <LocationTreeSkeleton />
          ) : searchResults.length ? (
            <>
              <ul aria-label={t("search_departments_placeholder")}>
                {searchResults.map((organization) => {
                  const places: string[] = [];
                  for (
                    let parent = organization.parent;
                    parent;
                    parent = parent.parent
                  ) {
                    places.unshift(parent.name);
                  }
                  return (
                    <li key={organization.id}>
                      <button
                        type="button"
                        className="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onClick={() => {
                          onOrganizationSelect(organization);
                          setSearch("");
                        }}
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
                })}
              </ul>
              <div ref={ref} className="flex h-8 items-center justify-center">
                {isFetchingNextPage && <Spinner />}
              </div>
            </>
          ) : (
            <p className="p-2 text-sm text-muted-foreground">
              {t("no_departments_found")}
            </p>
          )
        ) : (
          <nav aria-label={t("departments_or_teams")}>
            {isError ? (
              <p className="p-2 text-sm text-destructive">
                {t("something_went_wrong")}
              </p>
            ) : !allOrganizations ? (
              <LocationTreeSkeleton />
            ) : allOrganizations.results.length ? (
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
            ) : (
              <p className="p-2 text-sm text-muted-foreground">
                {t("no_departments_found")}
              </p>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
