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
import { useEffect, useEffectEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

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
import { Markdown } from "@/components/ui/markdown";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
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
import { useWriteState } from "@/components/DetectedIssue/useWriteState";

import {
  DetectedIssueRetrieve,
  DetectedIssueStatus,
  DetectedIssueUpdate,
  isOpenDetectedIssue,
} from "@/types/emr/detectedIssue/detectedIssue";
import detectedIssueApi from "@/types/emr/detectedIssue/detectedIssueApi";
import { hasMarkdownContent } from "@/Utils/markdown";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";
import { formatDateTime, formatName } from "@/Utils/utils";

type DetailDialog = "resolve" | "edit" | "entered_in_error";

const STATUS_TOASTS: Partial<Record<DetectedIssueStatus, string>> = {
  active: "detected_issue_marked_active",
  entered_in_error: "detected_issue_marked_entered_in_error",
};

/** Why an issue cannot be shown; each has a title and a description. */
type DetailProblem =
  "access_denied" | "not_found" | "other_encounter" | "load_failed";

interface DetectedIssueDetailProps {
  patientId: string;
  /** The encounter on screen. An issue of another encounter is not shown. */
  encounterId: string;
  issueId: string;
  /** The encounter's facility, for the record picker. */
  facilityId: string;
  /** Whether the user may change the issues of the encounter on screen. */
  canWrite: boolean;
  /** The issue belongs to another encounter: drop it from the selection. */
  onOtherEncounter?: () => void;
}

/** Everything about one issue: what it is, its records, and what was done. */
export function DetectedIssueDetail({
  patientId,
  encounterId,
  issueId,
  facilityId,
  canWrite,
  onOtherEncounter,
}: DetectedIssueDetailProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useWriteState<DetailDialog | undefined>(
    canWrite,
    undefined,
  );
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

  // The URL can carry an issue of another encounter of the patient: the
  // encounter history selector keeps the query string. Such an issue never
  // shows here, where the actions follow the encounter on screen.
  const otherEncounter = !!issue && issue.encounter !== encounterId;
  const reportOtherEncounter = useEffectEvent(() => onOtherEncounter?.());
  useEffect(() => {
    if (otherEncounter) reportOtherEncounter();
  }, [otherEncounter]);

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

  if (error || !issue || otherEncounter) {
    const status = error instanceof HTTPError ? error.status : undefined;
    const problem: DetailProblem = otherEncounter
      ? "other_encounter"
      : status === 403
        ? "access_denied"
        : status === 404
          ? "not_found"
          : "load_failed";
    return (
      <Empty className="p-6" role="alert">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            {problem === "access_denied" ? <LockKeyhole /> : <AlertCircle />}
          </EmptyMedia>
          <EmptyTitle>{t(`detected_issue_${problem}`)}</EmptyTitle>
          <EmptyDescription>
            {t(`detected_issue_${problem}_description`)}
          </EmptyDescription>
        </EmptyHeader>
        {problem === "load_failed" && (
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
  const note = issue.note && hasMarkdownContent(issue.note) ? issue.note : "";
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
        {note && (
          <section
            aria-label={t("note")}
            className="rounded-md border border-border bg-muted/40 px-3 py-2"
          >
            <Markdown
              richText
              content={note}
              className="prose-sm wrap-anywhere [&>:first-child]:mt-0 [&>:last-child]:mb-0"
            />
          </section>
        )}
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

      {/* A dialog left open closes once write access is gone. */}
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
      <ConfirmActionDialog
        open={dialog === "entered_in_error"}
        onOpenChange={(open) => {
          if (!open) setDialog(undefined);
        }}
        title={t("detected_issue_mark_entered_in_error")}
        description={t("detected_issue_mark_entered_in_error_description")}
        confirmText={t("detected_issue_mark_entered_in_error")}
        variant="destructive"
        disabled={setStatus.isPending}
        onConfirm={() => setStatus.mutate({ status: "entered_in_error" })}
      />
    </article>
  );
}
