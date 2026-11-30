import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Copy, MapPin, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

import TagAssignmentSheet from "@/components/Tags/TagAssignmentSheet";
import { TagBadges } from "@/components/Tags/TagBadges";

import { cn } from "@/lib/utils";
import { ServiceRequestReadSpec } from "@/types/emr/serviceRequest/serviceRequest";
import { LocationRead, LocationTypeIcons } from "@/types/location/location";
import { formatName } from "@/Utils/utils";

interface ServiceRequestDetailsProps {
  request: ServiceRequestReadSpec;
  facilityId: string;
}

const ROW = "grid gap-1 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-3";

// Outermost level first, so the ward, floor and bed read in order.
function LocationPath({ location }: { location: LocationRead }) {
  const { t } = useTranslation();
  const levels: LocationRead[] = [];
  for (
    let level: LocationRead | undefined = location;
    level?.id;
    level = level.parent
  ) {
    levels.unshift(level);
  }
  return (
    <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      {levels.map((level, index) => {
        const Icon = LocationTypeIcons[level.form] ?? MapPin;
        const type = level.form ? t(`location_form__${level.form}`) : undefined;
        const isPatientSpot = index === levels.length - 1;
        return (
          <li key={level.id} className="flex min-w-0 items-center gap-1.5">
            {index > 0 && (
              <ChevronRight
                aria-hidden="true"
                className="size-3.5 shrink-0 text-soft-foreground"
              />
            )}
            {isPatientSpot ? (
              <Badge variant="sky" title={type}>
                <Icon aria-hidden="true" />
                {level.name}
              </Badge>
            ) : (
              <span
                className="flex min-w-0 items-center gap-1 text-foreground"
                title={type}
              >
                <Icon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-soft-foreground"
                />
                <span className="wrap-break-word">{level.name}</span>
              </span>
            )}
            {type && <span className="sr-only">({type})</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function ServiceRequestDetails({
  request,
  facilityId,
}: ServiceRequestDetailsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [showMore, setShowMore] = useState(false);
  const location = request.encounter.current_location;

  const copyRequestId = async () => {
    try {
      await navigator.clipboard.writeText(request.id);
      toast.success(t("copied_to_clipboard"));
    } catch {
      toast.error(t("something_went_wrong"));
    }
  };

  return (
    <div className="space-y-3 border-t border-border pt-4 text-sm">
      <dl className="space-y-3">
        {location && (
          <div className={ROW}>
            <dt className="text-soft-foreground">{t("patient_location")}</dt>
            <dd className="min-w-0">
              <LocationPath location={location} />
            </dd>
          </div>
        )}
        <div className={cn(ROW, "sm:items-center")}>
          <dt className="text-soft-foreground">{t("tags")}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2">
            <TagBadges tags={request.tags} />
            <TagAssignmentSheet
              entityType="service_request"
              entityId={request.id}
              facilityId={facilityId}
              currentTags={request.tags}
              onUpdate={() => {
                queryClient.invalidateQueries({
                  queryKey: ["serviceRequest", facilityId, request.id],
                });
              }}
              patientId={request.encounter.patient.id}
              trigger={
                <Button variant="outline" size="sm">
                  <Plus />
                  {t("add_tags")}
                </Button>
              }
            />
          </dd>
        </div>
        {request.note && (
          <div className={ROW}>
            <dt className="text-soft-foreground">{t("note")}</dt>
            <dd className="whitespace-pre-wrap text-foreground wrap-break-word">
              {request.note}
            </dd>
          </div>
        )}
      </dl>
      <Collapsible open={showMore} onOpenChange={setShowMore}>
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2.5 text-soft-foreground"
          >
            <ChevronDown
              className={cn("transition-transform", showMore && "rotate-180")}
            />
            {t("more_details")}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <dl className="space-y-3 pt-2">
            {request.created_by && (
              <div className={ROW}>
                <dt className="text-soft-foreground">{t("created_by")}</dt>
                <dd className="text-foreground wrap-break-word">
                  {formatName(request.created_by)}
                </dd>
              </div>
            )}
            <div className={cn(ROW, "sm:items-center")}>
              <dt className="text-soft-foreground">{t("request_id")}</dt>
              <dd className="flex min-w-0 items-center gap-1">
                <span
                  className="truncate font-mono text-foreground"
                  title={request.id}
                >
                  {request.id}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="shrink-0 text-soft-foreground"
                  aria-label={t("copy")}
                  onClick={copyRequestId}
                >
                  <Copy />
                </Button>
              </dd>
            </div>
          </dl>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
