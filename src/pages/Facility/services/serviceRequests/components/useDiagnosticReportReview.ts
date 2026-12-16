import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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
import { inspectReportImages } from "@/Utils/reportImage";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { useQueries } from "@tanstack/react-query";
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
  observations: ObservationRead[],
  conclusion: string,
  files: FileReadMinimal[],
) {
  return (
    observations.length > 0 ||
    hasMarkdownContent(conclusion) ||
    files.some((file) => !file.is_archived && file.upload_completed)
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
  const failed = images.some(
    (image) => image.isError || (image.isSuccess && !image.data),
  );
  return {
    unavailable: missing || failed,
    verified:
      enabled &&
      !missing &&
      images.every(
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
    observations,
    conclusion,
    filesReady ? files.results : [],
  );

  return {
    files: files?.results ?? [],
    isFilesFetched,
    hasContent,
    observations,
    verified: images.verified,
    retryFiles: isFilesError && !isFetchingFiles ? refetchFiles : undefined,
    missingImages: !isFetchingFiles && (!isFilesFetched || images.unavailable),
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
  const { draft, resultDraft, setConclusion, saved } = useConclusionDraft(
    report.id,
    "review",
  );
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

  const mutationKey = ["report-save", report.id];
  const isUpdatingReport = useIsMutating({ mutationKey }) > 0;
  const { mutate: updateDiagnosticReport } = useMutation({
    mutationKey,
    mutationFn: mutate(diagnosticReportApi.updateDiagnosticReport, {
      pathParams: {
        patient_external_id: patientId,
        external_id: report.id,
      },
    }),
    onSuccess: (updatedReport: DiagnosticReportRead) => {
      toast.success(t("diagnostic_report_approved_successfully"));
      queryClient.setQueryData(["diagnosticReport", report.id], updatedReport);
      saved(
        report.id,
        updatedReport.conclusion ?? "",
        updatedReport.modified_date,
      );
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
    fullReport.status === DiagnosticReportStatus.preliminary &&
    !isReportError &&
    !isFetchingReport &&
    !disableEdit &&
    !isUpdatingReport &&
    !unsavedResults &&
    (!draft || draft.base === fullReport.modified_date) &&
    verified &&
    hasContent;

  const onApprove = () => {
    if (!fullReport || !canApprove || queryClient.isMutating({ mutationKey }))
      return;
    if (draft && draft.base !== fullReport.modified_date) {
      toast.error(t("report_image.conflict"));
      return;
    }

    updateDiagnosticReport({
      id: fullReport.id,
      status: DiagnosticReportStatus.final,
      category: fullReport.category,
      code: fullReport.code,
      note: fullReport.note,
      conclusion,
      expected_modified_date: fullReport.modified_date,
    });
  };

  return {
    fullReport,
    isLoadingReport,
    isReportError,
    refetchReport,
    files,
    isFilesFetched,
    isUpdatingReport,
    conclusion,
    onConclusionChange: (text: string) => {
      if (fullReport)
        setConclusion(
          text,
          fullReport.modified_date,
          fullReport.conclusion ?? "",
        );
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
