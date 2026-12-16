import { useQuery } from "@tanstack/react-query";

import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import { ObservationStatus } from "@/types/emr/observation/observation";
import { inspectReportImages } from "@/Utils/reportImage";
import query from "@/Utils/request/query";

import type { ReportWorkspaceEditorProps } from "./diagnosticReportFormTypes";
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
}: ReportWorkspaceEditorProps) {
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
  const readOnly =
    disableEdit || report?.status !== DiagnosticReportStatus.preliminary;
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
  // Autosave only edits made in this pane. A background refetch must never
  // rebase an outstanding edit on another writer's revision.
  const conflict =
    (dirty || resultsDirty) &&
    !!draft.base &&
    draft.base !== report?.modified_date;

  return {
    report,
    isError,
    refetch,
    readOnly,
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
    conflict,
  };
}

export type ReportWorkspaceForm = ReturnType<typeof useReportWorkspaceForm>;

// An incoming file must be inserted before a save or preview can proceed.
export function reportWorkspaceActions(
  form: ReportWorkspaceForm,
  incoming: boolean,
) {
  const { dirty, resultsDirty, missing, conflict, resultSave } = form;
  const blocked =
    form.filesLoading || !!form.retryFiles || missing || conflict || incoming;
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
