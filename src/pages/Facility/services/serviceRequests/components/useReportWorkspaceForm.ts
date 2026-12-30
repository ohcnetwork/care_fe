import { useIsMutating, useQuery } from "@tanstack/react-query";

import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import { ObservationStatus } from "@/types/emr/observation/observation";
import { inspectReportImages } from "@/Utils/reportImage";
import query from "@/Utils/request/query";

import type { ReportWorkspaceEditorProps } from "./diagnosticReportFormTypes";
import { getReportValidationError } from "./diagnosticReportObservationUtils";
import { useDiagnosticReportAttachments } from "./useDiagnosticReportAttachments";
import { useDiagnosticReportDraft } from "./useDiagnosticReportDraft";
import { useDiagnosticReportSave } from "./useDiagnosticReportSave";

export function useReportWorkspaceForm({
  summary,
  observationDefinitions,
  onReportSaved,
  patientId,
  facilityId,
  serviceRequestId,
  disableEdit,
}: Omit<ReportWorkspaceEditorProps, "ref">) {
  const reportId = summary.id;
  const {
    data: report,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["diagnosticReport", reportId],
    queryFn: query(diagnosticReportApi.retrieveDiagnosticReport, {
      pathParams: { patient_external_id: patientId, external_id: reportId },
    }),
  });
  const approving =
    useIsMutating({ mutationKey: ["report-save", reportId, "approve"] }) > 0;
  // The explicit Results batch includes the conclusion. Keep both fields
  // locked until it completes, but allow typing during a text-only autosave.
  const savingResults =
    useIsMutating({ mutationKey: ["report-save", reportId, "results"] }) > 0;
  const readOnly =
    disableEdit ||
    isError ||
    approving ||
    summary.status === DiagnosticReportStatus.final ||
    report?.status !== DiagnosticReportStatus.preliminary;
  const draft = useDiagnosticReportDraft(
    reportId,
    report,
    observationDefinitions,
    "workspace",
  );
  const resultSave = useDiagnosticReportSave({
    report: summary,
    patientId,
    facilityId,
    serviceRequestId,
    observationDefinitions,
    disableEdit: readOnly,
    fullReport: report,
    draft,
    onReportSaved,
    onSaved: () => {},
  });
  const { files, filesLoading, retryFiles } = useDiagnosticReportAttachments(
    reportId,
    true,
    readOnly,
  );
  const text = readOnly ? (report?.conclusion ?? "") : draft.conclusion;
  const dirty = !!report && !readOnly && text !== (report.conclusion ?? "");
  // Present ordered results and any work already started in Results.
  const resultsDirty = !readOnly && draft.resultsDirty;
  const results = (report?.observations ?? []).filter(
    (observation) => observation.status !== ObservationStatus.ENTERED_IN_ERROR,
  );
  const missing =
    !!files &&
    !filesLoading &&
    !retryFiles &&
    inspectReportImages(text, reportId, files.results).missing;

  const validationError =
    !readOnly && (dirty || resultsDirty)
      ? getReportValidationError(
          draft.observations,
          text,
          observationDefinitions.length > 0,
        )
      : undefined;

  return {
    validationError,
    report,
    isError,
    refetch,
    readOnly,
    savingResults,
    draft,
    resultSave,
    files,
    filesLoading,
    retryFiles,
    text,
    dirty,
    resultsDirty,
    results,
    missing,
  };
}

export type ReportWorkspaceForm = ReturnType<typeof useReportWorkspaceForm>;

export function reportWorkspaceActions(form: ReportWorkspaceForm) {
  const { dirty, resultsDirty, missing, resultSave } = form;
  const blocked =
    form.filesLoading || !!form.retryFiles || missing || !!form.validationError;
  const hasChanges = dirty || resultsDirty;
  return {
    hasChanges,
    canSaveText: !form.readOnly && !blocked && !resultsDirty,
    canSaveResults: !blocked && resultsDirty && !resultSave.isReadOnly,
    canPreview: !blocked && !hasChanges,
  };
}

export type ReportWorkspaceActionState = ReturnType<
  typeof reportWorkspaceActions
>;
