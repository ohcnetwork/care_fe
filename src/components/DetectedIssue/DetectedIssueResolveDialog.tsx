import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { invalidateDetectedIssues } from "@/components/DetectedIssue/detectedIssueQueries";

import { DetectedIssueRetrieve } from "@/types/emr/detectedIssue/detectedIssue";
import detectedIssueApi, {
  detectedIssueMitigationApi,
} from "@/types/emr/detectedIssue/detectedIssueApi";
import mutate from "@/Utils/request/mutate";

interface DetectedIssueResolveDialogProps {
  issue: DetectedIssueRetrieve;
  onClose: () => void;
}

/** Close an open issue, optionally recording what resolved it. */
export function DetectedIssueResolveDialog({
  issue,
  onClose,
}: DetectedIssueResolveDialogProps) {
  const { t } = useTranslation();
  const noteId = useId();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  // The note and the status are separate writes. If the status write fails,
  // a retry must not record the note a second time.
  const [noteSaved, setNoteSaved] = useState(false);
  const pathParams = { patientId: issue.patient, issueId: issue.id };

  const resolve = useMutation({
    mutationFn: async () => {
      const trimmed = note.trim();
      if (trimmed && !noteSaved) {
        await mutate(detectedIssueMitigationApi.create, { pathParams })({
          note: trimmed,
        });
        setNoteSaved(true);
      }
      return mutate(detectedIssueApi.update, { pathParams })({
        status: "inactive",
      });
    },
    onSuccess: () => {
      toast.success(t("detected_issue_resolved"));
      onClose();
    },
    onSettled: () => void invalidateDetectedIssues(queryClient, issue.patient),
  });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !resolve.isPending) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("detected_issue_resolve")}</DialogTitle>
          <DialogDescription>
            {t("detected_issue_resolve_description")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!resolve.isPending) resolve.mutate();
          }}
        >
          <Field>
            <FieldLabel htmlFor={noteId}>
              {t("detected_issue_resolution_note")}
            </FieldLabel>
            <Textarea
              id={noteId}
              value={note}
              rows={3}
              disabled={resolve.isPending || noteSaved}
              placeholder={t("detected_issue_mitigation_placeholder")}
              onChange={(event) => setNote(event.target.value)}
            />
            <FieldDescription>
              {t("detected_issue_resolution_note_hint")}
            </FieldDescription>
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={resolve.isPending}
              onClick={onClose}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={resolve.isPending}>
              {resolve.isPending && <Spinner className="size-4 animate-spin" />}
              {t("detected_issue_resolve")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
