import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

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
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { Avatar } from "@/components/Common/Avatar";
import { invalidateDetectedIssues } from "@/components/DetectedIssue/detectedIssueQueries";

import {
  DetectedIssueMitigation,
  DetectedIssueRetrieve,
} from "@/types/emr/detectedIssue/detectedIssue";
import { detectedIssueMitigationApi } from "@/types/emr/detectedIssue/detectedIssueApi";
import mutate from "@/Utils/request/mutate";
import { formatDateTime, formatName } from "@/Utils/utils";

interface DetectedIssueMitigationsProps {
  issue: DetectedIssueRetrieve;
  canWrite: boolean;
}

/** What was done about an issue, oldest first, and a box to record more. */
export function DetectedIssueMitigations({
  issue,
  canWrite,
}: DetectedIssueMitigationsProps) {
  const { t } = useTranslation();
  const noteId = useId();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [withdrawing, setWithdrawing] = useState<DetectedIssueMitigation>();
  const pathParams = { patientId: issue.patient, issueId: issue.id };
  const mitigations = [...issue.mitigation].sort((a, b) =>
    a.created_date.localeCompare(b.created_date),
  );
  const recorded = mitigations.filter(
    (mitigation) => mitigation.status === "active",
  ).length;

  const add = useMutation({
    mutationFn: mutate(detectedIssueMitigationApi.create, { pathParams }),
    onSuccess: () => {
      void invalidateDetectedIssues(queryClient, issue.patient);
      toast.success(t("detected_issue_mitigation_added"));
      setNote("");
    },
  });
  const withdraw = useMutation({
    mutationFn: (mitigationId: string) =>
      mutate(detectedIssueMitigationApi.update, {
        pathParams: { ...pathParams, mitigationId },
      })({ status: "entered_in_error" }),
    onSuccess: () => {
      void invalidateDetectedIssues(queryClient, issue.patient);
      toast.success(t("detected_issue_mitigation_withdrawn"));
      setWithdrawing(undefined);
    },
  });

  return (
    <section aria-label={t("detected_issue_mitigations")} className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        {t("detected_issue_mitigations")}
        <Badge variant="neutral" size="xs" counter>
          {recorded}
        </Badge>
      </h3>
      {mitigations.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("detected_issue_no_mitigations")}
        </p>
      ) : (
        <ol className="space-y-3">
          {mitigations.map((mitigation) => {
            const withdrawn = mitigation.status === "entered_in_error";
            const author = formatName(mitigation.created_by);
            return (
              <li key={mitigation.id} className="flex min-w-0 gap-3">
                <Avatar
                  name={author}
                  imageUrl={
                    mitigation.created_by?.profile_picture_url || undefined
                  }
                  className="mt-0.5 size-8 shrink-0"
                />
                <div className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-medium text-foreground">
                      {author}
                    </span>
                    <time
                      dateTime={mitigation.created_date}
                      className="text-xs text-muted-foreground"
                    >
                      {formatDateTime(mitigation.created_date)}
                    </time>
                    {withdrawn && (
                      <Badge variant="neutral" size="xs">
                        {t("detected_issue_status__entered_in_error")}
                      </Badge>
                    )}
                    {canWrite && !withdrawn && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="-my-1 ml-auto text-muted-foreground"
                        aria-label={t("detected_issue_withdraw_mitigation")}
                        title={t("detected_issue_withdraw_mitigation")}
                        onClick={() => setWithdrawing(mitigation)}
                      >
                        <Ban aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  <p
                    className={cn(
                      "mt-1 text-sm break-words whitespace-pre-wrap text-foreground",
                      withdrawn && "text-muted-foreground line-through",
                    )}
                  >
                    {mitigation.note}
                  </p>
                  {withdrawn && mitigation.entered_in_error_at && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("detected_issue_mitigation_withdrawn_by", {
                        name: formatName(mitigation.entered_in_error_by),
                        date: formatDateTime(mitigation.entered_in_error_at),
                      })}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {canWrite && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (note.trim() && !add.isPending)
              add.mutate({ note: note.trim() });
          }}
        >
          <Label htmlFor={noteId}>{t("detected_issue_add_mitigation")}</Label>
          <Textarea
            id={noteId}
            value={note}
            rows={3}
            disabled={add.isPending}
            placeholder={t("detected_issue_mitigation_placeholder")}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              disabled={!note.trim() || add.isPending}
            >
              {add.isPending && <Spinner className="size-4 animate-spin" />}
              {t("detected_issue_add_mitigation")}
            </Button>
          </div>
        </form>
      )}
      <AlertDialog
        open={!!withdrawing}
        onOpenChange={(open) => {
          if (!open && !withdraw.isPending) setWithdrawing(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("detected_issue_withdraw_mitigation")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("detected_issue_withdraw_mitigation_description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={withdraw.isPending}>
              {t("cancel")}
            </AlertDialogCancel>
            {/* A plain button: the dialog stays open until the server confirms. */}
            <Button
              variant="destructive"
              disabled={withdraw.isPending}
              onClick={() => {
                if (withdrawing) withdraw.mutate(withdrawing.id);
              }}
            >
              {t("detected_issue_mark_entered_in_error")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
