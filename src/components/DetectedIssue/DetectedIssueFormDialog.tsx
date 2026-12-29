import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { z } from "zod";

import Autocomplete from "@/components/ui/autocomplete";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

import { RichTextEditor } from "@/components/Common/RichTextEditor";
import { invalidateDetectedIssues } from "@/components/DetectedIssue/detectedIssueQueries";
import {
  DetectedIssuePickedRecord,
  DetectedIssueRecordPicker,
} from "@/components/DetectedIssue/DetectedIssueRecordPicker";
import { SegmentedRadioGroup } from "@/components/QuestionnaireV2/shared/SegmentedRadioGroup";

import {
  DETECTED_ISSUE_CATEGORIES,
  DETECTED_ISSUE_OPEN_STATUSES,
  DETECTED_ISSUE_SEVERITIES,
  DETECTED_ISSUE_STATUSES,
  DetectedIssueCategory,
  DetectedIssueRetrieve,
  DetectedIssueSeverity,
  DetectedIssueStatus,
} from "@/types/emr/detectedIssue/detectedIssue";
import detectedIssueApi from "@/types/emr/detectedIssue/detectedIssueApi";
import { hasMarkdownContent } from "@/Utils/markdown";
import mutate from "@/Utils/request/mutate";

interface FormValues {
  category: DetectedIssueCategory;
  severity: DetectedIssueSeverity;
  status: DetectedIssueStatus;
  note: string;
}

interface DetectedIssueFormDialogProps {
  patientId: string;
  encounterId: string;
  /** The encounter's facility, for the record picker. */
  facilityId: string;
  /** The issue to edit. Without it, the dialog reports a new issue. */
  issue?: DetectedIssueRetrieve;
  /** Records a new issue is about, linked from the start. */
  initialRecords?: DetectedIssuePickedRecord[];
  onClose: () => void;
  onSaved?: (issue: DetectedIssueRetrieve) => void;
}

/** Report a new detected issue, or correct the details of an existing one. */
export function DetectedIssueFormDialog({
  patientId,
  encounterId,
  facilityId,
  issue,
  initialRecords = [],
  onClose,
  onSaved,
}: DetectedIssueFormDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [records, setRecords] =
    useState<DetectedIssuePickedRecord[]>(initialRecords);
  const [picking, setPicking] = useState(false);
  // The note as the form loaded it. A refetch of the issue while the dialog
  // is open must not make an untouched note look edited.
  const [initialNote] = useState(() => markdownNote(issue?.note ?? ""));

  const formSchema = useMemo(
    () =>
      z.object({
        category: z.enum(DETECTED_ISSUE_CATEGORIES, {
          error: t("field_required"),
        }),
        severity: z.enum(DETECTED_ISSUE_SEVERITIES, {
          error: t("field_required"),
        }),
        status: z.enum(DETECTED_ISSUE_STATUSES),
        note: z.string(),
      }),
    [t],
  );
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      category: issue?.category,
      severity: issue?.severity,
      status: issue?.status ?? "active",
      note: issue?.note ?? "",
    },
  });

  // To resolve an issue or to mark it as entered in error, the issue's header
  // has actions that ask first. The form offers these two statuses only when
  // the issue has one of them, so that it shows the status the issue has.
  const statusOptions = issue
    ? DETECTED_ISSUE_STATUSES.filter(
        (status) =>
          status === issue.status ||
          (status !== "inactive" && status !== "entered_in_error"),
      )
    : DETECTED_ISSUE_OPEN_STATUSES;

  const categoryOptions = useMemo(
    () =>
      DETECTED_ISSUE_CATEGORIES.map((category) => ({
        value: category,
        label: t(`detected_issue_category__${category}`),
      })),
    [t],
  );

  const onSuccess = (saved: DetectedIssueRetrieve) => {
    void invalidateDetectedIssues(queryClient, patientId);
    toast.success(
      t(issue ? "detected_issue_updated" : "detected_issue_reported"),
    );
    onSaved?.(saved);
    onClose();
  };
  const create = useMutation({
    mutationFn: mutate(detectedIssueApi.create, { pathParams: { patientId } }),
    onSuccess,
  });
  const update = useMutation({
    mutationFn: mutate(detectedIssueApi.update, {
      pathParams: { patientId, issueId: issue?.id ?? "" },
    }),
    onSuccess,
  });
  const isPending = create.isPending || update.isPending;

  const onSubmit = ({ note: rawNote, ...values }: FormValues) => {
    // The note is markdown. One with only formatting, such as an empty list,
    // says nothing.
    const note = markdownNote(rawNote);
    if (issue) {
      // Send the note only when it changed, so that an issue without one
      // keeps none. An empty string clears it.
      update.mutate(note === initialNote ? values : { ...values, note });
      return;
    }
    create.mutate({
      ...values,
      ...(note && { note }),
      encounter: encounterId,
      resources: records.map(({ resource_type, resource_id }) => ({
        resource_type,
        resource_id,
      })),
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {t(issue ? "detected_issue_edit" : "detected_issue_report")}
          </DialogTitle>
          <DialogDescription>
            {t(
              issue
                ? "detected_issue_edit_description"
                : "detected_issue_report_description",
            )}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <FormField
              control={form.control}
              name="category"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel aria-required>{t("category")}</FormLabel>
                  <FormControl>
                    <Autocomplete
                      options={categoryOptions}
                      value={field.value ?? ""}
                      onChange={(value) =>
                        field.onChange(value === "" ? undefined : value)
                      }
                      placeholder={t("detected_issue_select_category")}
                      inputPlaceholder={t("detected_issue_search_category")}
                      disabled={isPending}
                      aria-invalid={fieldState.invalid}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="severity"
              render={({ field }) => (
                <FormItem>
                  <FormLabel aria-required>{t("severity")}</FormLabel>
                  <SegmentedRadioGroup
                    aria-label={t("severity")}
                    value={field.value}
                    onChange={field.onChange}
                    disabled={isPending}
                    options={DETECTED_ISSUE_SEVERITIES.map((severity) => ({
                      value: severity,
                      label: t(`detected_issue_severity__${severity}`),
                    }))}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="status"
              render={({ field }) => (
                <FormItem>
                  <FormLabel aria-required>{t("status")}</FormLabel>
                  <Select
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={isPending}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {statusOptions.map((status) => (
                        <SelectItem key={status} value={status}>
                          {t(`detected_issue_status__${status}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!issue && (
                    <FormDescription>
                      {t("detected_issue_status_hint")}
                    </FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="note"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("note")}</FormLabel>
                  <RichTextEditor
                    label={t("note")}
                    placeholder={t("detected_issue_note_placeholder")}
                    value={field.value}
                    onChange={field.onChange}
                    disabled={isPending}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            {!issue && (
              <section
                aria-label={t("detected_issue_linked_records")}
                className="space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium">
                      {t("detected_issue_linked_records")}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {t("detected_issue_linked_records_hint")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isPending}
                    onClick={() => setPicking(true)}
                  >
                    <Link2 aria-hidden="true" />
                    {t("detected_issue_link_record")}
                  </Button>
                </div>
                {records.length > 0 && (
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {records.map((record) => (
                      <li
                        key={`${record.resource_type}:${record.resource_id}`}
                        className="flex items-center gap-2 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium break-words">
                            {record.title}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {t(`referral_resource_${record.resource_type}`)}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={isPending}
                          aria-label={t("detected_issue_unlink_named_record", {
                            name: record.title,
                          })}
                          onClick={() =>
                            setRecords((current) =>
                              current.filter((item) => item !== record),
                            )
                          }
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={onClose}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Spinner className="size-4 animate-spin" />}
                {t(issue ? "save_changes" : "detected_issue_report")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
        {picking && (
          <DetectedIssueRecordPicker
            patientId={patientId}
            encounterId={encounterId}
            facilityId={facilityId}
            linked={records}
            onClose={() => setPicking(false)}
            onPick={(record) => {
              setRecords((current) => [...current, record]);
              setPicking(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function markdownNote(markdown: string) {
  return hasMarkdownContent(markdown) ? markdown.trim() : "";
}
