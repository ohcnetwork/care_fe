import {
  useIsMutating,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { reportImageQuery } from "@/components/Common/reportImageQuery";
import {
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import {
  ObservationRead,
  ObservationStatus,
} from "@/types/emr/observation/observation";
import { FileReadMinimal } from "@/types/files/file";
import fileApi from "@/types/files/fileApi";
import { hasMarkdownContent } from "@/Utils/markdown";
import { activeReportFile, inspectReportImages } from "@/Utils/reportImage";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";

import { useConclusionDraft } from "./ReportConclusionDrafts";

interface UseDiagnosticReportReviewProps {
  report: DiagnosticReportRead;
  facilityId: string;
  patientId: string;
  serviceRequestId: string;
  disableEdit: boolean;
  isExpanded: boolean;
}

function hasReportContent(
  reportId: string,
  observations: ObservationRead[],
  conclusion: string,
  files: FileReadMinimal[],
) {
  return (
    observations.length > 0 ||
    hasMarkdownContent(conclusion) ||
    files.some((file) => activeReportFile(file, reportId))
  );
}

function useReviewImages(
  reportId: string,
  conclusion: string,
  files: FileReadMinimal[],
  enabled: boolean,
) {
  const { ids, missing } = inspectReportImages(conclusion, reportId, files);
  const images = useQueries({
    queries:
      enabled && !missing
        ? ids.map((id) => reportImageQuery(reportId, id))
        : [],
  });
  // Unsupported image rows can have no valid IDs and still fail inspection.
  if (!missing && ids.length === 0) {
    return { unavailable: false, verified: true };
  }
  if (!enabled || missing) {
    return { unavailable: true, verified: false };
  }
  const failed = images.some(
    (image) => image.isError || (image.isSuccess && !image.data),
  );
  return {
    unavailable: failed,
    verified: images.every(
      (image) => image.isSuccess && !image.isFetching && !!image.data,
    ),
  };
}

function useReviewEvidence(
  reportId: string,
  isExpanded: boolean,
  conclusion: string,
  reportObservations: ObservationRead[],
) {
  const {
    data: files,
    isSuccess: isFilesFetched,
    isFetching: isFetchingFiles,
    isError: isFilesError,
    refetch: refetchFiles,
  } = useQuery({
    queryKey: ["files", "diagnostic_report", reportId],
    queryFn: query.paginated(fileApi.list, {
      queryParams: {
        file_type: "diagnostic_report",
        limit: 100,
        associating_id: reportId,
      },
    }),
    enabled: isExpanded,
  });
  const filesReady = isFilesFetched && !isFetchingFiles;
  const images = useReviewImages(
    reportId,
    conclusion,
    files?.results ?? [],
    isExpanded && filesReady,
  );
  const observations = reportObservations.filter(
    (observation) => observation.status !== ObservationStatus.ENTERED_IN_ERROR,
  );
  const hasContent = hasReportContent(
    reportId,
    observations,
    conclusion,
    filesReady ? files.results : [],
  );

  return {
    files: files?.results ?? [],
    isFilesFetched,
    hasContent,
    observations,
    verified: isExpanded && images.verified,
    retryFiles: isFilesError && !isFetchingFiles ? refetchFiles : undefined,
    missingImages: !isFetchingFiles && images.unavailable,
  };
}

function getReviewText(
  report: DiagnosticReportRead,
  fullReport: DiagnosticReportRead | undefined,
  draft: ReturnType<typeof useConclusionDraft>["draft"],
  resultDraft: ReturnType<typeof useConclusionDraft>["resultDraft"],
) {
  const conclusion =
    draft?.text ?? fullReport?.conclusion ?? report.conclusion ?? "";
  const unsavedResults =
    !!resultDraft?.observations ||
    (!!draft &&
      draft.source !== "review" &&
      draft.text !== (fullReport?.conclusion ?? ""));

  return { conclusion, unsavedResults };
}

export function useDiagnosticReportReview({
  report,
  facilityId,
  patientId,
  serviceRequestId,
  disableEdit,
  isExpanded,
}: UseDiagnosticReportReviewProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { draft, resultDraft, setConclusion, saved, discard } =
    useConclusionDraft(report.id, "review");
  const {
    data: fullReport,
    isPending: isLoadingReport,
    isFetching: isFetchingReport,
    isError: isReportError,
    refetch: refetchReport,
  } = useQuery({
    queryKey: ["diagnosticReport", report.id],
    queryFn: query(diagnosticReportApi.retrieveDiagnosticReport, {
      pathParams: {
        patient_external_id: patientId,
        external_id: report.id,
      },
    }),
    enabled: isExpanded,
  });

  // Review observes every report, even when its editor is closed.
  const locked =
    report.status === DiagnosticReportStatus.final ||
    (!!fullReport && fullReport.status !== DiagnosticReportStatus.preliminary);
  useEffect(() => {
    if (locked && (draft || resultDraft)) discard(report.id);
  }, [locked, draft, resultDraft, discard, report.id]);

  const mutationKey = ["report-save", report.id];
  const isUpdatingReport = useIsMutating({ mutationKey }) > 0;
  const readOnly = locked || disableEdit || isUpdatingReport;
  const { mutate: updateDiagnosticReport } = useMutation({
    mutationKey: [...mutationKey, "approve"],
    scope: { id: `report-save-${report.id}` },
    mutationFn: mutate(diagnosticReportApi.updateDiagnosticReport, {
      pathParams: {
        patient_external_id: patientId,
        external_id: report.id,
      },
    }),
    onSuccess: (updatedReport: DiagnosticReportRead) => {
      toast.success(t("diagnostic_report_approved_successfully"));
      saved(updatedReport);
      queryClient.invalidateQueries({
        queryKey: ["serviceRequest", facilityId, serviceRequestId],
      });
      queryClient.invalidateQueries({
        queryKey: ["diagnosticReport", report.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["files", "diagnostic_report", report.id],
      });
    },
    onError: () =>
      void queryClient.invalidateQueries({
        queryKey: ["diagnosticReport", report.id],
      }),
  });

  const { conclusion, unsavedResults } = getReviewText(
    report,
    fullReport,
    draft,
    resultDraft,
  );
  const {
    files,
    isFilesFetched,
    hasContent,
    observations,
    missingImages,
    retryFiles,
    verified,
  } = useReviewEvidence(
    report.id,
    isExpanded,
    conclusion,
    fullReport?.observations ?? [],
  );
  const canApprove =
    !!fullReport &&
    !readOnly &&
    !isReportError &&
    !isFetchingReport &&
    !unsavedResults &&
    verified &&
    hasContent;

  const onApprove = () => {
    if (!fullReport || !canApprove || queryClient.isMutating({ mutationKey }))
      return;

    updateDiagnosticReport({
      id: fullReport.id,
      status: DiagnosticReportStatus.final,
      category: fullReport.category,
      code: fullReport.code,
      note: fullReport.note,
      conclusion,
    });
  };

  return {
    fullReport,
    isLoadingReport,
    isReportError,
    refetchReport,
    files,
    isFilesFetched,
    readOnly,
    conclusion,
    onConclusionChange: (text: string) => {
      if (fullReport) setConclusion(text, fullReport.conclusion ?? "");
    },
    unsavedResults,
    missingImages,
    retryFiles,
    observations,
    hasContent,
    canApprove,
    onApprove,
  };
}
