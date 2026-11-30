import { useQueryClient } from "@tanstack/react-query";
import { Copy, Hash, Info, MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import { LocationPathBreadcrumb } from "@/components/Location/LocationPathBreadcrumb";
import TagAssignmentSheet from "@/components/Tags/TagAssignmentSheet";
import TagBadge from "@/components/Tags/TagBadge";

import { ServiceRequestReadSpec } from "@/types/emr/serviceRequest/serviceRequest";
import { buildLocationPath } from "@/types/location/utils";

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
  const locationIcon = (
    <span className="flex shrink-0 items-center">
      <MapPin aria-hidden="true" className="size-4 text-soft-foreground" />
      <span className="sr-only">{t("patient_location")}</span>
    </span>
  );

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-sm">
      {location && (
        <div className="min-w-0" title={t("patient_location")}>
          {/* Parents fold into the "…" menu, which still lists them; nothing here navigates.
              Phones fold the top level too, so the bed keeps its room. */}
          <div className="sm:hidden">
            <LocationPathBreadcrumb
              ancestors={buildLocationPath(location).slice(0, -1)}
              current={location}
              root={locationIcon}
              onOpen={() => {}}
              canOpen={() => false}
            />
          </div>
          <div className="hidden min-w-0 items-center gap-1.5 sm:flex">
            {locationIcon}
            <LocationPathBreadcrumb
              ancestors={buildLocationPath(location).slice(0, -1)}
              current={location}
              onOpen={() => {}}
              canOpen={() => false}
            />
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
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
            <Button variant="outline" size="xs">
              <Hash />
              {request.tags.length ? t("manage_tags") : t("add_tags")}
            </Button>
          }
        />
        {request.tags.map((tag) => (
          <TagBadge key={tag.id} tag={tag} />
        ))}
      </div>
    </div>
  );
}
