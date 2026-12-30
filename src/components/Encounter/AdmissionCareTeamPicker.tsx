import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, Check, ChevronRight, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

import { Avatar } from "@/components/Common/Avatar";
import { useValueSetPreferences } from "@/components/Questionnaire/useValueSetPreferences";
import { useValueSetSearchResults } from "@/components/Questionnaire/useValueSetSearchResults";

import useBreakpoints from "@/hooks/useBreakpoints";

import { Code, CodeConceptMinimal } from "@/types/base/code/code";
import facilityApi from "@/types/facility/facilityApi";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";
import facilityOrganizationApi from "@/types/facilityOrganization/facilityOrganizationApi";
import { UserReadMinimal } from "@/types/user/user";
import query from "@/Utils/request/query";
import { formatName } from "@/Utils/utils";

const ROLE_SYSTEM = "system-practitioner-role-code";

interface Props {
  facilityId: string;
  /** The admission's departments, offered before anything is typed. */
  departments: FacilityOrganizationRead[];
  /** Heading for `departments`; defaults to the admission's wording. */
  departmentsHeading?: string;
  /** Members already on the team, marked in the staff list. */
  memberIds: string[];
  /** Opens at the role step for this member, to change their role. */
  editing?: UserReadMinimal;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: React.ReactElement;
  onPick: (member: UserReadMinimal, role: Code) => void;
}

/**
 * The care team picker: one surface for the person and then their role
 * (starred, then recent roles first). One search finds staff and
 * departments; opening a department lists its staff. The admission's
 * departments are offered before
 * anything is typed. Picking a role
 * adds the member and returns to the staff list for the next one; when
 * changing a member's role, it closes instead.
 */
export function AdmissionCareTeamPicker({
  facilityId,
  departments,
  departmentsHeading,
  memberIds,
  editing,
  open,
  onOpenChange,
  trigger,
  onPick,
}: Props) {
  const { t } = useTranslation();
  const isMobile = useBreakpoints({ default: true, sm: false });
  const [person, setPerson] = useState<UserReadMinimal | undefined>(editing);
  const [staffSearch, setStaffSearch] = useState("");
  const [roleSearch, setRoleSearch] = useState("");
  // The department opened from the results; without one, all staff.
  const [department, setDepartment] = useState<FacilityOrganizationRead>();
  const searchRef = useRef<HTMLInputElement>(null);
  const staffListRef = useRef<HTMLDivElement>(null);

  // Removing the focused element makes Base UI focus the popup, so render
  // the next step now and focus its search box before that happens.
  const goToStep = (update: () => void) => {
    flushSync(update);
    searchRef.current?.focus();
  };

  const changeOpen = (next: boolean) => {
    // Each opening starts afresh: at the role when editing, else the staff.
    if (next) {
      setPerson(editing);
      setDepartment(undefined);
      setStaffSearch("");
      setRoleSearch("");
    }
    onOpenChange(next);
  };

  const allStaffQuery = useQuery({
    queryKey: ["users", facilityId, "admission-care-team", staffSearch],
    queryFn: query.debounced(facilityApi.getUsers, {
      pathParams: { facilityId },
      queryParams: {
        search_text: staffSearch,
        limit: 30,
        is_service_account: false,
      },
    }),
    enabled: open && !person && !department,
  });
  const departmentStaffQuery = useQuery({
    queryKey: [
      "users",
      facilityId,
      department?.id,
      "admission-care-team",
      staffSearch,
    ],
    queryFn: query.debounced(facilityOrganizationApi.listUsers, {
      pathParams: { facilityId, organizationId: department?.id ?? "" },
      queryParams: {
        search_text: staffSearch,
        limit: 30,
        is_service_account: false,
      },
    }),
    enabled: open && !person && !!department,
  });
  const staffQuery = department ? departmentStaffQuery : allStaffQuery;
  const staffResults = department
    ? departmentStaffQuery.data?.results.map(({ user }) => user)
    : allStaffQuery.data?.results;

  // Departments whose names match the search, at any depth.
  const departmentSearchQuery = useQuery({
    queryKey: ["facilityOrganization", facilityId, "search", staffSearch],
    queryFn: query.debounced(facilityOrganizationApi.list, {
      pathParams: { facilityId },
      queryParams: { name: staffSearch, limit: 5 },
    }),
    enabled: open && !person && !department && !!staffSearch.trim(),
  });
  const shownDepartments = department
    ? []
    : staffSearch.trim()
      ? (departmentSearchQuery.data?.results ?? [])
      : departments;

  const isMember = (user: UserReadMinimal) => memberIds.includes(user.id);
  // Members can't be picked, so list them last to keep the highlighted row in view.
  const staff = [...(staffResults ?? [])].sort(
    (a, b) => Number(isMember(a)) - Number(isMember(b)),
  );

  // Departments load above the staff and can push the highlighted row out of view.
  const departmentCount = departmentSearchQuery.data?.results.length ?? 0;
  useEffect(() => {
    if (!departmentCount) return;
    const highlighted = staffListRef.current?.querySelector(
      '[aria-selected="true"]',
    );
    if (highlighted) highlighted.scrollIntoView({ block: "nearest" });
    else staffListRef.current?.scrollTo({ top: 0 });
  }, [departmentCount]);

  const { searchQuery: roleQuery, valuesetId } = useValueSetSearchResults({
    system: ROLE_SYSTEM,
    facilityId,
    count: 20,
    search: roleSearch,
    searchPostFix: "",
  });
  const {
    favouritesQuery,
    recentsQuery,
    addRecentMutation,
    canMutatePreferences,
  } = useValueSetPreferences({ system: ROLE_SYSTEM, facilityId, valuesetId });
  const matchesRoleSearch = ({ display }: CodeConceptMinimal) =>
    !!display?.toLowerCase().includes(roleSearch.toLowerCase());
  const starredRoles = (favouritesQuery.data ?? []).filter(matchesRoleSearch);
  const starredCodes = new Set(starredRoles.map(({ code }) => code));
  const recentRoles = (recentsQuery.data ?? []).filter(
    (concept) => !starredCodes.has(concept.code) && matchesRoleSearch(concept),
  );
  const listedCodes = new Set([
    ...starredCodes,
    ...recentRoles.map(({ code }) => code),
  ]);
  const roles = (roleQuery.data?.results ?? []).filter(
    ({ code }) => !listedCodes.has(code),
  );

  const pickRole = (concept: CodeConceptMinimal) => {
    if (!person) return;
    onPick(person, {
      system: concept.system,
      code: concept.code,
      display: concept.display,
    });
    if (canMutatePreferences) addRecentMutation.mutate(concept);
    if (editing) {
      onOpenChange(false);
    } else {
      // Ready for the next member.
      goToStep(() => {
        setPerson(undefined);
        setStaffSearch("");
        setRoleSearch("");
      });
    }
  };

  const openDepartment = (next: FacilityOrganizationRead | undefined) => {
    goToStep(() => {
      setDepartment(next);
      setStaffSearch("");
    });
  };

  // Each step (and each opened department) remounts its search box.
  const staffStep = (
    <Command
      key={`staff-${department?.id ?? "all"}`}
      shouldFilter={false}
      className="h-auto"
    >
      {department && (
        <div className="flex items-center gap-2 border-b border-border p-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("back")}
            onClick={() => openDepartment(undefined)}
          >
            <ArrowLeft />
          </Button>
          <Building2 className="size-4 shrink-0 text-muted-foreground" />
          <p className="min-w-0 truncate text-sm font-medium">
            {department.name}
          </p>
        </div>
      )}
      <CommandInput
        ref={searchRef}
        value={staffSearch}
        onValueChange={setStaffSearch}
        placeholder={
          department
            ? t("admission_search_staff")
            : t("admission_search_staff_or_departments")
        }
        autoFocus
      />
      <CommandList ref={staffListRef} className="max-h-72">
        <CommandEmpty>
          {staffQuery.isFetching || departmentSearchQuery.isFetching
            ? t("searching")
            : t("no_results")}
        </CommandEmpty>
        {shownDepartments.length > 0 && (
          <CommandGroup
            heading={
              staffSearch.trim()
                ? t("departments")
                : (departmentsHeading ??
                  t("admission_departments_of_admission"))
            }
          >
            {shownDepartments.map((organization) => (
              <CommandItem
                key={organization.id}
                value={`department-${organization.id}`}
                onSelect={() => openDepartment(organization)}
                className="gap-2"
              >
                <Building2 className="size-4 shrink-0 text-muted-foreground" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">
                    {organization.name}
                  </span>
                  {organization.parent?.name && (
                    <span className="truncate text-xs text-muted-foreground">
                      {organization.parent.name}
                    </span>
                  )}
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup
          heading={!department && staff.length ? t("staff") : undefined}
        >
          {staff.map((user) => {
            const added = isMember(user);
            return (
              <CommandItem
                key={user.id}
                value={user.id}
                disabled={added}
                onSelect={() => goToStep(() => setPerson(user))}
                className="gap-2"
              >
                <Avatar
                  name={formatName(user, true)}
                  imageUrl={user.profile_picture_url}
                  className="size-7 shrink-0 rounded-sm"
                />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">
                    {formatName(user)}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {user.username}
                  </span>
                </div>
                {added && (
                  <Badge variant="secondary" size="sm">
                    <Check />
                    {t("admission_on_care_team")}
                  </Badge>
                )}
              </CommandItem>
            );
          })}
        </CommandGroup>
      </CommandList>
    </Command>
  );

  const roleStep = person && (
    <Command key="role" shouldFilter={false} className="h-auto">
      <div className="flex items-center gap-2 border-b border-border p-2">
        {!editing && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("back")}
            onClick={() => goToStep(() => setPerson(undefined))}
          >
            <ArrowLeft />
          </Button>
        )}
        <Avatar
          name={formatName(person, true)}
          imageUrl={person.profile_picture_url}
          className="size-6 shrink-0 rounded-sm"
        />
        <p className="min-w-0 truncate text-sm">
          {t("admission_care_team_role", { name: formatName(person) })}
        </p>
      </div>
      <CommandInput
        ref={searchRef}
        value={roleSearch}
        onValueChange={setRoleSearch}
        placeholder={t("select_role")}
        autoFocus
      />
      <CommandList className="max-h-72">
        <CommandEmpty>
          {roleQuery.isFetching ? t("searching") : t("no_results")}
        </CommandEmpty>
        {starredRoles.length > 0 && (
          <CommandGroup heading={t("starred")}>
            {starredRoles.map((concept) => (
              <CommandItem
                key={concept.code}
                value={`starred-${concept.code}`}
                onSelect={() => pickRole(concept)}
              >
                <Star className="size-3.5 fill-current text-muted-foreground" />
                {concept.display}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {recentRoles.length > 0 && (
          <CommandGroup heading={t("recently_used")}>
            {recentRoles.map((concept) => (
              <CommandItem
                key={concept.code}
                value={`recent-${concept.code}`}
                onSelect={() => pickRole(concept)}
              >
                {concept.display}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup
          heading={
            roles.length && (starredRoles.length || recentRoles.length)
              ? t("roles")
              : undefined
          }
        >
          {roles.map((concept) => (
            <CommandItem
              key={concept.code}
              value={concept.code}
              onSelect={() => pickRole(concept)}
            >
              {concept.display}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );

  const title = person
    ? t("admission_care_team_role", { name: formatName(person) })
    : t("admission_add_care_team_member");
  const content = person ? roleStep : staffStep;

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={changeOpen}>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <DrawerContent height="fixed" className="p-1.5">
          <DrawerHeader className="pl-1 md:pb-2" showCloseButton>
            <DrawerTitle>{title}</DrawerTitle>
          </DrawerHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
            {content}
          </div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Popover open={open} onOpenChange={changeOpen} modal={true}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        aria-label={title}
        align="start"
        sideOffset={4}
        className="w-96 overflow-clip p-0"
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
