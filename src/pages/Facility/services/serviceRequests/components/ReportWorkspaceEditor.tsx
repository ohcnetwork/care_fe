import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { ReportConclusion } from "@/components/Common/ReportConclusion";
import { RichTextEditor } from "@/components/Common/RichTextEditor";

import type { ReportWorkspaceEditorProps } from "./diagnosticReportFormTypes";
import { StudyReview } from "./ReportAssistant";
import { ReportWorkspaceActions } from "./ReportWorkspaceActions";
import { ReportWorkspaceHeader } from "./ReportWorkspaceHeader";
import { ReportWorkspaceObservations } from "./ReportWorkspaceObservations";
import {
  reportWorkspaceActions,
  useReportWorkspaceForm,
} from "./useReportWorkspaceForm";
import { useReportWorkspaceSave } from "./useReportWorkspaceSave";

export function ReportWorkspaceEditor(props: ReportWorkspaceEditorProps) {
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
  const form = useReportWorkspaceForm(props);
  const { report, isError, refetch, readOnly, draft, files, text } = form;
  const actions = reportWorkspaceActions(
    form,
    controls.incoming?.reportId === reportId,
  );
  const save = useReportWorkspaceSave({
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
    if (readOnly || form.savingResults || !report) return;
    // Retry a failed autosave on a fresh edit, never in a loop.
    if (save.saveFailed) save.reset();
    draft.setConclusion(value);
  }
  if (isError)
    return (
      <div className="p-4">
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>{t("could_not_load_report")}</AlertTitle>
          <AlertAction>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
            >
              {t("try_again")}
            </Button>
          </AlertAction>
        </Alert>
      </div>
    );
  if (!report)
    return (
      <div
        role="status"
        aria-label={t("report_panel_loading")}
        className="space-y-3 p-4"
      >
        <Skeleton className="h-6 w-1/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  const sourceProps = {
    sourceIds: controls.sourceIds,
    openSource: controls.openSource,
  };
  return (
    <>
      <ReportWorkspaceHeader
        status={report.status}
        saving={save.saving}
        dirty={actions.hasChanges}
        readOnly={readOnly}
      />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
        {report.service_request?.note && (
          <p className="whitespace-pre-wrap rounded-md bg-muted p-2 text-sm">
            {report.service_request.note}
          </p>
        )}
        <ReportWorkspaceObservations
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
            {controls.assistant?.analyze && (
              <StudyReview
                key={controls.assistant.id}
                assistant={controls.assistant}
                reportId={reportId}
                text={text}
                edit={edit}
              />
            )}
            <RichTextEditor
              reportAssistant={controls.assistant}
              label={t("report")}
              value={text}
              disabled={form.savingResults}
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
                {t("report_panel_upload_images_hint")}
              </p>
            )}
          </>
        )}
      </div>
      <ReportWorkspaceActions
        form={form}
        save={save}
        actions={actions}
        patientId={patientId}
        reportId={reportId}
      />
    </>
  );
}
