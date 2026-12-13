import { getServiceRequestPatient } from "@/types/emr/serviceRequest/context";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Hash, Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import { LocationNode } from "@/components/Location/LocationTree";
import TagAssignmentSheet from "@/components/Tags/TagAssignmentSheet";
import TagBadge from "@/components/Tags/TagBadge";

import { ServiceRequestReadSpec } from "@/types/emr/serviceRequest/serviceRequest";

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
  const location = request.encounter?.current_location;

  return (
    <div className="grid gap-x-6 gap-y-4 border-t border-border pt-4 text-sm sm:grid-cols-2">
      {location && (
        <div className="min-w-0 space-y-2">
          <h3 className="text-sm font-normal text-soft-foreground">
            {t("patient_location")}
          </h3>
          <LocationNode location={location} isLast />
        </div>
      )}
      <div className="min-w-0 space-y-2">
        <h3 className="text-sm font-normal text-soft-foreground">
          {t("tags")}
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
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
            patientId={getServiceRequestPatient(request)?.id}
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
    </div>
  );
}
