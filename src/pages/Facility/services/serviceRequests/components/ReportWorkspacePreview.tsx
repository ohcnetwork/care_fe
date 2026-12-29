import { ArrowLeft, FileText } from "lucide-react";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

const DiagnosticReportPrint = lazy(
  () =>
    import("@/pages/Facility/services/diagnosticReports/DiagnosticReportPrint"),
);

interface ReportWorkspacePreviewProps {
  reportId: string;
  patientId: string;
  disabled: boolean;
}

export function ReportWorkspacePreview({
  reportId,
  patientId,
  disabled,
}: ReportWorkspacePreviewProps) {
  const { t } = useTranslation();
  return (
    <Dialog>
      <DialogTrigger
        disabled={disabled}
        render={<Button type="button" variant="outline" className="ms-auto" />}
      >
        <FileText data-icon="inline-start" />
        {t("preview")}
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="flex h-[90dvh] flex-col gap-0 overflow-hidden bg-soft-background p-0 sm:max-w-5xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b bg-background px-5 py-2">
          <DialogTitle>{t("preview")}</DialogTitle>
          <DialogClose
            render={<Button type="button" variant="outline" size="sm" />}
          >
            <ArrowLeft data-icon="inline-start" />
            {t("report_panel_back")}
          </DialogClose>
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
      </DialogContent>
    </Dialog>
  );
}
