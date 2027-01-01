import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, MapPin, Phone, Stethoscope } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { EmptyState } from "@/components/Common/EmptyState";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { Skeleton } from "@/components/ui/skeleton";

import { LoginHeader } from "@/components/Common/LoginHeader";
import { FacilityMapsLink } from "@/components/Facility/FacilityMapLink";

import useFilters from "@/hooks/useFilters";
import { facilityDetailsPageSearch } from "@/lib/router/search/facility";

import query from "@/Utils/request/query";
import { goBack } from "@/Utils/utils";
import publicFacilityApi from "@/types/facility/publicFacilityApi";

import { FeatureBadge } from "./Utils";
import { FacilityUserCard as UserCard } from "./components/UserCard";

interface Props {
  id: string;
}

function BackButton() {
  const { t } = useTranslation();
  return (
    <Button variant="ghost" size="sm" onClick={() => goBack("/facilities")}>
      <ArrowLeft />
      {t("back")}
    </Button>
  );
}

export function FacilityDetailsPage({ id }: Props) {
  const { t } = useTranslation();
  const { data: facility, isLoading } = useQuery({
    queryKey: ["facility", id],
    queryFn: query(publicFacilityApi.getAny, {
      pathParams: { id },
    }),
  });

  const { Pagination } = useFilters({
    schema: facilityDetailsPageSearch,
    limit: 18,
  });

  const {
    data: docResponse,
    error: docError,
    isLoading: isLoadingDoctors,
  } = useQuery({
    queryKey: [publicFacilityApi.listSchedulableUsers, id],
    queryFn: query(publicFacilityApi.listSchedulableUsers, {
      pathParams: { facilityId: id },
      silent: true,
    }),
  });

  useEffect(() => {
    if (docError) toast.error(t("error_fetching_users_data"));
  }, [docError, t]);

  const users = docResponse?.results ?? [];

  if (isLoading) {
    return (
      <div className="container mx-auto max-w-5xl space-y-6 px-4 py-6">
        <Skeleton className="h-8 w-20" />
        <div className="overflow-hidden rounded-2xl border bg-card">
          <Skeleton className="aspect-[16/6] w-full rounded-none" />
          <div className="space-y-3 p-6">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-5 w-80" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!facility) {
    return (
      <div className="container mx-auto max-w-5xl px-4 py-6">
        <EmptyState
          className="rounded-2xl border bg-card"
          title={t("facility_not_found")}
          action={
            <Button variant="outline" onClick={() => goBack("/facilities")}>
              <ArrowLeft />
              {t("back_to_facilities")}
            </Button>
          }
        />
      </div>
    );
  }

  const coverUrl = facility.read_cover_image_url;

  return (
    <div className="container mx-auto max-w-5xl space-y-6 px-4 py-6">
      <div className="flex items-center justify-between">
        <BackButton />
        <LoginHeader />
      </div>

      <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        {coverUrl && (
          <img
            src={coverUrl}
            alt=""
            className="aspect-[16/7] max-h-56 w-full bg-muted object-cover sm:max-h-72"
          />
        )}

        <div className="flex flex-col gap-5 p-5 sm:p-7">
          <div className="space-y-3">
            <div className="space-y-2">
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {facility.name}
              </h1>
              {facility.facility_type && (
                <span className="inline-block rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  {facility.facility_type}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-x-6 gap-y-2 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center">
              {facility.address && (
                <span className="inline-flex items-start gap-1.5">
                  <MapPin className="mt-0.5 size-4 shrink-0" />
                  <span>
                    {facility.address}
                    {facility.pincode ? ` – ${facility.pincode}` : ""}
                  </span>
                </span>
              )}
              {facility.phone_number && (
                <a
                  href={`tel:${facility.phone_number}`}
                  className="inline-flex items-center gap-1.5 hover:text-foreground"
                >
                  <Phone className="size-4 shrink-0" />
                  {facility.phone_number}
                </a>
              )}
              {facility.latitude && facility.longitude && (
                <FacilityMapsLink
                  latitude={facility.latitude}
                  longitude={facility.longitude}
                  className="text-sm"
                />
              )}
            </div>

            {!!facility.features?.length && (
              <div className="flex flex-wrap gap-1.5">
                {facility.features.map((featureId: number) => (
                  <FeatureBadge key={featureId} featureId={featureId} />
                ))}
              </div>
            )}
          </div>

          {facility.description && (
            <div className="border-t pt-5 text-sm text-muted-foreground">
              <Markdown content={facility.description} />
            </div>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          {t("doctors")}
          {!!docResponse?.count && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
              {docResponse.count}
            </span>
          )}
        </h2>
        {isLoadingDoctors ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-36 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
          </div>
        ) : users.length ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {users.map((user) => (
                <UserCard key={user.username} user={user} facilityId={id} />
              ))}
            </div>
            <Pagination totalCount={docResponse?.count ?? 0} />
          </>
        ) : (
          <EmptyState
            className="rounded-xl border border-dashed bg-card"
            icon={<Stethoscope className="size-6 text-muted-foreground" />}
            title={t("no_doctors_available")}
            description={t("no_doctors_available_description")}
          />
        )}
      </section>
    </div>
  );
}
