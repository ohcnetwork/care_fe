import { useQueries } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";
import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { ObservationDetailSheet } from "@/components/Common/Charts/ObservationDetailSheet";
import { CardListSkeleton } from "@/components/Common/SkeletonLoading";
import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";

import { renderReferenceRange } from "@/pages/Facility/services/diagnosticReports/components/DiagnosticReportResultsTable";
import { Code } from "@/types/base/code/code";
import { Interpretation } from "@/types/base/qualifiedRange/qualifiedRange";
import {
  DIAGNOSTIC_REPORT_STATUS_COLORS,
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import {
  ObservationRead,
  ObservationStatus,
  QuestionnaireSubmitResultValue,
} from "@/types/emr/observation/observation";
import query from "@/Utils/request/query";
import { formatDateTime } from "@/Utils/utils";

interface TrendCell {
  value: QuestionnaireSubmitResultValue;
  interpretation?: Interpretation;
}

interface TrendRow {
  key: string;
  title: string;
  /** Opens the result's history chart; panels' components have none. */
  code?: Code | null;
  unit?: string;
  referenceRange: ReactNode;
  /** A panel's name, heading the rows of its components. */
  isPanel?: boolean;
  nested?: boolean;
  cells: Map<string, TrendCell>;
}

function codeKey(code?: Code | null) {
  return code?.code ? `${code.system ?? ""}|${code.code}` : undefined;
}

function unitOf(value?: QuestionnaireSubmitResultValue) {
  return value?.unit?.code || value?.unit?.display || undefined;
}

/**
 * One row per result, in the order of the newest report. A result that only
 * an earlier report has comes after them, or after its panel's other rows.
 */
function buildRows(
  reports: { runId: string; observations: ObservationRead[] }[],
  fallbackTitle: string,
) {
  const rows: TrendRow[] = [];
  const byKey = new Map<string, TrendRow>();

  const upsert = (row: Omit<TrendRow, "cells">, after?: string) => {
    const existing = byKey.get(row.key);
    if (existing) return existing;
    const created = { ...row, cells: new Map<string, TrendCell>() };
    byKey.set(row.key, created);
    let lastOfGroup = -1;
    if (after) {
      rows.forEach(({ key }, index) => {
        if (key === after || key.startsWith(`${after}/`)) lastOfGroup = index;
      });
    }
    if (lastOfGroup >= 0) rows.splice(lastOfGroup + 1, 0, created);
    else rows.push(created);
    return created;
  };

  for (const { runId, observations } of reports) {
    for (const observation of observations) {
      if (observation.status === ObservationStatus.ENTERED_IN_ERROR) continue;
      const definition = observation.observation_definition;
      const title =
        definition?.title || observation.main_code?.display || fallbackTitle;
      const key =
        codeKey(observation.main_code) ?? definition?.id ?? `title:${title}`;

      if (!observation.component?.length) {
        const row = upsert({
          key,
          title,
          code: observation.main_code,
          unit: unitOf(observation.value),
          referenceRange: renderReferenceRange(
            observation.reference_range,
            definition?.qualified_ranges,
          ),
        });
        if (!row.cells.has(runId)) {
          row.cells.set(runId, {
            value: observation.value,
            interpretation: observation.interpretation,
          });
        }
        continue;
      }

      upsert({
        key,
        title,
        code: observation.main_code,
        referenceRange: null,
        isPanel: true,
      });
      observation.component.forEach((component, index) => {
        const row = upsert(
          {
            key: `${key}/${codeKey(component.code) ?? index}`,
            title: component.code?.display || fallbackTitle,
            unit: unitOf(component.value),
            referenceRange: renderReferenceRange(
              component.reference_range,
              definition?.component?.find(
                (c) => c.code?.code === component.code?.code,
              )?.qualified_ranges,
            ),
            nested: true,
          },
          key,
        );
        if (!row.cells.has(runId)) {
          row.cells.set(runId, {
            value: component.value,
            interpretation: component.interpretation,
          });
        }
      });
    }
  }

  return rows;
}

interface DiagnosticReportTrendTableProps {
  /** One test's reports, newest first. */
  runs: DiagnosticReportRead[];
  patientId: string;
  encounterId?: string;
  onOpenRun?: (runId: string) => void;
  showObservationHistory?: boolean;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
}

const CELL = "px-3 py-2 align-top whitespace-normal";
const FIRST_COLUMN =
  "sticky left-0 z-10 w-44 min-w-44 bg-background sm:w-60 sm:min-w-60 border-r border-soft-border";

/** A test's results side by side, one column per report, newest first. */
export function DiagnosticReportTrendTable({
  runs,
  patientId,
  encounterId,
  onOpenRun,
  showObservationHistory = false,
  hasMore,
  isLoadingMore,
  onLoadMore,
}: DiagnosticReportTrendTableProps) {
  const { t } = useTranslation();

  // Same key as the report's own card, which can then open without a fetch
  const reportQueries = useQueries({
    queries: runs.map((run) => ({
      queryKey: ["diagnosticReport", run.id],
      queryFn: query(diagnosticReportApi.retrieveDiagnosticReport, {
        pathParams: { patient_external_id: patientId, external_id: run.id },
        silent: true,
      }),
    })),
  });

  const loaded = runs.flatMap((run, index) => {
    const report = reportQueries[index]?.data;
    return report ? [{ runId: run.id, observations: report.observations }] : [];
  });
  const rows = buildRows(loaded, t("observation"));

  if (reportQueries.length > 0 && reportQueries.every((q) => q.isError)) {
    return (
      <ClinicalListError
        isFetching={reportQueries.some((q) => q.isFetching)}
        onRetry={() => reportQueries.forEach((q) => q.refetch())}
      />
    );
  }
  if (loaded.length === 0) {
    return <CardListSkeleton count={2} />;
  }

  const loadingAny = reportQueries.some((q) => q.isLoading);
  if (rows.length === 0 && !loadingAny) {
    return (
      <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
        {t("no_observations_entered")}
      </p>
    );
  }

  const renderTitle = (row: TrendRow) =>
    row.code?.code && showObservationHistory ? (
      <ObservationDetailSheet
        codes={[row.code]}
        title={row.title}
        patientId={patientId}
        encounterId={encounterId}
        trigger={
          <Button
            variant="link"
            className="h-auto justify-start p-0 text-left font-medium tracking-normal whitespace-normal"
          >
            {row.title}
          </Button>
        }
      />
    ) : (
      <span className={cn(!row.nested && "font-medium")}>{row.title}</span>
    );

  const renderCell = (row: TrendRow, runId: string, index: number) => {
    const cell = row.cells.get(runId);
    if (!cell) {
      return reportQueries[index]?.isLoading ? (
        <Skeleton className="h-4 w-12" />
      ) : (
        <>
          <span aria-hidden="true" className="text-muted-foreground">
            –
          </span>
          <span className="sr-only">{t("no_results")}</span>
        </>
      );
    }
    const highlight = cell.interpretation?.highlight ?? false;
    const label =
      cell.interpretation?.code?.display || cell.interpretation?.display;
    const unit = unitOf(cell.value);
    const value = cell.value.value ?? cell.value.coding?.display;
    return (
      <span className={cn("block", highlight && "font-semibold")}>
        {value ?? "–"}
        {unit && unit !== row.unit && (
          <span className="ml-1 text-soft-foreground">{unit}</span>
        )}
        {highlight && label && <span className="block text-xs">{label}</span>}
      </span>
    );
  };

  return (
    <div className="space-y-2">
      <Table
        className="w-max min-w-full table-auto"
        aria-label={t("diagnostic_report_results_over_time")}
      >
        <TableHeader>
          <TableRow className="border-soft-border hover:bg-transparent">
            <TableHead
              className={cn(
                FIRST_COLUMN,
                "h-auto px-3 py-2 align-bottom text-sm font-normal text-soft-foreground",
              )}
            >
              {t("test")}
            </TableHead>
            {runs.map((run, index) => {
              const date = (
                <time dateTime={run.created_date} className="block">
                  <span className="block">
                    {formatDateTime(run.created_date, "DD MMM YYYY")}
                  </span>
                  <span className="block text-xs text-soft-foreground">
                    {formatDateTime(run.created_date, "hh:mm A")}
                  </span>
                </time>
              );
              return (
                <TableHead
                  key={run.id}
                  scope="col"
                  className="h-auto min-w-28 px-3 py-2 align-bottom text-sm font-normal"
                >
                  <div className="flex flex-col items-start gap-1">
                    {index === 0 && (
                      <Badge variant="secondary" size="xs">
                        {t("latest")}
                      </Badge>
                    )}
                    {run.status !== DiagnosticReportStatus.final && (
                      <Badge
                        variant={DIAGNOSTIC_REPORT_STATUS_COLORS[run.status]}
                        size="xs"
                      >
                        {t(run.status)}
                      </Badge>
                    )}
                    {onOpenRun ? (
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto p-0 text-left font-medium tracking-normal"
                        title={t("view_report")}
                        onClick={() => onOpenRun(run.id)}
                      >
                        {date}
                      </Button>
                    ) : (
                      date
                    )}
                    {reportQueries[index]?.isError && (
                      <span className="flex items-center gap-1 text-xs text-destructive">
                        <AlertCircle aria-hidden="true" className="size-3" />
                        {t("clinical_load_error")}
                      </span>
                    )}
                  </div>
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.key}
              className={cn(
                "border-soft-border",
                row.isPanel && "border-b-0 hover:bg-transparent",
              )}
            >
              <TableHead
                scope="row"
                className={cn(
                  FIRST_COLUMN,
                  CELL,
                  "h-auto font-normal text-foreground",
                  row.nested && "pl-6",
                )}
              >
                {renderTitle(row)}
                {!row.isPanel && (row.unit || row.referenceRange) && (
                  <div className="mt-0.5 text-xs text-soft-foreground">
                    {row.unit && <span className="block">{row.unit}</span>}
                    {row.referenceRange}
                  </div>
                )}
              </TableHead>
              {runs.map((run, index) => (
                <TableCell key={run.id} className={CELL}>
                  {!row.isPanel && renderCell(row, run.id, index)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {hasMore && onLoadMore && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isLoadingMore}
          onClick={onLoadMore}
        >
          {t("diagnostic_report_earlier_runs")}
        </Button>
      )}
    </div>
  );
}
