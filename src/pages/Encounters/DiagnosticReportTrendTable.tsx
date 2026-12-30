import { useQueries } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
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
import { PlotFlagChip } from "@/components/Plots/PlotFlagChip";
import { interpretationSeverity } from "@/components/Plots/referenceRange";

import {
  buildTrend,
  sharedRange,
  sharedUnit,
  TrendGroup,
  TrendRow,
  unitOf,
  valueOf,
} from "@/pages/Encounters/diagnosticReportTrend";
import {
  interpretationLabel,
  renderReferenceRange,
} from "@/pages/Facility/services/diagnosticReports/components/DiagnosticReportResultsTable";
import {
  DIAGNOSTIC_REPORT_STATUS_COLORS,
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import query from "@/Utils/request/query";
import { formatDateTime } from "@/Utils/utils";

interface DiagnosticReportTrendTableProps {
  /** One test's reports, newest first. */
  runs: DiagnosticReportRead[];
  patientId: string;
  encounterId?: string;
  onOpenRun: (runId: string) => void;
  showObservationHistory?: boolean;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  isLoadMoreError?: boolean;
  onLoadMore?: () => void;
}

const CELL = "px-3 py-2 align-top whitespace-normal";
const FIRST_COLUMN =
  "sticky start-0 z-10 w-36 min-w-36 border-e border-border sm:w-52 sm:min-w-52";
const ROW_HEAD = "h-auto bg-background text-foreground";

/** A test's results side by side, one column per report, newest first. */
export function DiagnosticReportTrendTable({
  runs,
  patientId,
  encounterId,
  onOpenRun,
  showObservationHistory = false,
  hasMore,
  isLoadingMore,
  isLoadMoreError,
  onLoadMore,
}: DiagnosticReportTrendTableProps) {
  const { t } = useTranslation();

  // Same key as the report's own card, which can then open without a fetch
  const reportQueries = useQueries({
    queries: runs.map(({ id }) => ({
      queryKey: ["diagnosticReport", id],
      queryFn: query(diagnosticReportApi.retrieveDiagnosticReport, {
        pathParams: { patient_external_id: patientId, external_id: id },
        silent: true,
      }),
    })),
  });

  if (reportQueries.every(({ isLoading }) => isLoading)) {
    return <CardListSkeleton count={2} />;
  }

  const groups = buildTrend(
    reportQueries.flatMap(({ data }) => (data ? [data] : [])),
  );
  // Some reports say it all in their conclusion, before or without results
  const hasConclusion = runs.some(({ conclusion }) => conclusion);
  const isSettledEmpty =
    !groups.length &&
    !hasConclusion &&
    reportQueries.every(({ isSuccess }) => isSuccess);

  const noValue = (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        –
      </span>
      <span className="sr-only">{t("no_results")}</span>
    </>
  );

  const renderCell = (row: TrendRow, runId: string, index: number) => {
    const { data, isLoading } = reportQueries[index];
    if (!data) {
      // Not "no results": the report may well have this one
      return isLoading ? (
        <Skeleton className="h-4 w-12" />
      ) : (
        <AlertCircle
          role="img"
          aria-label={t("diagnostic_report_load_error")}
          className="size-4 text-destructive"
        />
      );
    }
    const cell = row.cells.get(runId);
    const value = valueOf(cell?.value);
    if (!cell || value === undefined) return noValue;
    const flag = {
      ...interpretationSeverity(cell.interpretation),
      interpretation: cell.interpretation,
    };
    // Facilities may name an interpretation without a code or a highlight, so
    // "High" can come unflagged: only a coded normal is safe to leave out
    const label =
      flag.severity === "normal" &&
      cell.interpretation?.code?.code?.trim().toUpperCase() !== "N"
        ? interpretationLabel(cell.interpretation)
        : undefined;
    const unit = sharedUnit(row) ? undefined : unitOf(cell.value);
    const range = sharedRange(row)
      ? undefined
      : renderReferenceRange(cell.referenceRange, cell.qualifiedRanges);
    return (
      <div className="flex flex-col items-start gap-1">
        <span
          className={cn(
            "tabular-nums",
            flag.severity !== "normal" && "font-semibold",
          )}
        >
          {value}
          {unit && (
            <span className="ms-1 font-normal text-muted-foreground">
              {unit}
            </span>
          )}
        </span>
        <PlotFlagChip flag={flag} />
        {label && (
          <span className="text-xs text-muted-foreground">{label}</span>
        )}
        {range && <div className="text-xs text-muted-foreground">{range}</div>}
      </div>
    );
  };

  const renderDetails = (row: TrendRow) => {
    const unit = sharedUnit(row);
    const shared = sharedRange(row);
    const range = renderReferenceRange(
      shared?.referenceRange,
      shared?.qualifiedRanges,
    );
    return (
      (unit || range) && (
        <div className="mt-0.5 text-xs font-normal text-muted-foreground">
          {unit && <span className="block">{unit}</span>}
          {range}
        </div>
      )
    );
  };

  const renderGroup = (group: TrendGroup) => {
    const title = group.title ?? t("observation");
    // A panel's name only heads its components, unless a report also has a
    // value for the panel itself
    const isHeading = group.cells.size === 0;
    return (
      <Fragment key={group.key}>
        <TableRow className={cn(isHeading && "border-b-0")}>
          <TableHead
            scope="row"
            className={cn(FIRST_COLUMN, CELL, ROW_HEAD, isHeading && "pb-0.5")}
          >
            {group.code?.code && showObservationHistory ? (
              <ObservationDetailSheet
                codes={[group.code]}
                title={title}
                patientId={patientId}
                encounterId={encounterId}
                trigger={
                  <Button
                    variant="link"
                    className="h-auto justify-start p-0 text-left font-medium tracking-normal whitespace-normal"
                  >
                    {title}
                  </Button>
                }
              />
            ) : (
              title
            )}
            {!isHeading && renderDetails(group)}
          </TableHead>
          {runs.map(({ id }, index) => (
            <TableCell key={id} className={CELL}>
              {!isHeading && renderCell(group, id, index)}
            </TableCell>
          ))}
        </TableRow>
        {group.components.map((component) => (
          <TableRow key={component.key}>
            <TableHead
              scope="row"
              className={cn(FIRST_COLUMN, CELL, ROW_HEAD, "ps-6 font-normal")}
            >
              {component.title ?? t("observation")}
              {renderDetails(component)}
            </TableHead>
            {runs.map(({ id }, index) => (
              <TableCell key={id} className={CELL}>
                {renderCell(component, id, index)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </Fragment>
    );
  };

  return (
    <div className="space-y-2">
      <Table
        className="w-max min-w-full"
        aria-label={t("diagnostic_report_results_over_time")}
      >
        <TableHeader>
          <TableRow>
            <TableHead className={cn(FIRST_COLUMN, "px-3 py-2 align-bottom")}>
              {t("test")}
            </TableHead>
            {runs.map((run, index) => (
              <TableHead
                key={run.id}
                scope="col"
                className="h-auto min-w-28 px-3 py-2 align-bottom"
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
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto p-0 text-left font-medium tracking-normal"
                    title={t("view_report")}
                    onClick={() => onOpenRun(run.id)}
                  >
                    <time dateTime={run.created_date}>
                      <span className="block">
                        {formatDateTime(run.created_date, "D MMM YYYY")}
                      </span>
                      <span className="block text-xs font-normal">
                        {formatDateTime(run.created_date, "h:mm A")}
                      </span>
                    </time>
                  </Button>
                </div>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map(renderGroup)}
          {hasConclusion && (
            <TableRow>
              <TableHead
                scope="row"
                className={cn(FIRST_COLUMN, CELL, ROW_HEAD)}
              >
                {t("conclusion")}
              </TableHead>
              {runs.map(({ id, conclusion }) => (
                <TableCell key={id} className={CELL}>
                  {conclusion ? (
                    <Markdown
                      richText
                      content={conclusion}
                      className="prose-sm line-clamp-4 w-44 wrap-anywhere [&>:first-child]:mt-0 [&>:last-child]:mb-0"
                    />
                  ) : (
                    noValue
                  )}
                </TableCell>
              ))}
            </TableRow>
          )}
          {isSettledEmpty && (
            <TableRow>
              <TableCell
                colSpan={runs.length + 1}
                className={cn(CELL, "text-muted-foreground")}
              >
                {t("no_observations_entered")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {reportQueries.some(({ isError }) => isError) && (
        <ClinicalListError
          isFetching={reportQueries.some(({ isFetching }) => isFetching)}
          onRetry={() =>
            reportQueries.forEach(
              ({ isError, refetch }) => isError && refetch(),
            )
          }
        />
      )}
      {onLoadMore && isLoadMoreError ? (
        <ClinicalListError isFetching={!!isLoadingMore} onRetry={onLoadMore} />
      ) : (
        onLoadMore &&
        hasMore && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoadingMore}
            onClick={onLoadMore}
          >
            {t("diagnostic_report_earlier_runs")}
          </Button>
        )
      )}
    </div>
  );
}
