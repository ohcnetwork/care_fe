import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Check, FileText, LoaderCircle, NotebookPen, X } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  isReportImage,
  ReportConclusion,
} from "@/components/Common/ReportImageFigure";
import { RichTextEditor } from "@/components/Common/RichTextEditor";
import { Button } from "@/components/ui/button";
import { DiagnosticReportResultsTable } from "@/pages/Facility/services/diagnosticReports/components/DiagnosticReportResultsTable";
import type { ReportPanelControls } from "@/pluginTypes";
import {
  DiagnosticReportStatus,
  type DiagnosticReportRead,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import { ObservationStatus } from "@/types/emr/observation/observation";
import { referencedReportImages } from "@/Utils/reportImage";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { DiagnosticReportForm } from "./DiagnosticReportForm";
import type { DiagnosticReportFormProps } from "./diagnosticReportFormTypes";
import { DiagnosticReportObservations } from "./DiagnosticReportObservations";
import { ReportSectionPicker } from "./ReportSectionPicker";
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
              {r.code?.display ?? r.service_request?.title} · {r.status} ·{" "}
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

function WorkspaceEditor({
  summary,
  observationDefinitions,
  onReportSaved,
  patientId,
  facilityId,
  serviceRequestId,
  controls,
  disableEdit,
}: Props & { summary: DiagnosticReportRead }) {
  const reportId = summary.id;
  const { t } = useTranslation();
  const client = useQueryClient();
  const [preview, setPreview] = useState(false);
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
  const { files } = useDiagnosticReportAttachments(reportId, true, readOnly);
  const text = readOnly ? (report?.conclusion ?? "") : draft.conclusion;
  const dirty = !!report && !readOnly && text !== (report.conclusion ?? "");
  // Present ordered results and any work already started in Results.
  const resultsDirty = !readOnly && draft.resultsDirty;
  const showResults =
    !readOnly && (observationDefinitions.length > 0 || resultsDirty);
  const results = (report?.observations ?? []).filter(
    (observation) => observation.status !== ObservationStatus.ENTERED_IN_ERROR,
  );
  const images = referencedReportImages(text);
  const missing =
    !files ||
    images.length !== (text.match(/care-report-image:/gi)?.length ?? 0) ||
    images.some(
      (id) =>
        !files.results.some((f) => f.id === id && isReportImage(f, reportId)),
    );
  // Autosave only edits made in this pane. A background refetch must never
  // rebase an outstanding edit on another writer's revision.
  const conflict =
    (dirty || resultsDirty) &&
    !!draft.base &&
    draft.base !== report?.modified_date;
  const mutationKey = ["report-save", reportId];
  const saving = useIsMutating({ mutationKey }) > 0;
  const save = useMutation({
    mutationKey,
    mutationFn: mutate(diagnosticReportApi.updateDiagnosticReport, {
      pathParams: { patient_external_id: patientId, external_id: reportId },
    }),
    retry: false,
    onSuccess: (saved: DiagnosticReportRead) => {
      draft.saved(reportId, saved.conclusion ?? "", saved.modified_date);
      client.setQueryData(["diagnosticReport", reportId], saved);
      void client.invalidateQueries({
        queryKey: ["serviceRequest", facilityId, serviceRequestId],
      });
    },
    onError: () =>
      void client.invalidateQueries({
        queryKey: ["diagnosticReport", reportId],
      }),
  });
  const { mutate: submit, isPending, isError: saveFailed } = save;
  const canSave =
    !!report &&
    dirty &&
    !resultsDirty &&
    !missing &&
    !conflict &&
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
      expected_modified_date: draft?.base ?? report.modified_date,
    });
  };
  useEffect(() => {
    if (!canSave || !draft.editedInWorkspace || saveFailed) return;
    const timer = window.setTimeout(saveDraft, 1700);
    return () => window.clearTimeout(timer);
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
  const ready =
    !dirty &&
    !resultsDirty &&
    !missing &&
    !saving &&
    !isPending &&
    !controls.incoming;
  return (
    <>
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <NotebookPen className="size-4 text-primary-700" />
          <h2 className="text-base font-semibold">
            {t("report_image.report")}
          </h2>
          <span className="rounded bg-muted px-2 py-0.5 text-xs capitalize">
            {report.status}
          </span>
        </div>
        <span
          role="status"
          className="flex items-center gap-1 text-xs text-muted-foreground"
        >
          {readOnly ? (
            t("report_image.read_only")
          ) : saving || isPending ? (
            <>
              <LoaderCircle className="size-3 animate-spin" />
              {t("report_image.saving_panel")}
            </>
          ) : dirty || resultsDirty ? (
            t("report_image.unsaved_panel")
          ) : (
            <>
              <Check className="size-4" />
              {t("report_image.saved_panel")}
            </>
          )}
        </span>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
        {report.service_request?.note && (
          <p className="whitespace-pre-wrap rounded-md bg-muted p-2 text-sm">
            {report.service_request.note}
          </p>
        )}
        {showResults ? (
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold">{t("observations")}</h3>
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
        ) : (
          results.length > 0 && (
            <DiagnosticReportResultsTable observations={results} />
          )
        )}
        {readOnly ? (
          <ReportConclusion
            reportId={reportId}
            content={text}
            sources={sourceProps}
          />
        ) : (
          <>
            {!text.trim() && !conflict && (
              <ReportSectionPicker onApply={edit} />
            )}
            <RichTextEditor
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
            {!files?.results.length && (
              <p className="text-xs text-muted-foreground">
                {t("report_image.format_help")}
              </p>
            )}
          </>
        )}
      </div>
      {(saveFailed || conflict || missing) && (
        <p role="alert" className="px-4 py-2 text-sm text-destructive">
          {conflict
            ? t("report_image.conflict")
            : saveFailed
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
            disabled={
              resultsDirty
                ? resultSave.isReadOnly ||
                  missing ||
                  conflict ||
                  !!controls.incoming
                : !canSave
            }
            onClick={resultsDirty ? resultSave.handleSubmit : saveDraft}
          >
            {resultsDirty ? t("save_results") : t("report_image.save_panel")}
          </Button>
        )}
      </footer>
      {preview && (
        <div
          role="region"
          aria-label={t("report_image.preview_panel")}
          className="absolute inset-0 z-50 flex flex-col overflow-hidden bg-soft-background"
        >
          <div className="flex shrink-0 items-center justify-between border-b bg-background px-5 py-2">
            <h2 className="font-semibold">{t("report_image.preview_panel")}</h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPreview(false)}
            >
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
      )}
    </>
  );
}
