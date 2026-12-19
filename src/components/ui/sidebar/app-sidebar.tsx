import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { AdminNav } from "@/components/ui/sidebar/admin-nav";
import { useAppSidebar } from "@/components/ui/sidebar/app-sidebar-provider";
import { CustomNavLinks } from "@/components/ui/sidebar/custom-nav-links";
import { FacilityNav } from "@/components/ui/sidebar/facility/facility-nav";
import { LocationNav } from "@/components/ui/sidebar/facility/location/location-nav";
import { LocationSwitcher } from "@/components/ui/sidebar/facility/location/location-switcher";
import { ServiceNav } from "@/components/ui/sidebar/facility/service/service-nav";
import { FacilitySettingsNav } from "@/components/ui/sidebar/facility/settings/facility-settings-nav";
import { FacilitySettingsSidebarHeader } from "@/components/ui/sidebar/facility/settings/facility-settings-sidebar-header";
import {
  FacilityNavUser,
  PatientNavUser,
} from "@/components/ui/sidebar/nav-user";
import { OrgNav } from "@/components/ui/sidebar/org-nav";
import { PatientNav } from "@/components/ui/sidebar/patient-nav";
import { ResponsibilityNav } from "@/components/ui/sidebar/responsibility-switcher";

import { useRouteParams } from "@/hooks/useRouteParams";
import { useLayoutFlags } from "@/lib/router/layoutFlags";
import { useLocationChange } from "@/lib/router/location";
import { getRouter } from "@/lib/router/routerRef";
import { ServiceSwitcher } from "./facility/service/service-switcher";

import PinPageDialog from "@/components/Common/PinPageDialog";
import { FacilityBareMinimum } from "@/types/facility/facility";
import type { NavScope } from "@/types/nav/customNavLink";
import { CurrentUserRead } from "@/types/user/user";

// The sidebar always carries the Care wordmark, whatever REACT_MAIN_LOGO is.
const logoOnLight = "/images/care_logo_on_light.svg";
const logoOnDark = "/images/care_logo_on_dark.svg";

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  user?: CurrentUserRead;
  facilitySidebar?: boolean;
  sidebarFor?: SidebarFor;
}

export enum SidebarFor {
  FACILITY = "facility",
  PATIENT = "patient",
  ADMIN = "admin",
}

interface OpenSidebar {
  location: boolean;
  service: boolean;
  facility: boolean;
  admin: boolean;
  patient: boolean;
  organization: boolean;
}

function getNavScope(open: OpenSidebar): NavScope {
  if (open.location) return "location";
  if (open.service) return "service";
  if (open.facility) return "facility";
  if (open.admin) return "admin";
  if (open.patient) return "patient";
  if (open.organization) return "organization";
  return "all";
}

export function AppSidebar({
  user,
  sidebarFor = SidebarFor.FACILITY,
  ...props
}: AppSidebarProps) {
  const { t } = useTranslation();

  const { facilityId } = useRouteParams("/facility/:facilityId");
  const { locationId } = useRouteParams("/facility/:_/locations/:locationId");
  const { organizationId } = useRouteParams("/organization/:organizationId");
  const { responsibilityId } = useRouteParams(
    "/responsibilities/:responsibilityId",
  );
  const { serviceId } = useRouteParams(
    "/facility/:facilityId/services/:serviceId",
  );

  const { workspace } = useLayoutFlags();
  const facilitySettingsSidebar =
    !!facilityId &&
    workspace === "settings" &&
    sidebarFor === SidebarFor.FACILITY;

  const facilitySidebar =
    !!facilityId &&
    !locationId &&
    !serviceId &&
    !facilitySettingsSidebar &&
    sidebarFor === SidebarFor.FACILITY;
  const facilityLocationSidebar =
    !!facilityId &&
    !!locationId &&
    !serviceId &&
    sidebarFor === SidebarFor.FACILITY;
  const facilityServiceSidebar =
    !!facilityId &&
    !!serviceId &&
    !locationId &&
    sidebarFor === SidebarFor.FACILITY;

  const patientSidebar = sidebarFor === SidebarFor.PATIENT;
  const adminSidebar = sidebarFor === SidebarFor.ADMIN;

  const { isMobile, setOpenMobile } = useSidebar();
  const {
    pinned,
    isOverlay,
    innerWorkspace,
    cancelClose,
    scheduleClose,
    handleSidebarFocus,
    handleSidebarBlur,
    handleToggleMouseEnter,
  } = useAppSidebar();
  const showHeader = pinned || isMobile || (innerWorkspace && isOverlay);
  const [selectedFacility, setSelectedFacility] =
    React.useState<FacilityBareMinimum | null>(null);

  const contentRef = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const content = contentRef.current;
    content?.scrollTo({ top: 0 });
    // The router restores the previous sidebar's scroll once the page has
    // rendered, so reset again then.
    const unsubscribe = getRouter().subscribe("onRendered", () => {
      content?.scrollTo({ top: 0 });
      unsubscribe();
    });
    return unsubscribe;
  }, [
    sidebarFor,
    facilitySettingsSidebar,
    facilityLocationSidebar,
    facilityServiceSidebar,
  ]);

  const userOrganizations = user?.organizations;
  const selectedOrganization = React.useMemo(() => {
    if (!userOrganizations || !organizationId) return undefined;
    return userOrganizations.find((org) => org.id === organizationId);
  }, [userOrganizations, organizationId]);

  const navScope = getNavScope({
    location: facilityLocationSidebar,
    service: facilityServiceSidebar,
    facility: facilitySidebar || facilitySettingsSidebar,
    admin: adminSidebar,
    patient: patientSidebar,
    organization: !!(responsibilityId || organizationId),
  });

  React.useEffect(() => {
    if (
      !user?.facilities ||
      !facilityId ||
      !(facilitySidebar || facilitySettingsSidebar)
    ) {
      setSelectedFacility(null);
      return;
    }

    const facility = user.facilities.find((f) => f.id === facilityId) || null;
    setSelectedFacility(facility);
  }, [facilityId, user?.facilities, facilitySidebar, facilitySettingsSidebar]);

  useLocationChange(() => {
    if (isMobile) {
      setOpenMobile(false);
    }
  });

  return (
    <Sidebar
      collapsible="offcanvas"
      variant={innerWorkspace ? "sidebar" : "inset"}
      onMouseEnter={cancelClose}
      onMouseLeave={scheduleClose}
      onFocusCapture={handleSidebarFocus}
      onBlurCapture={handleSidebarBlur}
      {...props}
      className={cn("z-30", props.className)}
    >
      <SidebarHeader
        inert={!showHeader}
        aria-hidden={!showHeader}
        className={cn(
          "shrink-0 overflow-hidden border-b",
          showHeader
            ? "border-border min-h-14 py-2"
            : "max-h-0 border-transparent py-0",
        )}
      >
        {facilitySettingsSidebar ? (
          <FacilitySettingsSidebarHeader />
        ) : facilityLocationSidebar ? (
          <LocationSwitcher />
        ) : facilityServiceSidebar ? (
          <ServiceSwitcher />
        ) : (
          <div
            className={cn(
              "flex items-center gap-2 px-2 transition-[opacity,transform] duration-150 ease-linear",
              showHeader
                ? "translate-y-0 opacity-100"
                : "-translate-y-2 opacity-0",
            )}
          >
            <Link
              to="/"
              aria-label={t("view_dashboard")}
              className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <img
                src={logoOnLight}
                alt={t("care")}
                className="h-9 w-auto max-w-full object-contain dark:hidden"
              />
              <img
                src={logoOnDark}
                alt={t("care")}
                className="hidden h-9 w-auto max-w-full object-contain dark:block"
              />
            </Link>
            {isMobile && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="ml-auto"
                aria-label={t("close_sidebar")}
                onClick={() => setOpenMobile(false)}
              >
                <X className="size-4" />
              </Button>
            )}
          </div>
        )}
      </SidebarHeader>

      <SidebarContent ref={contentRef} className="flex-auto">
        {facilityLocationSidebar && <LocationNav />}
        {facilitySettingsSidebar && <FacilitySettingsNav />}
        {facilityServiceSidebar && <ServiceNav />}
        {facilitySidebar &&
          !facilityLocationSidebar &&
          !facilityServiceSidebar &&
          !selectedOrganization && (
            <FacilityNav selectedFacility={selectedFacility} />
          )}
        {responsibilityId && <ResponsibilityNav />}
        {selectedOrganization && !responsibilityId && (
          <OrgNav organizations={user?.organizations || []} />
        )}
        {patientSidebar && <PatientNav />}
        {adminSidebar && <AdminNav />}
        {(facilitySidebar ||
          facilityLocationSidebar ||
          facilityServiceSidebar ||
          facilitySettingsSidebar) && <PinPageDialog />}
      </SidebarContent>

      <CustomNavLinks scope={navScope} />
      <SidebarFooter className="border-t">
        {patientSidebar ? (
          <PatientNavUser />
        ) : (
          <FacilityNavUser
            selectedFacilityId={
              facilitySidebar || facilitySettingsSidebar
                ? selectedFacility?.id
                : undefined
            }
          />
        )}
      </SidebarFooter>
      {!isMobile && (
        // Edge hover target that previews the collapsed sidebar, like the
        // header toggle. Leaving is handled by the Sidebar's onMouseLeave.
        // Starts below the header so it never overlaps the toggle's hit area.
        // Pointer-only (not focusable), so it stays out of the accessibility
        // tree and the header toggle remains the one "Toggle Sidebar" control.
        <SidebarRail
          aria-hidden="true"
          onMouseEnter={handleToggleMouseEnter}
          className="fixed top-[calc(var(--app-sidebar-offset)+(--spacing(2)))] left-0 right-auto! visible items-center justify-center after:hidden hover:group-data-[collapsible=offcanvas]:bg-sidebar-accent group-data-[state=expanded]:hidden"
        >
          <span
            aria-hidden="true"
            className="h-8 w-1 rounded-full bg-muted-foreground/40"
          />
        </SidebarRail>
      )}
    </Sidebar>
  );
}
