import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { InputGroup } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { useAppSidebar } from "@/components/ui/sidebar/app-sidebar-provider";
import { FacilitySwitcher } from "@/components/ui/sidebar/facility/facility-switcher";
import { OrganizationSwitcher } from "@/components/ui/sidebar/organization-switcher";
import { PatientSwitcher } from "@/components/ui/sidebar/patient-switcher";
import { ResponsibilitySwitcher } from "@/components/ui/sidebar/responsibility-switcher";
import { AppSidebarToggle } from "@/components/ui/sidebar/sidebar-toggle";

import { useRouteParams } from "@/hooks/useRouteParams";

import { CurrentUserRead } from "@/types/user/user";

import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";

interface WorkspaceHeaderProps {
  user?: CurrentUserRead;
  patient?: boolean;
  onSearch?: () => void;
}

export function WorkspaceHeader({
  user,
  patient,
  onSearch,
}: WorkspaceHeaderProps) {
  const { t } = useTranslation();
  const { innerWorkspace } = useAppSidebar();
  const { facilityId } = useRouteParams("/facility/:facilityId");
  const { organizationId } = useRouteParams("/organization/:organizationId");
  const { responsibilityId } = useRouteParams(
    "/responsibilities/:responsibilityId",
  );
  const facility = user?.facilities.find((item) => item.id === facilityId);
  // In a facility, the search finds patients first.
  const searchLabel = facilityId
    ? t("search_patients_and_actions")
    : t("search_page_actions");
  const organization = user?.organizations.find(
    (item) => item.id === organizationId,
  );

  return (
    <header
      data-cui-app-header
      className={cn(
        "sticky top-0 z-10 flex shrink-0 items-center gap-3 rounded-t-[inherit] border-b bg-background px-4",
        innerWorkspace ? "min-h-12" : "min-h-14",
      )}
    >
      <AppSidebarToggle />
      <Separator orientation="vertical" />
      <div
        className={cn("min-w-0 max-w-[min(20rem,65vw)]", patient && "ml-auto")}
      >
        {patient ? (
          <PatientSwitcher />
        ) : responsibilityId ? (
          <ResponsibilitySwitcher selectedResponsibilityId={responsibilityId} />
        ) : organization ? (
          <OrganizationSwitcher
            organizations={user?.organizations ?? []}
            selectedOrganization={organization}
          />
        ) : facility ? (
          <FacilitySwitcher
            facilities={user?.facilities ?? []}
            selectedFacility={facility}
          />
        ) : (
          <span className="truncate text-sm font-medium">{t("care")}</span>
        )}
      </div>
      {onSearch && (
        <div className="ml-auto flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={onSearch}
            aria-label={searchLabel}
            aria-haspopup="dialog"
            className="md:hidden"
          >
            <Search className="size-4" aria-hidden="true" />
          </Button>
          <InputGroup className="hidden h-9 w-52 text-sm md:flex">
            <Button
              variant="ghost"
              size="sm"
              data-slot="input-group-control"
              onClick={onSearch}
              aria-label={searchLabel}
              aria-haspopup="dialog"
              className="h-full min-w-0 w-full justify-start gap-2 rounded-[inherit] border-0 px-2 text-muted-foreground font-normal shadow-none"
            >
              <Search className="size-4" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-left">
                {facilityId ? t("search_patients") : t("search")}
              </span>
              <ShortcutBadge actionId="show-shortcuts" />
            </Button>
          </InputGroup>
        </div>
      )}
    </header>
  );
}
