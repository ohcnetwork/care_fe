import { CircleAlert, FileText } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import { ReportWorkspacePreview } from "./ReportWorkspacePreview";
import type {
  ReportWorkspaceActionState,
  ReportWorkspaceForm,
} from "./useReportWorkspaceForm";
import type { ReportWorkspaceSave } from "./useReportWorkspaceSave";

interface ReportWorkspaceActionsProps {
  form: ReportWorkspaceForm;
  save: ReportWorkspaceSave;
  actions: ReportWorkspaceActionState;
  patientId: string;
  reportId: string;
}

export function ReportWorkspaceActions({
  form,
  save,
  actions,
  patientId,
  reportId,
}: ReportWorkspaceActionsProps) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState(false);
  const { dirty, resultsDirty, missing, conflict, resultSave, readOnly } = form;
  const { saveDraft, canSave, saving, saveFailed } = save;
  const ready = actions.canPreview && !saving;
  const showSaveError = saveFailed && dirty;
  const { filesLoading, retryFiles } = form;
  return (
    <>
      <div className="space-y-2 px-3 py-2 empty:hidden">
        {filesLoading && (
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <Spinner />
            {t("loading")}
          </p>
        )}
        {retryFiles && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>{t("report_attachments_unverified")}</AlertTitle>
            <AlertAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => retryFiles()}
              >
                {t("try_again")}
              </Button>
            </AlertAction>
          </Alert>
        )}
        {!conflict && (showSaveError || missing) && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>
              {showSaveError
                ? t("report_panel_save_error")
                : t("report_panel_images_pending")}
            </AlertTitle>
          </Alert>
        )}
      </div>
      <footer className="flex flex-wrap items-center gap-2 border-t px-3 py-3">
        <Button
          type="button"
          variant="outline"
          className="ms-auto"
          disabled={!ready}
          onClick={() => setPreview(true)}
        >
          <FileText data-icon="inline-start" />
          {t("preview")}
        </Button>
        {!readOnly && (
          <Button
            type="button"
            disabled={resultsDirty ? !actions.canSaveResults : !canSave}
            onClick={resultsDirty ? resultSave.handleSubmit : saveDraft}
          >
            {resultsDirty ? t("save_results") : t("report_panel_save_draft")}
          </Button>
        )}
      </footer>
      {preview && ready && (
        <ReportWorkspacePreview
          reportId={reportId}
          patientId={patientId}
          onBack={() => setPreview(false)}
        />
      )}
    </>
  );
}
