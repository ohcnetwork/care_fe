import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { atom, useAtom } from "jotai";
import { Building2 } from "lucide-react";
import React, { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CareUIPageTitle } from "@/components/ui/typography";

import Page from "@/components/Common/Page";
import { TreeLayout } from "@/components/Common/TreeLayout";

import query from "@/Utils/request/query";
import { navigate } from "@/lib/router/navigate";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";
import {
  FacilityOrganizationParent,
  FacilityOrganizationRead,
} from "@/types/facilityOrganization/facilityOrganization";
import facilityOrganizationApi from "@/types/facilityOrganization/facilityOrganizationApi";

import FacilityOrganizationUsers from "./FacilityOrganizationUsers";
import FacilityOrganizationView from "./FacilityOrganizationView";
import FacilityOrganizationNavbar from "./components/FacilityOrganizationNavbar";

interface Props {
  organizationId?: string;
  currentTab?: string;
}

// The list and each department are separate routes, so the page remounts
// between them: the open branches live outside it.
const expandedOrganizationsAtom = atom<Set<string>>(new Set<string>());

export default function FacilityOrganizationList({
  organizationId,
  currentTab = "departments",
}: Props) {
  const { t } = useTranslation();
  const [expandedOrganizations, setExpandedOrganizations] = useAtom(
    expandedOrganizationsAtom,
  );

  const { facilityId, facility } = useCurrentFacility();

  const { data: org } = useQuery({
    queryKey: ["facilityOrganization", organizationId],
    queryFn: query(facilityOrganizationApi.get, {
      pathParams: { facilityId, organizationId: organizationId! },
    }),
    enabled: !!organizationId,
  });

  const handleOrganizationSelect = useCallback(
    (organization: FacilityOrganizationRead) => {
      navigate({
        to: "/facility/$facilityId/settings/departments/$id/$tab",
        params: { facilityId, id: organization.id, tab: currentTab },
      });
      if (organization.has_children) {
        setExpandedOrganizations((prev) => new Set(prev).add(organization.id));
      }
    },
    [facilityId, currentTab, setExpandedOrganizations],
  );

  const handleToggleExpand = useCallback(
    (organizationId: string) => {
      setExpandedOrganizations((prev) => {
        const next = new Set(prev);
        if (next.has(organizationId)) {
          next.delete(organizationId);
        } else {
          next.add(organizationId);
        }
        return next;
      });
    },
    [setExpandedOrganizations],
  );

  // Auto-expand parent organizations when a child is selected
  useEffect(() => {
    if (org?.parent?.id) {
      setExpandedOrganizations((prev) => {
        const next = new Set(prev);
        let currentParent = org.parent;
        while (currentParent?.id) {
          next.add(currentParent.id);
          currentParent = currentParent.parent;
        }
        return next;
      });
    }
  }, [org?.parent, setExpandedOrganizations]);

  const navItems = [
    ...(organizationId
      ? [
          {
            title: t("users"),
            value: "users",
          },
        ]
      : []),
    {
      title: t("departments_or_teams"),
      value: "departments",
    },
    {
      title: t("service_accounts"),
      value: "service_accounts",
    },
  ];

  const handleTabChange = useCallback(
    (tab: string) => {
      if (organizationId) {
        navigate({
          to: "/facility/$facilityId/settings/departments/$id/$tab",
          params: { facilityId, id: organizationId, tab },
        });
      } else {
        navigate({
          to: "/facility/$facilityId/settings/departments",
          params: { facilityId },
        });
      }
    },
    [facilityId, organizationId],
  );

  const orgParents: FacilityOrganizationParent[] = [];
  let currentParent = org?.parent;
  while (currentParent) {
    if (currentParent.id) {
      orgParents.push(currentParent);
    }
    currentParent = currentParent.parent;
  }

  return (
    <Page
      title={org?.name ?? t("departments_or_teams")}
      hideTitleOnPage
      className="p-0"
    >
      <div className="container mx-auto space-y-4 pt-4">
        <CareUIPageTitle>{t("departments_or_teams")}</CareUIPageTitle>

        <TreeLayout
          className="overflow-clip rounded-lg border border-border bg-card shadow-xs md:h-[calc(100svh-9rem)]"
          treeHeader={
            <>
              <Building2 className="size-4" aria-hidden="true" />
              {t("departments_or_teams")}
            </>
          }
          tree={
            <FacilityOrganizationNavbar
              facilityId={facilityId}
              selectedOrganizationId={organizationId || null}
              expandedOrganizations={expandedOrganizations}
              onToggleExpand={handleToggleExpand}
              onOrganizationSelect={handleOrganizationSelect}
            />
          }
        >
          {(sidebarToggle) => (
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex h-11 min-w-0 shrink-0 items-center gap-2 border-b border-border px-4">
                {sidebarToggle}
                <Breadcrumb className="min-w-0">
                  <BreadcrumbList className="flex-nowrap">
                    <BreadcrumbItem className="shrink-0">
                      {organizationId ? (
                        <BreadcrumbLink asChild>
                          <Link
                            to="/facility/$facilityId/settings/departments"
                            params={{ facilityId }}
                          >
                            {t("departments")}
                          </Link>
                        </BreadcrumbLink>
                      ) : (
                        <BreadcrumbPage>{t("departments")}</BreadcrumbPage>
                      )}
                    </BreadcrumbItem>
                    {organizationId && (
                      <>
                        <BreadcrumbSeparator />
                        {[...orgParents].reverse().map((parent) => (
                          <React.Fragment key={parent.id}>
                            <BreadcrumbItem className="min-w-0">
                              <BreadcrumbLink asChild>
                                <Link
                                  className="max-w-40 truncate"
                                  to="/facility/$facilityId/settings/departments/$id/$tab"
                                  params={{
                                    facilityId,
                                    id: parent.id,
                                    tab: currentTab,
                                  }}
                                >
                                  {parent.name}
                                </Link>
                              </BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                          </React.Fragment>
                        ))}
                        <BreadcrumbItem className="min-w-0">
                          <BreadcrumbPage className="max-w-56 truncate font-semibold text-foreground">
                            {org?.name}
                          </BreadcrumbPage>
                        </BreadcrumbItem>
                      </>
                    )}
                  </BreadcrumbList>
                </Breadcrumb>
              </div>
              <div className="min-h-0 flex-1 p-4 md:overflow-y-auto md:p-6">
                {organizationId && org && (
                  <>
                    <div className="flex items-center">
                      <h2 className="text-xl font-semibold">{org.name}</h2>
                      {org.org_type && (
                        <Badge variant="indigo" className="ml-2 w-auto">
                          {t(`facility_organization_type__${org.org_type}`)}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2">
                      {org.description && (
                        <p className="text-sm text-gray-500 break-all whitespace-normal">
                          {org.description}
                        </p>
                      )}
                      <Tabs
                        defaultValue={currentTab}
                        className="w-full mt-2"
                        value={currentTab}
                        onValueChange={handleTabChange}
                      >
                        <div className="w-full overflow-x-auto">
                          <TabsList variant="line">
                            {navItems.map((item) => (
                              <TabsTrigger key={item.value} value={item.value}>
                                {item.title}
                              </TabsTrigger>
                            ))}
                          </TabsList>
                        </div>
                      </Tabs>
                    </div>
                  </>
                )}
                <div className={organizationId ? "mt-4" : undefined}>
                  {(currentTab === "users" ||
                    currentTab === "service_accounts") &&
                  organizationId ? (
                    <FacilityOrganizationUsers
                      id={organizationId}
                      facilityId={facilityId}
                      permissions={facility?.permissions ?? []}
                      isServiceAccount={currentTab === "service_accounts"}
                    />
                  ) : (
                    <FacilityOrganizationView
                      id={organizationId}
                      facilityId={facilityId}
                      permissions={facility?.permissions ?? []}
                    />
                  )}
                </div>
              </div>
            </div>
          )}
        </TreeLayout>
      </div>
    </Page>
  );
}
