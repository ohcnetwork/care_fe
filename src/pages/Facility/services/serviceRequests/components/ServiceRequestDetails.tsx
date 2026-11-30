import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Copy, Info, MapPin, Plus, Tag } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import TagAssignmentSheet from "@/components/Tags/TagAssignmentSheet";
import { TagBadges } from "@/components/Tags/TagBadges";

import { ServiceRequestReadSpec } from "@/types/emr/serviceRequest/serviceRequest";
import { LocationRead, LocationTypeIcons } from "@/types/location/location";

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
    <ol
      aria-label={t("patient_location")}
      title={t("patient_location")}
      className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1"
    >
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

export function RequestIdInfo({ requestId }: { requestId: string }) {
  const { t } = useTranslation();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(requestId);
      toast.success(t("copied_to_clipboard"));
    } catch {
      toast.error(t("something_went_wrong"));
    }
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="size-5 text-soft-foreground hover:text-foreground"
          aria-label={t("request_id")}
        >
          <Info className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto max-w-80 space-y-1 p-3">
        <p className="text-sm text-soft-foreground">{t("request_id")}</p>
        <div className="flex items-center gap-1">
          <span className="font-mono text-sm break-all text-foreground">
            {requestId}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="shrink-0 text-soft-foreground"
            aria-label={t("copy")}
            onClick={copy}
          >
            <Copy />
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface ServiceRequestDetailsProps {
  request: ServiceRequestReadSpec;
  facilityId: string;
}

export function ServiceRequestDetails({
  request,
  facilityId,
}: ServiceRequestDetailsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const location = request.encounter.current_location;
  const hasTags = request.tags.length > 0;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-sm">
      {location && <LocationPath location={location} />}
      <div
        className="flex min-w-0 flex-wrap items-center gap-1.5"
        aria-label={t("tags")}
        role="group"
      >
        <Tag
          aria-hidden="true"
          className="size-4 shrink-0 text-soft-foreground"
        />
        {hasTags && <TagBadges tags={request.tags} />}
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
            hasTags ? (
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-soft-foreground"
                aria-label={t("add_tags")}
              >
                <Plus />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="xs"
                className="-ml-1 text-soft-foreground"
              >
                {t("add_tags")}
              </Button>
            )
          }
        />
      </div>
    </div>
  );
}
