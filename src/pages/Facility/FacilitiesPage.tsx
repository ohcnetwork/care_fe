import careConfig from "@careConfig";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Hospital, ListFilter, MapPin } from "lucide-react";
import { useContext, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { EmptyState } from "@/components/Common/EmptyState";
import Autocomplete from "@/components/ui/autocomplete";
import { TooltipComponent } from "@/components/ui/tooltip";

import { LoginHeader } from "@/components/Common/LoginHeader";
import SearchInput from "@/components/Common/SearchInput";
import { CardGridSkeleton } from "@/components/Common/SkeletonLoading";

import useFilters from "@/hooks/useFilters";
import { facilitiesPageSearch } from "@/lib/router/search/facility";
import { PatientUserContext } from "@/Providers/PatientUserProvider";
import { useArea } from "@/Routers/AreaChrome";

import { RESULTS_PER_PAGE_LIMIT } from "@/common/constants";

import OrganizationFilter from "@/pages/Organization/components/OrganizationFilter";
import { FACILITY_TYPES } from "@/types/facility/facility";
import publicFacilityApi from "@/types/facility/publicFacilityApi";
import FiltersCache from "@/Utils/FiltersCache";
import { defaultPatientLocation } from "@/Utils/patientLocation";
import query from "@/Utils/request/query";

import { FacilityCard } from "./components/FacilityCard";

export function FacilitiesPage() {
  const { mainLogo } = careConfig;
  const inPatientPortal = useArea() === "patient";
  const { qParams, updateQuery, advancedFilter, Pagination } = useFilters({
    schema: facilitiesPageSearch,
    limit: RESULTS_PER_PAGE_LIMIT,
    cache: true,
  });

  const { t } = useTranslation();

  // Once only: clearing the location afterwards stays cleared.
  const patientContext = useContext(PatientUserContext);
  const patientLocation = defaultPatientLocation(
    patientContext?.selectedPatient?.geo_organization,
  );
  const autoSelected = useRef(false);
  useEffect(() => {
    if (autoSelected.current || !patientLocation) return;
    autoSelected.current = true;
    const current = Object.keys(qParams).length
      ? qParams
      : (FiltersCache.get() ?? {});
    if (!current.organization) {
      updateQuery({ ...current, organization: patientLocation });
    }
  }, [patientLocation, qParams, updateQuery]);

  const facilityTypeOptions = FACILITY_TYPES.map((type) => ({
    label: type.text,
    value: String(type.id),
  }));

  const { data: facilitiesResponse, isLoading } = useQuery({
    queryKey: ["facilities", qParams],
    queryFn: query.debounced(publicFacilityApi.getAll, {
      queryParams: {
        name: qParams.name,
        ...(qParams.facility_type && { facility_type: qParams.facility_type }),
        ...(qParams.organization && {
          organization: qParams.organization,
        }),
        page: qParams.page || 1,
        limit: RESULTS_PER_PAGE_LIMIT,
        offset: ((qParams.page || 1) - 1) * RESULTS_PER_PAGE_LIMIT,
        ...advancedFilter.filter,
      },
    }),
    enabled: !!qParams.organization,
  });

  return (
    <div
      className={cn(
        "container mx-auto py-6 md:py-8",
        !inPatientPortal && "px-4",
      )}
    >
      <div className="mx-auto max-w-5xl space-y-6">
        {inPatientPortal ? (
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
              {t("find_a_facility")}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t("find_a_facility_description")}
            </p>
          </div>
        ) : (
          <div className="flex items-start justify-between">
            <Link to="/">
              <img
                src={mainLogo?.dark}
                alt="Care Logo"
                className="w-auto h-12"
              />
            </Link>
            <LoginHeader />
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 shadow-xs">
          <SearchInput
            id="facility-search"
            options={[
              {
                key: "name",
                type: "text",
                placeholder: t("search_by_facility_name"),
                value: qParams.name || "",
                display: t("name"),
              },
            ]}
            className="w-full"
            showSearchIcon
            onSearch={(key, value) => updateQuery({ name: value })}
          />
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <OrganizationFilter
              skipLevels={[]}
              selected={qParams.organization}
              onChange={(filter) => updateQuery(filter)}
              className="w-auto"
            />
            <TooltipComponent
              content={t("choose_location_to_filter")}
              hidden={!!qParams.organization}
            >
              <span className="relative w-full sm:ml-auto sm:w-56">
                <ListFilter
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 z-10 md:left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Autocomplete
                  value={
                    qParams.facility_type ? String(qParams.facility_type) : ""
                  }
                  options={facilityTypeOptions}
                  onChange={(value) =>
                    updateQuery({
                      facility_type: value ? Number(value) : undefined,
                    })
                  }
                  placeholder={t("facility_type")}
                  inputPlaceholder={t("search_facility_type")}
                  disabled={!qParams.organization}
                  popoverClassName="bg-card pl-9 md:pl-9"
                  align="end"
                />
              </span>
            </TooltipComponent>
          </div>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <CardGridSkeleton count={6} />
          </div>
        ) : !qParams.organization ? (
          <EmptyState
            className="rounded-xl border border-dashed bg-card"
            icon={<MapPin className="size-6 text-muted-foreground" />}
            title={t("choose_a_location")}
            description={t("choose_a_location_description")}
          />
        ) : !facilitiesResponse?.results.length ? (
          <EmptyState
            className="rounded-xl border border-dashed bg-card"
            icon={<Hospital className="size-6 text-muted-foreground" />}
            title={t("no_facilities_found")}
            description={t("no_facilities_found_description")}
          />
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t("facilities_count", { count: facilitiesResponse.count })}
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 3xl:grid-cols-3">
              {facilitiesResponse.results.map((facility) => (
                <FacilityCard key={facility.id} facility={facility} />
              ))}
            </div>
            <div className="flex w-full items-center justify-center">
              <Pagination totalCount={facilitiesResponse.count} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
