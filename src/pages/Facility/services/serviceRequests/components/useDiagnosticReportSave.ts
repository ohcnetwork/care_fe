import {
  QueryClient,
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import { ObservationUpsertRequest } from "@/types/emr/observation/observation";
import observationApi from "@/types/emr/observation/observationApi";
import { ObservationDefinitionRead } from "@/types/emr/observationDefinition/observationDefinition";
import observationDefinitionApi from "@/types/emr/observationDefinition/observationDefinitionApi";
import { BatchRequestObject, useBatchRequest } from "@/Utils/request/batch";
import query from "@/Utils/request/query";

import { DiagnosticReportItemProps } from "./diagnosticReportFormTypes";
import {
  formatReportObservations,
  getReportValidationError,
  observationHasValue,
} from "./diagnosticReportObservationUtils";
import { DiagnosticReportDraft } from "./useDiagnosticReportDraft";

async function resolveDefinitionSlugs(
  queryClient: QueryClient,
  facilityId: string,
  requiredDefinitions: ObservationDefinitionRead[],
  draft: DiagnosticReportDraft,
) {
  // Existing observations update by ID. Only new results need a definition slug.
  const slugs = new Map(
    [...requiredDefinitions, ...draft.addedDefinitions].map((definition) => [
      definition.id,
      definition.slug,
    ]),
  );
  for (const [definitionId, values] of Object.entries(draft.observations)) {
    if (!values.some((value) => !value.id && observationHasValue(value)))
      continue;
    const definition = draft.definitionsById.get(definitionId);
    if (!definition) throw new Error("Missing observation definition");
    if (slugs.has(definitionId)) continue;
    const catalog = await queryClient.query({
      queryKey: [
        "diagnostic-report-observation-slug",
        facilityId,
        definition.id,
      ],
      queryFn: query.paginated(observationDefinitionApi.list, {
        queryParams: { facility: facilityId, title: definition.title },
      }),
    });
    const slug = catalog.results.find(
      (candidate) => candidate.id === definitionId,
    )?.slug;
    if (!slug) return null;
    slugs.set(definitionId, slug);
  }
  return slugs;
}

function buildSaveRequests(
  patientId: string,
  report: DiagnosticReportRead,
  conclusion: string,
  observations: ObservationUpsertRequest[],
) {
  const pathParams = { patient_external_id: patientId, external_id: report.id };
  // Check the revision before any observation writes in this atomic batch.
  const requests: BatchRequestObject[] = [
    {
      api: diagnosticReportApi.updateDiagnosticReport,
      referenceId: "update-report",
      pathParams,
      body: {
        id: report.id,
        status: report.status,
        category: report.category,
        code: report.code,
        note: report.note,
        conclusion,
        expected_modified_date: report.modified_date,
      },
    },
  ];
  if (observations.length > 0) {
    requests.push({
      api: observationApi.upsertObservations,
      referenceId: "upsert-observations",
      pathParams,
      body: { observations },
    });
  }
  return requests;
}

interface UseDiagnosticReportSaveOptions extends Pick<
  DiagnosticReportItemProps,
  | "report"
  | "patientId"
  | "facilityId"
  | "serviceRequestId"
  | "observationDefinitions"
  | "disableEdit"
  | "onReportSaved"
> {
  fullReport?: DiagnosticReportRead;
  draft: DiagnosticReportDraft;
  onSaved: () => void;
}

export function useDiagnosticReportSave({
  report,
  patientId,
  facilityId,
  serviceRequestId,
  observationDefinitions,
  disableEdit,
  fullReport,
  draft,
  onReportSaved,
  onSaved,
}: UseDiagnosticReportSaveOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutationKey = ["report-save", report.id];
  const isSubmitting = useIsMutating({ mutationKey }) > 0;
  // Resolving a new observation may require a catalog lookup. Lock both
  // Results forms for that interval as well as the batch itself.
  const { mutateAsync: resolveDefinitions } = useMutation({
    mutationKey: [...mutationKey, "definitions"],
    mutationFn: () =>
      resolveDefinitionSlugs(
        queryClient,
        facilityId,
        observationDefinitions,
        draft,
      ),
    retry: false,
  });
  const { mutate: saveReport } = useBatchRequest({
    mutationKey,
    // Capture the comparison against the submitted observations here. A
    // subsequent render can replace the hook's onSuccess callback.
    onMutate: () => draft.resetObservations,
    onSuccess: async ({ results }, _requests, resetSubmittedObservations) => {
      // The viewer can still be editing while Save Results is in flight.
      // Acknowledge the submitted revision, never the next refetch.
      const updated = results.find(
        (result) => result.reference_id === "update-report",
      )?.data as DiagnosticReportRead | undefined;
      if (updated?.id === report.id && updated.modified_date) {
        draft.saved(report.id, updated.conclusion ?? "", updated.modified_date);
        queryClient.setQueryData(["diagnosticReport", report.id], updated);
      }
      toast.success(
        t(
          results.some(
            (result) => result.reference_id === "upsert-observations",
          )
            ? "test_results_saved_successfully"
            : "diagnostic_report_saved_successfully",
        ),
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["serviceRequest", facilityId, serviceRequestId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["diagnosticReport", report.id],
        }),
      ]);
      resetSubmittedObservations();
      onSaved();
      onReportSaved({ id: report.id, savedAt: Date.now() });
    },
    onError: () =>
      void queryClient.invalidateQueries({
        queryKey: ["diagnosticReport", report.id],
      }),
  });
  const isReadOnly =
    disableEdit ||
    !fullReport ||
    isSubmitting ||
    fullReport.status === DiagnosticReportStatus.final;

  async function handleSubmit() {
    if (isReadOnly || queryClient.isMutating({ mutationKey })) return;
    if (draft.base && draft.base !== fullReport.modified_date) {
      toast.error(t("report_draft_conflict"));
      return;
    }
    try {
      const error = getReportValidationError(
        draft.observations,
        draft.conclusion,
        observationDefinitions.length > 0,
      );
      if (error) {
        toast.error(t(error));
        return;
      }
      const slugs = await resolveDefinitions();
      if (!slugs) {
        toast.error(t("error_loading_observation_definition"));
        return;
      }
      const observations = formatReportObservations(
        draft.observations,
        draft.definitionsById,
        slugs,
      );
      // The detail query can change while a definition lookup is pending (for
      // example, when the review card approves this report).
      const currentReport = queryClient.getQueryData<DiagnosticReportRead>([
        "diagnosticReport",
        report.id,
      ]);
      if (
        !currentReport ||
        currentReport.status === DiagnosticReportStatus.final ||
        queryClient.isMutating({ mutationKey })
      )
        return;
      if (currentReport.modified_date !== fullReport.modified_date) {
        toast.error(t("report_draft_conflict"));
        return;
      }
      saveReport(
        buildSaveRequests(
          patientId,
          currentReport,
          draft.conclusion,
          observations,
        ),
      );
    } catch (_error) {
      toast.error(t("error_validating_form"));
    }
  }

  return { isReadOnly, handleSubmit };
}
