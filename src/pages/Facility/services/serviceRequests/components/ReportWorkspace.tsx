import { useEffect, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/ui/empty-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import { formatDateTime } from "@/Utils/utils";

import { DiagnosticReportForm } from "./DiagnosticReportForm";
import type { ReportWorkspaceProps } from "./diagnosticReportFormTypes";
import { ReportWorkspaceEditor } from "./ReportWorkspaceEditor";
import { ReportWorkspaceSheet } from "./ReportWorkspaceSheet";

interface WorkspaceProps extends ReportWorkspaceProps {
  patientName: string;
  title: string;
}

interface WorkspaceContentProps extends ReportWorkspaceProps {
  flush: RefObject<(() => void) | null>;
}

export function ReportWorkspace({
  patientName,
  title,
  ...props
}: WorkspaceProps) {
  const flush = useRef<(() => void) | null>(null);
  const content = <WorkspaceContent {...props} flush={flush} />;
  const trigger = props.controls.sheetTrigger;
  if (!trigger) return content;
  return (
    <ReportWorkspaceSheet
      patientName={patientName}
      title={title}
      trigger={trigger}
      onClose={() => flush.current?.()}
    >
      {content}
    </ReportWorkspaceSheet>
  );
}

function WorkspaceContent({ flush, ...props }: WorkspaceContentProps) {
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
          <EmptyState
            title={t("report_panel_no_report")}
            className="shadow-none"
          />
        ) : (
          <DiagnosticReportForm {...props} />
        )}
      </div>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      {(diagnosticReports.length > 1 || !selected) && (
        <div className="p-3">
          <Select
            value={selected?.id ?? ""}
            onValueChange={(id) => {
              if (id && id !== selected?.id) {
                flush.current?.();
                selectReport(id);
              }
            }}
          >
            <SelectTrigger
              aria-label={t("report_panel_select_report")}
              className="w-full"
            >
              <SelectValue placeholder={t("report_panel_select_report")} />
            </SelectTrigger>
            <SelectContent>
              {diagnosticReports.map((report) => (
                <SelectItem key={report.id} value={report.id}>
                  {[
                    report.code?.display ?? report.service_request?.title,
                    t(report.status),
                    formatDateTime(report.created_date, "D MMM YYYY, h:mm A"),
                  ].join(" · ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {selected && (
        <ReportWorkspaceEditor
          key={selected.id}
          ref={flush}
          {...props}
          summary={selected}
        />
      )}
    </div>
  );
}
