import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useState } from "react";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { FileViewer } from "@/components/Files/FileViewer/FileViewer";
import { ViewerUrlQuery } from "@/components/Files/FileViewer/types";

import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { QueryParams } from "@/Utils/request/types";
import { ReportReadList, ReportType } from "@/types/emr/report/report";
import reportApi from "@/types/emr/report/reportApi";

export interface UseReportManagerOptions {
  associatingId: string;
  enabled?: boolean;
  /** Server-side filters and pagination (name, is_archived, limit, offset…). */
  queryParams?: QueryParams;
  reportType?: ReportType;
}

export interface UseReportManagerResult {
  reports: ReportReadList[];
  count: number;
  isLoading: boolean;
  isFetching: boolean;
  viewFile: (report: ReportReadList) => void;
  downloadFile: (report: ReportReadList) => Promise<void>;
  archiveReport: (report: ReportReadList) => void;
  refetch: () => Promise<unknown>;
  Dialogs: React.ReactNode;
}

export default function useReportManager({
  associatingId,
  enabled = true,
  queryParams,
  reportType = ReportType.DISCHARGE_SUMMARY,
}: UseReportManagerOptions): UseReportManagerResult {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [archiveDialogOpen, setArchiveDialogOpen] =
    useState<ReportReadList | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [archiveReasonError, setArchiveReasonError] = useState("");

  // The report open in the file viewer.
  const [viewingId, setViewingId] = useState<string | null>(null);

  // Fetch reports
  const {
    data: reportsData,
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["reports", associatingId, reportType, queryParams],
    queryFn: query.debounced(reportApi.listReports, {
      queryParams: {
        ordering: "-created_date",
        ...queryParams,
        associating_id: associatingId,
        upload_completed: "true",
        report_type: reportType,
      },
    }),
    enabled: enabled && !!associatingId,
    placeholderData: keepPreviousData,
  });

  const retrieveReport = async (reportId: string) => {
    return queryClient.query({
      queryKey: ["report", reportId],
      queryFn: () =>
        query(reportApi.retrieveReport, {
          pathParams: { id: reportId },
        })({ signal: new AbortController().signal }),
    });
  };

  const urlQuery = useCallback(
    (report: ReportReadList): ViewerUrlQuery => ({
      queryKey: ["report-url", report.id],
      queryFn: async () => {
        // The viewer shows its own error, so no toast; an expired session
        // still goes to the session-expired page.
        const data = await query(reportApi.retrieveReport, {
          pathParams: { id: report.id },
          silent: (res) => res.status !== 401,
        })({ signal: new AbortController().signal });
        return data.read_signed_url;
      },
    }),
    [],
  );

  const viewFile = useCallback(
    (report: ReportReadList) => setViewingId(report.id),
    [],
  );

  // Download file handler
  const downloadFile = async (report: ReportReadList) => {
    try {
      toast.success(t("file_download_started"));
      const data = await retrieveReport(report.id);
      const response = await fetch(data?.read_signed_url || "");
      if (!response.ok) throw new Error("Network response was not ok.");

      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = report.name || "report";
      document.body.appendChild(a);
      a.click();

      window.URL.revokeObjectURL(blobUrl);
      document.body.removeChild(a);
      toast.success(t("file_download_completed"));
    } catch {
      toast.error(t("file_download_failed"));
    }
  };

  // Archive report mutation
  const { mutateAsync: archiveReportMutation, isPending: isArchiving } =
    useMutation({
      mutationFn: (data: { reportId: string; archive_reason: string }) =>
        mutate(reportApi.archiveReport, {
          pathParams: { id: data.reportId },
        })({ archive_reason: data.archive_reason }),
      onSuccess: () => {
        toast.success(t("report_archived_successfully"));
        queryClient.invalidateQueries({
          queryKey: ["reports", associatingId],
        });
        setArchiveDialogOpen(null);
        setArchiveReason("");
        setArchiveReasonError("");
      },
      onError: (error: Error) => {
        toast.error(error.message || t("archive_failed"));
      },
    });

  // Archive report handler
  const archiveReport = (report: ReportReadList) => {
    setArchiveDialogOpen(report);
  };

  // Validate archive reason
  const validateArchiveReason = (reason: string) => {
    if (reason.trim() === "") {
      setArchiveReasonError(t("please_enter_a_valid_reason"));
      return false;
    }
    setArchiveReasonError("");
    return true;
  };

  // Handle archive confirmation
  const handleArchiveConfirm = async () => {
    if (!archiveDialogOpen) return;

    if (!validateArchiveReason(archiveReason)) {
      return;
    }

    await archiveReportMutation({
      reportId: archiveDialogOpen.id,
      archive_reason: archiveReason,
    });
  };

  // Dialogs
  const Dialogs = (
    <>
      <FileViewer
        open={!!viewingId}
        onClose={() => setViewingId(null)}
        files={reportsData?.results ?? []}
        fileId={viewingId}
        urlQuery={urlQuery}
        title={t("reports")}
        onArchive={(report, reason) =>
          archiveReportMutation({ reportId: report.id, archive_reason: reason })
        }
      />
      <Dialog
        open={!!archiveDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setArchiveDialogOpen(null);
            setArchiveReason("");
            setArchiveReasonError("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("archive_report")}</DialogTitle>
            <DialogDescription>
              {t("archive_report_confirmation")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="archive-reason">
                {t("reason")}
                <span className="text-destructive ml-1">*</span>
              </Label>
              <Textarea
                id="archive-reason"
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                placeholder={t("enter_reason_for_archiving")}
                className={archiveReasonError ? "border-destructive" : ""}
              />
              {archiveReasonError && (
                <p className="text-sm text-destructive">{archiveReasonError}</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setArchiveDialogOpen(null);
                setArchiveReason("");
                setArchiveReasonError("");
              }}
              disabled={isArchiving}
            >
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={handleArchiveConfirm}
              disabled={isArchiving}
            >
              {isArchiving ? t("archiving") : t("archive")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  return {
    reports: reportsData?.results || [],
    count: reportsData?.count ?? 0,
    isLoading,
    isFetching,
    viewFile,
    downloadFile,
    archiveReport,
    refetch,
    Dialogs,
  };
}
