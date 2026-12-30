import { Spinner } from "@/components/ui/spinner";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  ChevronDown as CaretDownIcon,
  Check as CheckIcon,
  ChevronRight,
  Search,
  X,
  XIcon,
} from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { Avatar } from "@/components/Common/Avatar";

import { ScheduleResourceIcon } from "@/components/Schedule/ScheduleResourceIcon";
import { COLOR_PALETTE } from "@/components/ui/multi-filter/utils/Utils";
import useBreakpoints from "@/hooks/useBreakpoints";
import { cn } from "@/lib/utils";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";
import facilityOrganizationApi from "@/types/facilityOrganization/facilityOrganizationApi";
import {
  formatScheduleResourceName,
  SchedulableResourceType,
} from "@/types/scheduling/schedule";
import scheduleApi from "@/types/scheduling/scheduleApi";
import { UserReadMinimal } from "@/types/user/user";
import query from "@/Utils/request/query";
import { NonEmptyArray } from "@/Utils/types";
import { formatName } from "@/Utils/utils";

const getColorForTag = (uuid: string) => {
  let hash = 0;
  for (let i = 0; i < uuid.length; i++) {
    hash = (hash * 31 + uuid.charCodeAt(i)) >>> 0;
  }
  return COLOR_PALETTE[hash % COLOR_PALETTE.length];
};

interface Props {
  selected: UserReadMinimal[];
  onSelect: (users: UserReadMinimal[]) => void;
  facilityId: string;
  multiple?: boolean;
}

const MULTI_SELECT_SHOW_LIMIT = 5;

export const PractitionerSelector = ({
  facilityId,
  selected,
  onSelect,
  multiple = true,
}: Props) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [navigationStack, setNavigationStack] = useState<
    FacilityOrganizationRead[]
  >([]);
  const [currentOrganizationId, setCurrentOrganizationId] = useState<
    string | null
  >(null);
  const [showAllOrgs, setShowAllOrgs] = useState(false);
  const isMobile = useBreakpoints({ default: true, sm: false });

  // Fetch root organizations - default to user's departments only
  const { data: organizationsResponse } = useQuery({
    queryKey: ["facilityOrganizations", facilityId, showAllOrgs, searchQuery],
    queryFn: query(
      showAllOrgs
        ? facilityOrganizationApi.list
        : facilityOrganizationApi.listMine,
      {
        pathParams: { facilityId },
        queryParams: {
          name: searchQuery,
          ...(searchQuery ? {} : { parent: "" }),
          active: true,
          limit: 100,
        },
      },
    ),
    enabled: open,
  });

  const organizations = useMemo(
    () => organizationsResponse?.results || [],
    [organizationsResponse?.results],
  );

  // Fetch users for current organization
  const { data: organizationUsers, isLoading: isLoadingOrganizationUsers } =
    useQuery({
      queryKey: ["organizationUsers", facilityId, currentOrganizationId],
      queryFn: async ({ signal }) => {
        // Try availableUsers API with organization filter first
        try {
          const response = await query(
            scheduleApi.appointments.availableUsers,
            {
              pathParams: { facilityId },
              queryParams: { organization_ids: currentOrganizationId! },
            },
          )({ signal });
          return response;
        } catch (_error) {
          // Fallback to facilityOrganizationApi.listUsers if availableUsers doesn't support organization filter
          const response = await query.paginated(
            facilityOrganizationApi.listUsers,
            {
              pathParams: {
                facilityId,
                organizationId: currentOrganizationId!,
              },
            },
          )({ signal });
          // Transform the response to match availableUsers format
          return {
            users: response.results.map((userRole) => userRole.user),
          };
        }
      },
      enabled: !!currentOrganizationId,
    });

  // All Dept. filters one roster locally. Keep empty searches separate so
  // clearing the input skips filtering. My Dept. can send different IDs per term.
  const {
    data: allPractitioners,
    isError: practitionersFailed,
    refetch: retryPractitioners,
  } = useQuery({
    queryKey: [
      "allPractitioners",
      facilityId,
      showAllOrgs && searchQuery ? null : searchQuery,
      showAllOrgs,
    ],
    queryFn: query(scheduleApi.appointments.availableUsers, {
      pathParams: { facilityId },
      queryParams: {
        ...(showAllOrgs
          ? {}
          : {
              organization_ids: organizations.map((org) => org.id).join(","),
            }),
      },
    }),
    select: (data: { users: UserReadMinimal[] }) =>
      data.users.filter((user) =>
        formatName(user).toLowerCase().includes(searchQuery.toLowerCase()),
      ),
    enabled: open && !!searchQuery && searchQuery.length > 0,
  });

  // Fetch child organizations for current navigation level
  const { data: childOrganizations } = useQuery({
    queryKey: ["childOrganizations", facilityId, currentOrganizationId],
    queryFn: query(facilityOrganizationApi.list, {
      pathParams: { facilityId },
      queryParams: {
        parent: currentOrganizationId!,
        active: true,
      },
    }),
    enabled: !!currentOrganizationId,
  });

  const getItemValue = (user: UserReadMinimal) => {
    return `${formatName(user)} ${user.username}`;
  };

  const handleOrganizationClick = (organization: FacilityOrganizationRead) => {
    if (organization.has_children) {
      // Navigate to child organizations
      setNavigationStack((prev) => [...prev, organization]);
      setCurrentOrganizationId(organization.id);
    } else {
      // Show users for this organization
      setCurrentOrganizationId(organization.id);
    }
  };

  const handleSelectAll = (users: UserReadMinimal[]) => {
    onSelect([...selected, ...users]);
  };

  const handleClearAll = () => {
    onSelect([]);
  };

  const clearOrganizationUsers = (organizationUsers: {
    users: UserReadMinimal[];
  }) => {
    const remainingSelected = selected.filter(
      (s) => !organizationUsers.users.some((u) => u.id === s.id),
    );
    onSelect(remainingSelected);
  };

  const handleUserSelect = (user: UserReadMinimal) => {
    if (selected && multiple) {
      onSelect([...selected, user]);
    } else {
      onSelect([user]);
    }
    // Close the sidebar after selection
    setCurrentOrganizationId(null);
    setNavigationStack([]);
    if (!multiple) {
      setOpen(false);
    }
  };

  const handleBackNavigation = () => {
    if (navigationStack.length > 0) {
      const newStack = navigationStack.slice(0, -1);
      setNavigationStack(newStack);
      if (newStack.length > 0) {
        setCurrentOrganizationId(newStack[newStack.length - 1].id);
      } else {
        setCurrentOrganizationId(null);
      }
    } else {
      setCurrentOrganizationId(null);
    }
  };

  const handleChildOrganizationClick = (
    organization: FacilityOrganizationRead,
  ) => {
    if (organization.has_children) {
      // Navigate deeper into child organizations
      setNavigationStack((prev) => [...prev, organization]);
      setCurrentOrganizationId(organization.id);
    } else {
      // Show users for this child organization
      setCurrentOrganizationId(organization.id);
    }
  };

  const triggerButton = multiple ? (
    <Button
      variant="secondary"
      role="combobox"
      aria-label={t("select_practitioners")}
      className="size-8! rounded-full"
    >
      {selected && selected.length > MULTI_SELECT_SHOW_LIMIT ? (
        <span className="text-xs text-gray-500">
          +{selected.length - MULTI_SELECT_SHOW_LIMIT}
        </span>
      ) : (
        <CareIcon icon="l-plus" className="size-4" />
      )}
    </Button>
  ) : (
    <Button
      variant="outline"
      role="combobox"
      aria-label={t("select_practitioner")}
      aria-expanded={open}
      className="min-w-0 w-full justify-start"
    >
      {selected[0] ? (
        <div className="flex min-w-0 items-center gap-2">
          <ScheduleResourceIcon
            resource={{
              resource_type: SchedulableResourceType.Practitioner,
              resource: selected[0],
            }}
            className="size-6"
          />
          <span className="truncate">
            {formatScheduleResourceName({
              resource_type: SchedulableResourceType.Practitioner,
              resource: selected[0],
            })}
          </span>
        </div>
      ) : (
        <span className="truncate text-placeholder-foreground">
          {t("select_practitioner")}
        </span>
      )}
      <CaretDownIcon className="ml-auto" />
    </Button>
  );

  const content = (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Main Content */}
      {!currentOrganizationId && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Header */}
          <div className="px-3 py-2 border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Building2 className="size-4 shrink-0 text-muted-foreground" />
                <span className="text-sm font-medium">
                  {t("select_practitioners")}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowAllOrgs(!showAllOrgs)}
                aria-pressed={showAllOrgs}
              >
                {showAllOrgs ? t("all_dept") : t("my_dept")}
              </Button>
            </div>
          </div>

          <Command className="border-0">
            <CommandInput
              placeholder={t("search_departments_and_practitioners")}
              aria-label={t("search_departments_and_practitioners")}
              value={searchQuery}
              onValueChange={(value) => {
                setSearchQuery(value);
                if (showAllOrgs && practitionersFailed && value) {
                  void retryPractitioners({ cancelRefetch: false });
                }
              }}
              wrapperClassName="border-b border-gray-100 p-2 shadow-xs md:pt-2"
              className="text-base sm:text-sm"
            />

            <CommandList className="scrollbar-gutter-auto md:max-h-[30dvh]">
              <CommandEmpty>
                {searchQuery ? (
                  <div className="p-6 text-center text-gray-500">
                    <Search className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <div className="text-sm">
                      {t("no_results")} "{searchQuery}"
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center text-gray-500">
                    <Building2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <div className="text-sm">{t("no_organizations_found")}</div>
                  </div>
                )}
              </CommandEmpty>

              {/* Selected Practitioners - Show at the top */}
              {selected && selected.length > 0 && (
                <CommandGroup>
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                      {t("selected")}
                    </span>
                    {multiple && selected.length > 1 && (
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={handleClearAll}
                      >
                        {t("clear_all")}
                      </Button>
                    )}
                  </div>
                  {selected.map((user) => (
                    <CommandItem
                      key={user.id}
                      value={getItemValue(user)}
                      onSelect={() => {
                        onSelect(selected.filter((s) => s.id !== user.id));
                      }}
                      className="flex items-center gap-2 p-2 cursor-pointer hover:bg-gray-50"
                    >
                      <Avatar
                        lazyImage
                        imageUrl={user.profile_picture_url}
                        name={formatName(user, true)}
                        className="size-6"
                      />
                      <div className="flex flex-col min-w-0 flex-1">
                        <span
                          className="truncate text-sm font-medium"
                          title={formatName(user)}
                        >
                          {formatName(user)}
                        </span>
                      </div>
                      <XIcon className="ml-auto" />
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {/* Organizations Section */}
              {organizations.length > 0 && (
                <CommandGroup heading={t("departments")}>
                  {organizations.map((organization) => (
                    <CommandItem
                      key={organization.id}
                      value={organization.name}
                      onSelect={() => handleOrganizationClick(organization)}
                      className="flex items-center justify-between p-2 cursor-pointer hover:bg-gray-50"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="flex-shrink-0">
                          <div
                            className={cn(
                              "h-3 w-3 rounded-full flex-shrink-0 border",
                              getColorForTag(organization.id),
                            )}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-sm truncate">
                            {organization.name}
                          </div>
                          {organization.description && (
                            <div className="text-xs text-gray-500 truncate mt-0.5">
                              {organization.description}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {organization.has_children && (
                          <ChevronRight className="h-4 w-4 text-gray-500" />
                        )}
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}

              {/* Search Results - Practitioners */}
              {searchQuery &&
              allPractitioners?.length &&
              allPractitioners?.length > 0 ? (
                <CommandGroup heading={t("practitioners")}>
                  {allPractitioners?.map((user) => {
                    const isSelected = selected?.some((s) => s.id === user.id);

                    return (
                      <CommandItem
                        key={user.id}
                        value={getItemValue(user)}
                        onSelect={() => {
                          if (!isSelected) {
                            handleUserSelect(user);
                          }
                        }}
                        className="flex items-center gap-2 p-2 cursor-pointer hover:bg-gray-50"
                      >
                        <Avatar
                          lazyImage
                          imageUrl={user.profile_picture_url}
                          name={formatName(user, true)}
                          className="size-6"
                        />
                        <div className="flex flex-col min-w-0 flex-1">
                          <span
                            className="truncate text-sm font-medium"
                            title={formatName(user)}
                          >
                            {formatName(user)}
                          </span>
                        </div>
                        {isSelected && (
                          <CheckIcon className="h-4 w-4 text-gray-700" />
                        )}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              ) : null}
            </CommandList>
          </Command>
        </div>
      )}

      {/* Sidebar */}
      {currentOrganizationId && (
        <div className="flex min-h-0 flex-1 flex-col border-l border-gray-200">
          {/* Sidebar Header */}
          <div className="px-4 py-3 border-b bg-gray-50">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleBackNavigation}
                  className="h-6 w-6 p-0"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <Building2 className="h-4 w-4 text-gray-500" />
                <span className="text-sm font-medium text-gray-600">
                  {navigationStack.length > 0
                    ? navigationStack[navigationStack.length - 1].name
                    : organizations.find(
                        (org) => org.id === currentOrganizationId,
                      )?.name || t("organization")}
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCurrentOrganizationId(null);
                  setNavigationStack([]);
                }}
                className="h-6 px-2 text-xs text-gray-500 hover:text-gray-700"
              >
                <X className="h-3 w-3" />
              </Button>
            </div>
          </div>

          {/* Sidebar Content */}
          <div className="min-h-0 flex-1 overflow-y-auto md:max-h-[400px]">
            {/* Show child organizations if current org has children */}
            {childOrganizations?.results?.length &&
            childOrganizations.results.length > 0 ? (
              <div className="p-2">
                <h3 className="px-2 py-1 text-xs font-medium text-gray-500 uppercase tracking-wide">
                  {t("departments")}
                </h3>
                {childOrganizations.results.map((organization) => (
                  <Button
                    type="button"
                    variant="ghost"
                    key={organization.id}
                    className="h-auto w-full justify-start text-left whitespace-normal flex items-center gap-3 p-3 rounded-lg hover:bg-gray-50 cursor-pointer"
                    onClick={() => handleChildOrganizationClick(organization)}
                  >
                    <div className="flex-shrink-0">
                      <div
                        className={cn(
                          "h-3 w-3 rounded-full flex-shrink-0 border",
                          getColorForTag(organization.id),
                        )}
                      />
                    </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-medium text-sm truncate">
                        {organization.name}
                      </span>
                      {organization.description && (
                        <span className="text-xs text-gray-500 truncate mt-0.5">
                          {organization.description}
                        </span>
                      )}
                    </div>
                    {organization.has_children && (
                      <ChevronRight className="h-4 w-4 text-gray-500" />
                    )}
                  </Button>
                ))}
              </div>
            ) : null}
            {/* Show users for current organization */}
            <div className="p-2">
              {isLoadingOrganizationUsers ? (
                <div className="p-6 space-y-3">
                  <div className="flex items-center gap-3">
                    <Spinner className="h-4 w-4 animate-spin" />
                    <div className="space-y-1 flex-1">
                      <div className="h-4 w-3/4 bg-gray-200 rounded animate-pulse" />
                      <div className="h-3 w-1/2 bg-gray-200 rounded animate-pulse" />
                    </div>
                  </div>
                </div>
              ) : organizationUsers?.users?.length ? (
                <>
                  <div className="flex items-center justify-between">
                    <h3 className="px-2 py-1 text-sm font-medium text-gray-500 uppercase tracking-wide">
                      {t("practitioners")}
                    </h3>
                    {multiple && (
                      <div className="max-h-[400px] overflow-y-auto space-x-1">
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            handleSelectAll(
                              organizationUsers.users as NonEmptyArray<UserReadMinimal>,
                            );
                          }}
                        >
                          {t("select_all")}
                        </Button>
                        {selected.filter((s) =>
                          organizationUsers.users.some((u) => u.id === s.id),
                        ).length > 1 && (
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() =>
                              clearOrganizationUsers(organizationUsers)
                            }
                          >
                            {t("clear_all")}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                  {organizationUsers.users.map((user) => {
                    const isSelected = selected?.some((s) => s.id === user.id);

                    return (
                      <Button
                        type="button"
                        variant="ghost"
                        key={user.id}
                        className="h-auto w-full justify-start text-left whitespace-normal flex items-center gap-3 p-3 rounded-lg hover:bg-gray-50 cursor-pointer"
                        onClick={() => !isSelected && handleUserSelect(user)}
                      >
                        <Avatar
                          lazyImage
                          imageUrl={user.profile_picture_url}
                          name={formatName(user, true)}
                          className="size-8"
                        />
                        <div className="flex flex-col min-w-0 flex-1">
                          <span
                            className="truncate text-sm font-medium"
                            title={formatName(user)}
                          >
                            {formatName(user)}
                          </span>
                        </div>
                        {isSelected && (
                          <CheckIcon className="h-4 w-4 text-gray-700" />
                        )}
                      </Button>
                    );
                  })}
                </>
              ) : (
                <div className="p-6 text-center text-gray-500">
                  <Building2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <div className="text-sm">{t("no_users_in_organization")}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex items-center gap-2">
      {multiple && (
        <div className="order-last sm:order-first">
          {selected && selected.length > 0 && (
            <div className="flex items-center gap-1">
              {selected.slice(0, MULTI_SELECT_SHOW_LIMIT).map((user) => (
                <Fragment key={user.id}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Avatar
                        imageUrl={user.profile_picture_url}
                        name={formatName(user, true)}
                        className="size-8 cursor-pointer"
                      />
                    </TooltipTrigger>
                    <TooltipContent className="flex flex-col gap-0">
                      <span className="text-sm font-medium">
                        {formatName(user)}
                      </span>
                      <span className="text-xs text-gray-300 truncate">
                        {user.username}
                      </span>
                    </TooltipContent>
                  </Tooltip>
                </Fragment>
              ))}
            </div>
          )}
        </div>
      )}
      {isMobile ? (
        <Drawer
          open={open}
          onOpenChange={(newOpen) => {
            setOpen(newOpen);
            if (!newOpen) {
              setSearchQuery("");
              setCurrentOrganizationId(null);
              setNavigationStack([]);
            }
          }}
        >
          <DrawerTrigger asChild>{triggerButton}</DrawerTrigger>
          <DrawerContent aria-describedby={undefined} height="fixed">
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
              {content}
            </div>
          </DrawerContent>
        </Drawer>
      ) : (
        <Popover
          open={open}
          onOpenChange={(newOpen) => {
            setOpen(newOpen);
            if (!newOpen) {
              setSearchQuery("");
              setCurrentOrganizationId(null);
              setNavigationStack([]);
            }
          }}
          modal={true}
        >
          <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
          <PopoverContent
            align="start"
            side="bottom"
            className="w-[max(var(--anchor-width),24rem)] max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0"
          >
            {content}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
};
