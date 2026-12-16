import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Check, FileText, LoaderCircle, NotebookPen, X } from "lucide-react";
import { lazy, Suspense, useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { ReportDraftConflict } from "./ReportDraftConflict";

import { ReportConclusion } from "@/components/Common/ReportImageFigure";
import { Button } from "@/components/ui/button";
import { DiagnosticReportResultsTable } from "@/pages/Facility/services/diagnosticReports/components/DiagnosticReportResultsTable";
import type { ReportPanelControls } from "@/pluginTypes";
import {
  DiagnosticReportStatus,
  type DiagnosticReportRead,
  type DiagnosticReportUpdate,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import { ObservationStatus } from "@/types/emr/observation/observation";
import { inspectReportImages } from "@/Utils/reportImage";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { DiagnosticReportForm } from "./DiagnosticReportForm";
import type { DiagnosticReportFormProps } from "./diagnosticReportFormTypes";
import { DiagnosticReportObservations } from "./DiagnosticReportObservations";
import { ReportTextEditor } from "./ReportSectionPicker";
import { useDiagnosticReportAttachments } from "./useDiagnosticReportAttachments";
import { useDiagnosticReportDraft } from "./useDiagnosticReportDraft";
import { useDiagnosticReportSave } from "./useDiagnosticReportSave";

const Preview = lazy(
  () => import("../../diagnosticReports/DiagnosticReportPrint"),
);

type Props = DiagnosticReportFormProps & { controls: ReportPanelControls };

export function ReportWorkspace(props: Props) {
  const { controls, diagnosticReports, disableEdit } = props;
  const { t } = useTranslation();
  const active = diagnosticReports.filter(
    (r) => r.status === DiagnosticReportStatus.preliminary,
  );
  const initial =
    active.length === 1
      ? active[0]
      : diagnosticReports.length === 1
        ? diagnosticReports[0]
        : undefined;
  const selected = controls.reportId
    ? diagnosticReports.find((r) => r.id === controls.reportId)
    : initial;
  const { selectReport } = controls;
  useEffect(() => {
    if (selected && controls.reportId !== selected.id)
      selectReport(selected.id);
  }, [controls.reportId, selected, selectReport]);
  if (!diagnosticReports.length)
    return (
      <div className="overflow-y-auto p-4">
        {disableEdit ? (
          t("report_image.none")
        ) : (
          <DiagnosticReportForm {...props} />
        )}
      </div>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      {(diagnosticReports.length > 1 || !selected) && (
        <select
          className="m-3 rounded border bg-background p-2 text-sm"
          aria-label={t("report_image.select")}
          value={selected?.id ?? ""}
          onChange={(e) => selectReport(e.target.value)}
        >
          <option disabled value="">
            {t("report_image.select")}
          </option>
          {diagnosticReports.map((r) => (
            <option key={r.id} value={r.id}>
              {r.code?.display ?? r.service_request?.title} · {t(r.status)} ·{" "}
              {r.id.slice(0, 8)}
            </option>
          ))}
        </select>
      )}
      {selected && (
        <WorkspaceEditor key={selected.id} {...props} summary={selected} />
      )}
    </div>
  );
}

type WorkspaceProps = Props & { summary: DiagnosticReportRead };

function useWorkspaceForm({
  summary,
  observationDefinitions,
  onReportSaved,
  patientId,
  facilityId,
  serviceRequestId,
  disableEdit,
}: WorkspaceProps) {
  const reportId = summary.id;
  const { data: report, isError } = useQuery({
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

function WorkspaceEditor(props: WorkspaceProps) {
  const { t } = useTranslation();
  const {
    summary,
    observationDefinitions,
    patientId,
    facilityId,
    serviceRequestId,
    controls,
  } = props;
  const reportId = summary.id;
  const form = useWorkspaceForm(props);
  const { report, isError, readOnly, draft, files, text, conflict } = form;
  const actions = workspaceActions(form, !!controls.incoming);
  const save = useWorkspaceSave({
    report,
    reportId,
    draft,
    text,
    patientId,
    facilityId,
    serviceRequestId,
    enabled: actions.canSaveText,
  });
  function edit(value: string) {
    if (readOnly || !report) return;
    draft.setConclusion(value);
  }
  if (isError)
    return (
      <p className="p-4" role="alert">
        {t("diagnostic_report_print_load_error")}
      </p>
    );
  if (!report)
    return (
      <p className="p-4" role="status">
        {t("report_image.loading")}
      </p>
    );
  const sourceProps = {
    sourceIds: controls.sourceIds,
    openSource: controls.openSource,
  };
  return (
    <>
      <WorkspaceHeader
        status={report.status}
        saving={save.saving}
        dirty={actions.hasChanges}
        readOnly={readOnly}
      />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
        <ReportDraftConflict report={report} />
        {report.service_request?.note && (
          <p className="whitespace-pre-wrap rounded-md bg-muted p-2 text-sm">
            {report.service_request.note}
          </p>
        )}
        <WorkspaceObservations
          form={form}
          reportId={reportId}
          facilityId={facilityId}
          observationDefinitions={observationDefinitions}
        />
        {readOnly ? (
          <ReportConclusion
            reportId={reportId}
            content={text}
            sources={sourceProps}
          />
        ) : (
          <>
            <ReportTextEditor
              allowSections={!conflict}
              label={t("report_image.report")}
              value={text}
              onChange={edit}
              placeholder={t("enter_conclusion_of_diagnostic_report")}
              reportImages={{
                reportId,
                files: files?.results ?? [],
                ...sourceProps,
                incoming: controls.incoming,
                acknowledge: controls.acknowledge,
              }}
            />
            {files?.results.length === 0 && (
              <p className="text-xs text-muted-foreground">
                {t("report_image.format_help")}
              </p>
            )}
          </>
        )}
      </div>
      <WorkspaceActions
        form={form}
        save={save}
        actions={actions}
        patientId={patientId}
        reportId={reportId}
      />
    </>
  );
}

type WorkspaceForm = ReturnType<typeof useWorkspaceForm>;

function WorkspaceObservations({
  form,
  reportId,
  facilityId,
  observationDefinitions,
}: Pick<Props, "facilityId" | "observationDefinitions"> & {
  form: WorkspaceForm;
  reportId: string;
}) {
  const { t } = useTranslation();
  const { readOnly, resultsDirty, results, draft, resultSave, conflict } = form;
  if (readOnly) {
    return results.length ? (
      <DiagnosticReportResultsTable observations={results} />
    ) : null;
  }
  return (
    <div className="space-y-1.5">
      {draft.reportDefinitions.length > 0 && (
        <h3 className="text-sm font-semibold">{t("observations")}</h3>
      )}
      <DiagnosticReportObservations
        reportId={"workspace-" + reportId}
        facilityId={facilityId}
        observationDefinitions={observationDefinitions}
        draft={draft}
        isReadOnly={resultSave.isReadOnly || conflict}
      />
      {resultsDirty && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {t("report_image.save_results_help")}
          </p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={resultSave.isReadOnly}
            onClick={() => draft.resetObservations()}
          >
            {t("report_image.reset_results")}
          </Button>
        </div>
      )}
    </div>
  );
}

// An incoming file must be inserted before a save or preview can proceed.
function workspaceActions(form: WorkspaceForm, incoming: boolean) {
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

function WorkspaceActions({
  form,
  save,
  actions,
  patientId,
  reportId,
}: Pick<Props, "patientId"> & {
  form: WorkspaceForm;
  save: ReturnType<typeof useWorkspaceSave>;
  actions: ReturnType<typeof workspaceActions>;
  reportId: string;
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState(false);
  const { dirty, resultsDirty, missing, conflict, resultSave, readOnly } = form;
  const { saveDraft, canSave, saving, saveFailed } = save;
  const ready = actions.canPreview && !saving;
  const showSaveError = saveFailed && dirty;
  const { filesLoading, retryFiles } = form;
  return (
    <>
      {filesLoading && (
        <p role="status" className="px-4 py-2 text-sm text-muted-foreground">
          {t("loading")}
        </p>
      )}
      {retryFiles && (
        <div
          role="alert"
          className="flex items-center gap-2 px-4 py-2 text-sm text-destructive"
        >
          <p>{t("report_image.check_files")}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => retryFiles()}
          >
            {t("try_again")}
          </Button>
        </div>
      )}
      {!conflict && (showSaveError || missing) && (
        <p role="alert" className="px-4 py-2 text-sm text-destructive">
          {showSaveError
            ? t("report_image.save_error")
            : t("report_image.images_pending")}
        </p>
      )}
      <footer className="flex flex-wrap items-center gap-2 border-t px-3 py-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto"
          disabled={!ready}
          onClick={() => setPreview(true)}
        >
          <FileText className="size-4" />
          {t("report_image.preview_panel")}
        </Button>
        {!readOnly && (
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={resultsDirty ? !actions.canSaveResults : !canSave}
            onClick={resultsDirty ? resultSave.handleSubmit : saveDraft}
          >
            {resultsDirty ? t("save_results") : t("report_image.save_panel")}
          </Button>
        )}
      </footer>
      {preview && ready && (
        <WorkspacePreview
          reportId={reportId}
          patientId={patientId}
          onBack={() => setPreview(false)}
        />
      )}
    </>
  );
}

function WorkspaceHeader({
  status,
  saving,
  dirty,
  readOnly,
}: {
  status: string;
  saving: boolean;
  dirty: boolean;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  return (
    <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
      <div className="flex items-center gap-2">
        <NotebookPen className="size-4 text-primary-700" />
        <h2 className="text-base font-semibold">{t("report_image.report")}</h2>
        <span className="rounded bg-muted px-2 py-0.5 text-xs capitalize">
          {t(status)}
        </span>
      </div>
      <span
        role="status"
        className="flex items-center gap-1 text-xs text-muted-foreground"
      >
        {readOnly ? (
          t("report_image.read_only")
        ) : saving ? (
          <>
            <LoaderCircle className="size-3 animate-spin" />
            {t("report_image.saving_panel")}
          </>
        ) : dirty ? (
          t("report_image.unsaved_panel")
        ) : (
          <>
            <Check className="size-4" />
            {t("report_image.saved_panel")}
          </>
        )}
      </span>
    </header>
  );
}

function WorkspacePreview({
  reportId,
  patientId,
  onBack,
}: {
  reportId: string;
  patientId: string;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="region"
      aria-label={t("report_image.preview_panel")}
      className="absolute inset-0 z-50 flex flex-col overflow-hidden bg-soft-background"
    >
      <div className="flex shrink-0 items-center justify-between border-b bg-background px-5 py-2">
        <h2 className="font-semibold">{t("report_image.preview_panel")}</h2>
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          <X className="size-4" />
          {t("report_image.back")}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-6">
        <Suspense fallback={t("report_image.loading")}>
          <Preview
            patientId={patientId}
            diagnosticReportIds={[reportId]}
            embedded
          />
        </Suspense>
      </div>
    </div>
  );
}

function useWorkspaceSave({
  report,
  reportId,
  draft,
  text,
  patientId,
  facilityId,
  serviceRequestId,
  enabled,
}: Pick<Props, "patientId" | "facilityId" | "serviceRequestId"> & {
  report?: DiagnosticReportRead;
  reportId: string;
  draft: ReturnType<typeof useDiagnosticReportDraft>;
  text: string;
  enabled: boolean;
}) {
  const client = useQueryClient();
  const mutationKey = ["report-save", reportId];
  const saving = useIsMutating({ mutationKey }) > 0;
  const updateReport = mutate(diagnosticReportApi.updateDiagnosticReport, {
    pathParams: { patient_external_id: patientId, external_id: reportId },
  });
  function acknowledge(saved: DiagnosticReportRead) {
    draft.saved(reportId, saved.conclusion ?? "", saved.modified_date);
    client.setQueryData(["diagnosticReport", reportId], saved);
    void client.invalidateQueries({
      queryKey: ["serviceRequest", facilityId, serviceRequestId],
    });
  }
  const save = useMutation({
    mutationKey,
    mutationFn: async (payload: DiagnosticReportUpdate) => {
      const queue = draft.startTextSave();
      try {
        // Keep one mutation lock, even across repeated switches. Each PUT
        // uses the revision returned by the preceding successful write.
        let request = payload;
        while (true) {
          const saved = await updateReport(request);
          const next = queue.take();
          if (
            next === undefined ||
            next === request.conclusion ||
            next === (saved.conclusion ?? "") ||
            saved.status !== DiagnosticReportStatus.preliminary
          )
            return saved;
          acknowledge(saved);
          request = {
            ...request,
            category: saved.category,
            code: saved.code,
            note: saved.note,
            conclusion: next,
            expected_modified_date: saved.modified_date,
          };
        }
      } finally {
        queue.finish();
      }
    },
    retry: false,
    onSuccess: acknowledge,
    onError: () => {
      // Refetch even if the panel has closed. Only a successful refresh can
      // confirm that an undo made during the failed write is already saved.
      const queryKey = ["diagnosticReport", reportId];
      void client
        .invalidateQueries({ queryKey, exact: true, refetchType: "all" })
        .then(() => {
          const state = client.getQueryState<DiagnosticReportRead>(queryKey);
          if (
            state?.data &&
            state.status === "success" &&
            !state.isInvalidated &&
            state.fetchStatus === "idle" &&
            !client.isMutating({ mutationKey })
          ) {
            draft.clearMatchingText(reportId, state.data.conclusion ?? "");
          }
        });
    },
  });
  const { mutate: submit, isPending, isError: saveFailed } = save;
  const canSave =
    !!report &&
    enabled &&
    text !== (report.conclusion ?? "") &&
    !saving &&
    !isPending;
  const saveDraft = () => {
    if (!canSave || client.isMutating({ mutationKey })) return;
    submit({
      id: reportId,
      status: DiagnosticReportStatus.preliminary,
      category: report.category,
      code: report.code,
      note: report.note,
      conclusion: text,
      expected_modified_date: draft.base ?? report.modified_date,
    });
  };
  const autosave = canSave && draft.editedInWorkspace && !saveFailed;
  const flushText = useEffectEvent((leaving = false) => {
    if (
      leaving &&
      (saving || isPending) &&
      enabled &&
      draft.editedInWorkspace
    ) {
      draft.queueText(text);
    } else if (autosave) saveDraft();
  });
  useEffect(() => {
    if (!autosave) return;
    const timer = window.setTimeout(() => flushText(), 1700);
    return () => window.clearTimeout(timer);
  }, [autosave, text]);
  // Closing the panel or switching reports unmounts the keyed editor.
  // Check the latest eligibility here so results always require Save Results.
  useEffect(() => {
    return () => flushText(true);
  }, []);

  return { saveDraft, canSave, saving: saving || isPending, saveFailed };
}
