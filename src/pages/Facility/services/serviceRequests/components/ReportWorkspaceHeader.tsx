import { Check, NotebookPen } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";

import {
  DIAGNOSTIC_REPORT_STATUS_COLORS,
  type DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";

interface ReportWorkspaceHeaderProps {
  status: DiagnosticReportStatus;
  saving: boolean;
  dirty: boolean;
  readOnly: boolean;
}

export function ReportWorkspaceHeader({
  status,
  saving,
  dirty,
  readOnly,
}: ReportWorkspaceHeaderProps) {
  const { t } = useTranslation();
  return (
    <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
      <div className="flex items-center gap-2">
        <NotebookPen className="size-4 text-primary" />
        <h2 className="text-base font-semibold">{t("report")}</h2>
        <Badge variant={DIAGNOSTIC_REPORT_STATUS_COLORS[status]}>
          {t(status)}
        </Badge>
      </div>
      <span
        role="status"
        className="flex items-center gap-1 text-xs text-muted-foreground"
      >
        {readOnly ? (
          t("read_only")
        ) : saving ? (
          <>
            <Spinner className="size-3" />
            {t("saving")}
          </>
        ) : dirty ? (
          t("report_panel_unsaved_changes")
        ) : (
          <>
            <Check className="size-4" />
            {t("saved")}
          </>
        )}
      </span>
    </header>
  );
}
