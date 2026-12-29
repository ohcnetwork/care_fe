import { ChevronRight, MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { TooltipComponent } from "@/components/ui/tooltip";

import { Avatar } from "@/components/Common/Avatar";
import { ButtonLink } from "@/components/Common/ButtonLink";
import { FacilityMapsLink } from "@/components/Facility/FacilityMapLink";

import { FeatureBadge } from "@/pages/Facility/Utils";
import {
  FACILITY_FEATURE_TYPES,
  FacilityPublicRead,
  FacilityRead,
} from "@/types/facility/facility";

const MAX_FEATURES = 3;

interface Props {
  facility: FacilityRead | FacilityPublicRead;
  className?: string;
}

export function FacilityCard({ facility, className }: Props) {
  const { t } = useTranslation();
  const features = (facility.features ?? []) as number[];
  const hiddenFeatures = features.slice(MAX_FEATURES);

  return (
    <article
      className={cn(
        "flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-xs transition-[box-shadow,border-color] hover:border-gray-300 hover:shadow-md",
        className,
      )}
    >
      <div className="flex min-w-0 gap-4">
        <div className="size-16 shrink-0">
          <Avatar
            imageUrl={facility.read_cover_image_url}
            name={facility.name || ""}
            className="rounded-lg after:rounded-lg"
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h3 className="truncate text-base font-semibold leading-tight">
            {facility.name}
          </h3>
          {facility.facility_type && (
            <span className="w-fit rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {facility.facility_type}
            </span>
          )}
          {facility.address && (
            <p className="flex min-w-0 items-start gap-1.5 text-sm text-muted-foreground">
              <MapPin className="mt-0.5 size-3.5 shrink-0" />
              <span className="line-clamp-2">{facility.address}</span>
            </p>
          )}
          {!!features.length && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {features.slice(0, MAX_FEATURES).map((featureId) => (
                <FeatureBadge key={featureId} featureId={featureId} />
              ))}
              {hiddenFeatures.length > 0 && (
                <TooltipComponent
                  content={hiddenFeatures
                    .map(
                      (id) =>
                        FACILITY_FEATURE_TYPES.find((f) => f.id === id)?.name,
                    )
                    .filter(Boolean)
                    .join("\n")}
                >
                  <button
                    type="button"
                    className="rounded-sm border bg-card px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {t("plus_more_count", { count: hiddenFeatures.length })}
                  </button>
                </TooltipComponent>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 border-t pt-3">
        {facility.latitude && facility.longitude ? (
          <FacilityMapsLink
            latitude={facility.latitude}
            longitude={facility.longitude}
            className="text-sm"
          />
        ) : (
          <span />
        )}
        <ButtonLink
          variant="outline"
          size="sm"
          to="/facility/$id"
          params={{ id: facility.id }}
        >
          {t("view_facility")}
          <ChevronRight />
        </ButtonLink>
      </div>
    </article>
  );
}
