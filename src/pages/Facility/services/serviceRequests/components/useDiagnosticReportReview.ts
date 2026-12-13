import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { isReportImage } from "@/components/Common/ReportImageFigure";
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
import { referencedReportImages } from "@/Utils/reportImage";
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
  const {
    data: files,
    isSuccess: isFilesFetched,
    isFetching: isFetchingFiles,
  } = useQuery({
    queryKey: ["files", "diagnostic_report", report.id],
    queryFn: query.paginated(fileApi.list, {
      queryParams: {
        file_type: "diagnostic_report",
        limit: 100,
        associating_id: report.id,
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

  const conclusion =
    draft?.text ?? fullReport?.conclusion ?? report.conclusion ?? "";
  const unsavedResults =
    !!resultDraft?.observations ||
    (!!draft &&
      draft.source !== "review" &&
      draft.text !== (fullReport?.conclusion ?? ""));
  const references = referencedReportImages(conclusion);
  const filesReady = isFilesFetched && !isFetchingFiles;
  const missingImages =
    references.length !==
      (conclusion.match(/care-report-image:/gi)?.length ?? 0) ||
    references.some(
      (id) =>
        !files?.results.some(
          (file) => file.id === id && isReportImage(file, report.id),
        ),
    );
  const observations = (fullReport?.observations ?? []).filter(
    (observation) => observation.status !== ObservationStatus.ENTERED_IN_ERROR,
  );
  const hasContent = hasReportContent(
    observations,
    conclusion,
    isFilesFetched && !isFetchingFiles ? files.results : [],
  );
  const canApprove =
    !!fullReport &&
    fullReport.status === DiagnosticReportStatus.preliminary &&
    !isReportError &&
    !isFetchingReport &&
    !disableEdit &&
    !isUpdatingReport &&
    !unsavedResults &&
    filesReady &&
    !missingImages &&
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
    files: files?.results ?? [],
    isFilesFetched,
    isUpdatingReport,
    conclusion,
    onConclusionChange: (text: string) => {
      if (fullReport) setConclusion(text, fullReport.modified_date);
    },
    unsavedResults,
    missingImages: !isFetchingFiles && (!isFilesFetched || missingImages),
    observations,
    hasContent,
    canApprove,
    onApprove,
  };
}
