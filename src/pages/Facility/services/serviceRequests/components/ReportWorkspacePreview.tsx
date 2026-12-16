import { ArrowLeft } from "lucide-react";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const DiagnosticReportPrint = lazy(
  () =>
    import("@/pages/Facility/services/diagnosticReports/DiagnosticReportPrint"),
);

interface ReportWorkspacePreviewProps {
  reportId: string;
  patientId: string;
  onBack: () => void;
}

export function ReportWorkspacePreview({
  reportId,
  patientId,
  onBack,
}: ReportWorkspacePreviewProps) {
  const { t } = useTranslation();
  return (
    <div
      role="region"
      aria-label={t("preview")}
      className="absolute inset-0 z-50 flex flex-col overflow-hidden bg-soft-background"
    >
      <div className="flex shrink-0 items-center justify-between border-b bg-background px-5 py-2">
        <h2 className="font-semibold">{t("preview")}</h2>
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft data-icon="inline-start" />
          {t("report_panel_back")}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-6">
        <Suspense
          fallback={
            <Skeleton
              role="status"
              aria-label={t("report_panel_loading")}
              className="my-6 h-96 w-full"
            />
          }
        >
          <DiagnosticReportPrint
            patientId={patientId}
            diagnosticReportIds={[reportId]}
            embedded
          />
        </Suspense>
      </div>
    </div>
  );
}
