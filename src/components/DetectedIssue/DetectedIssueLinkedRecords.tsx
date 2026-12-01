import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Link2, Unlink } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";

import {
  detectedIssueKeys,
  invalidateDetectedIssues,
} from "@/components/DetectedIssue/detectedIssueQueries";
import { DetectedIssueRecordPicker } from "@/components/DetectedIssue/DetectedIssueRecordPicker";
import {
  ReferralResourceContent,
  referralResourceTitle,
} from "@/components/Referral/ReferralResourceContent";

import {
  DetectedIssueResource,
  DetectedIssueRetrieve,
  ResolvedDetectedIssueResource,
} from "@/types/emr/detectedIssue/detectedIssue";
import { detectedIssueResourceApi } from "@/types/emr/detectedIssue/detectedIssueApi";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";

interface LinkedRecordProps {
  resource: DetectedIssueResource;
  resolved?: ResolvedDetectedIssueResource;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onUnlink?: () => void;
}

function LinkedRecord({
  resource,
  resolved,
  isLoading,
  isError,
  onRetry,
  onUnlink,
}: LinkedRecordProps) {
  const { t } = useTranslation();
  const typeLabel = t(`referral_resource_${resource.resource_type}`);
  const title = (resolved && referralResourceTitle(resolved)) || typeLabel;
  const file =
    resolved?.resource_type === "file_upload" ? resolved.resource : undefined;
  const fileUrl = file?.read_signed_url || file?.signed_url;
  // Files have no inline summary; they open in a new tab instead.
  const expandable = !!resolved && !file;

  return (
    <Collapsible className="min-w-0">
      <div className="flex min-h-12 items-center gap-2 px-3 py-2">
        <div className="min-w-0 flex-1">
          {isLoading ? (
            <Skeleton className="h-4 w-40" />
          ) : (
            <p className="text-sm font-medium break-words text-foreground">
              {title}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{typeLabel}</p>
        </div>
        {isError && (
          <Button variant="outline" size="xs" onClick={onRetry}>
            {t("retry")}
          </Button>
        )}
        {fileUrl && (
          <Button asChild variant="ghost" size="xs">
            <a href={fileUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" />
              {t("open")}
            </a>
          </Button>
        )}
        {expandable && (
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              size="xs"
              className="group/details"
              aria-label={t("detected_issue_record_details", { name: title })}
            >
              {t("details")}
              <ChevronDown
                aria-hidden="true"
                className="transition-transform group-aria-expanded/details:rotate-180"
              />
            </Button>
          </CollapsibleTrigger>
        )}
        {onUnlink && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={t("detected_issue_unlink_named_record", {
              name: title,
            })}
            onClick={onUnlink}
          >
            <Unlink aria-hidden="true" />
          </Button>
        )}
      </div>
      {isError && (
        <p role="alert" className="px-3 pb-2 text-sm text-muted-foreground">
          {t("referral_record_unavailable")}
        </p>
      )}
      {expandable && (
        <CollapsibleContent>
          <div className="min-w-0 border-t border-border bg-muted/30 p-3">
            <ReferralResourceContent data={resolved} />
          </div>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}

interface DetectedIssueLinkedRecordsProps {
  issue: DetectedIssueRetrieve;
  /** The encounter's facility, for the record picker. */
  facilityId: string;
  canWrite: boolean;
}

/** The clinical records an issue is about: allergies, diagnoses, orders… */
export function DetectedIssueLinkedRecords({
  issue,
  facilityId,
  canWrite,
}: DetectedIssueLinkedRecordsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [picking, setPicking] = useState(false);
  const [unlinking, setUnlinking] = useState<DetectedIssueResource>();
  const pathParams = { patientId: issue.patient, issueId: issue.id };

  const resolved = useQueries({
    queries: issue.resources.map((resource) => ({
      queryKey: detectedIssueKeys.resource(
        issue.patient,
        issue.id,
        resource.id,
      ),
      queryFn: query(detectedIssueResourceApi.resolve, {
        pathParams: { ...pathParams, resourceId: resource.id },
        silent: true,
      }),
      retry: false,
    })),
  });

  const link = useMutation({
    mutationFn: mutate(detectedIssueResourceApi.create, { pathParams }),
    onSuccess: () => {
      void invalidateDetectedIssues(queryClient, issue.patient);
      toast.success(t("detected_issue_record_link_added"));
    },
  });
  const unlink = useMutation({
    mutationFn: (resourceId: string) =>
      mutate(detectedIssueResourceApi.delete, {
        pathParams: { ...pathParams, resourceId },
      })(undefined),
    onSuccess: () => {
      void invalidateDetectedIssues(queryClient, issue.patient);
      toast.success(t("detected_issue_record_link_removed"));
      setUnlinking(undefined);
    },
  });

  return (
    <section
      aria-label={t("detected_issue_linked_records")}
      className="space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {t("detected_issue_linked_records")}
          <Badge variant="neutral" size="xs" counter>
            {issue.resources.length}
          </Badge>
        </h3>
        {canWrite && (
          <Button
            variant="outline"
            size="xs"
            disabled={link.isPending}
            onClick={() => setPicking(true)}
          >
            <Link2 aria-hidden="true" />
            {t("detected_issue_link_record")}
          </Button>
        )}
      </div>
      {issue.resources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("detected_issue_no_linked_records")}
        </p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-md border border-border bg-background">
          {issue.resources.map((resource, index) => (
            <li key={resource.id}>
              <LinkedRecord
                resource={resource}
                resolved={
                  resolved[index].isError ? undefined : resolved[index].data
                }
                isLoading={resolved[index].isLoading}
                isError={resolved[index].isError}
                onRetry={() => void resolved[index].refetch()}
                onUnlink={canWrite ? () => setUnlinking(resource) : undefined}
              />
            </li>
          ))}
        </ul>
      )}
      {picking && (
        <DetectedIssueRecordPicker
          patientId={issue.patient}
          encounterId={issue.encounter}
          facilityId={facilityId}
          linked={issue.resources}
          onClose={() => setPicking(false)}
          onPick={({ resource_type, resource_id }) => {
            link.mutate({ resource_type, resource_id });
            setPicking(false);
          }}
        />
      )}
      <AlertDialog
        open={!!unlinking}
        onOpenChange={(open) => {
          if (!open && !unlink.isPending) setUnlinking(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("detected_issue_unlink_record")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("detected_issue_unlink_record_description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={unlink.isPending}>
              {t("cancel")}
            </AlertDialogCancel>
            {/* A plain button: the dialog stays open until the server confirms. */}
            <Button
              variant="destructive"
              disabled={unlink.isPending}
              onClick={() => {
                if (unlinking) unlink.mutate(unlinking.id);
              }}
            >
              {t("detected_issue_unlink")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
