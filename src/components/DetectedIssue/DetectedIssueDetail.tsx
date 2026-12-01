import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Ban,
  CircleCheck,
  Ellipsis,
  LockKeyhole,
  Pencil,
  RotateCcw,
} from "lucide-react";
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
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

import { DetectedIssueFormDialog } from "@/components/DetectedIssue/DetectedIssueFormDialog";
import { DetectedIssueLinkedRecords } from "@/components/DetectedIssue/DetectedIssueLinkedRecords";
import { DetectedIssueMitigations } from "@/components/DetectedIssue/DetectedIssueMitigations";
import {
  detectedIssueKeys,
  invalidateDetectedIssues,
} from "@/components/DetectedIssue/detectedIssueQueries";
import { DetectedIssueResolveDialog } from "@/components/DetectedIssue/DetectedIssueResolveDialog";
import { DetectedIssueSeverityBadge } from "@/components/DetectedIssue/DetectedIssueSeverityBadge";
import { DetectedIssueStatusBadge } from "@/components/DetectedIssue/DetectedIssueStatusBadge";

import {
  DetectedIssueRetrieve,
  DetectedIssueStatus,
  DetectedIssueUpdate,
  isOpenDetectedIssue,
} from "@/types/emr/detectedIssue/detectedIssue";
import detectedIssueApi from "@/types/emr/detectedIssue/detectedIssueApi";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";
import { formatDateTime, formatName } from "@/Utils/utils";

type DetailDialog = "resolve" | "edit" | "entered_in_error";

const STATUS_TOASTS: Partial<Record<DetectedIssueStatus, string>> = {
  active: "detected_issue_marked_active",
  entered_in_error: "detected_issue_marked_entered_in_error",
};

interface DetectedIssueDetailProps {
  patientId: string;
  issueId: string;
  /** The encounter's facility, for the record picker. */
  facilityId: string;
  canWrite: boolean;
}

/** Everything about one issue: what it is, its records, and what was done. */
export function DetectedIssueDetail({
  patientId,
  issueId,
  facilityId,
  canWrite,
}: DetectedIssueDetailProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<DetailDialog>();
  const pathParams = { patientId, issueId };

  const {
    data: issue,
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: detectedIssueKeys.detail(patientId, issueId),
    queryFn: query(detectedIssueApi.get, { pathParams, silent: true }),
    retry: false,
  });

  const setStatus = useMutation<
    DetectedIssueRetrieve,
    Error,
    DetectedIssueUpdate
  >({
    mutationFn: mutate(detectedIssueApi.update, { pathParams }),
    onSuccess: (_data, { status }) => {
      void invalidateDetectedIssues(queryClient, patientId);
      const message = status && STATUS_TOASTS[status];
      if (message) toast.success(t(message));
      setDialog(undefined);
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4" role="status" aria-label={t("loading")}>
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (error || !issue) {
    const status = error instanceof HTTPError ? error.status : undefined;
    const denied = status === 403;
    const missing = status === 404;
    return (
      <Empty className="p-6" role="alert">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            {denied ? <LockKeyhole /> : <AlertCircle />}
          </EmptyMedia>
          <EmptyTitle>
            {t(
              denied
                ? "detected_issue_access_denied"
                : missing
                  ? "detected_issue_not_found"
                  : "detected_issue_load_failed",
            )}
          </EmptyTitle>
          <EmptyDescription>
            {t(
              denied
                ? "detected_issue_access_denied_description"
                : missing
                  ? "detected_issue_not_found_description"
                  : "detected_issue_load_failed_description",
            )}
          </EmptyDescription>
        </EmptyHeader>
        {!denied && !missing && (
          <EmptyContent>
            <Button
              variant="outline"
              size="sm"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              {t("retry")}
            </Button>
          </EmptyContent>
        )}
      </Empty>
    );
  }

  const title = t(`detected_issue_category__${issue.category}`);
  const isOpen = isOpenDetectedIssue(issue.status);
  // The server stamps both dates on creation, a few microseconds apart.
  const edited =
    !!issue.updated_by &&
    Date.parse(issue.modified_date) - Date.parse(issue.created_date) > 1000;

  return (
    <article aria-label={title} className="min-w-0 space-y-4">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <DetectedIssueSeverityBadge severity={issue.severity} size="md" />
          <DetectedIssueStatusBadge status={issue.status} size="md" />
        </div>
        <div>
          <h2 className="text-lg font-semibold break-words text-foreground">
            {title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {issue.created_by
              ? t("detected_issue_raised_by", {
                  name: formatName(issue.created_by),
                })
              : t("detected_issue_raised")}
            {" · "}
            <time dateTime={issue.created_date}>
              {formatDateTime(issue.created_date)}
            </time>
          </p>
          {edited && (
            <p className="text-sm text-muted-foreground">
              {t("detected_issue_updated_by", {
                name: formatName(issue.updated_by),
              })}
              {" · "}
              <time dateTime={issue.modified_date}>
                {formatDateTime(issue.modified_date)}
              </time>
            </p>
          )}
        </div>
        {canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            {issue.status === "draft" && (
              <Button
                size="sm"
                disabled={setStatus.isPending}
                onClick={() => setStatus.mutate({ status: "active" })}
              >
                <CircleCheck aria-hidden="true" />
                {t("detected_issue_confirm")}
              </Button>
            )}
            {isOpen ? (
              <Button
                size="sm"
                variant={issue.status === "draft" ? "outline" : "default"}
                disabled={setStatus.isPending}
                onClick={() => setDialog("resolve")}
              >
                <CircleCheck aria-hidden="true" />
                {t("detected_issue_resolve")}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={setStatus.isPending}
                onClick={() => setStatus.mutate({ status: "active" })}
              >
                <RotateCcw aria-hidden="true" />
                {t("detected_issue_reopen")}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label={t("more_actions")}
                >
                  <Ellipsis aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => setDialog("edit")}>
                  <Pencil aria-hidden="true" className="size-4" />
                  {t("detected_issue_edit")}
                </DropdownMenuItem>
                {issue.status !== "entered_in_error" && (
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => setDialog("entered_in_error")}
                  >
                    <Ban aria-hidden="true" className="size-4" />
                    {t("detected_issue_mark_entered_in_error")}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </header>
      <Separator />
      <DetectedIssueLinkedRecords
        issue={issue}
        facilityId={facilityId}
        canWrite={canWrite}
      />
      <Separator />
      <DetectedIssueMitigations issue={issue} canWrite={canWrite} />

      {dialog === "resolve" && (
        <DetectedIssueResolveDialog
          issue={issue}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog === "edit" && (
        <DetectedIssueFormDialog
          patientId={patientId}
          encounterId={issue.encounter}
          facilityId={facilityId}
          issue={issue}
          onClose={() => setDialog(undefined)}
        />
      )}
      <AlertDialog
        open={dialog === "entered_in_error"}
        onOpenChange={(open) => {
          if (!open && !setStatus.isPending) setDialog(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("detected_issue_mark_entered_in_error")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("detected_issue_mark_entered_in_error_description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={setStatus.isPending}>
              {t("cancel")}
            </AlertDialogCancel>
            {/* A plain button: the dialog stays open until the server confirms. */}
            <Button
              variant="destructive"
              disabled={setStatus.isPending}
              onClick={() => setStatus.mutate({ status: "entered_in_error" })}
            >
              {t("detected_issue_mark_entered_in_error")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
