import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import { CardListSkeleton } from "@/components/Common/SkeletonLoading";
import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";

import { useInfiniteList } from "@/hooks/useInfiniteList";
import { cn } from "@/lib/utils";
import { DiagnosticReportDetailCard } from "@/pages/Encounters/DiagnosticReportDetailCard";
import { DiagnosticReportTrendTable } from "@/pages/Encounters/DiagnosticReportTrendTable";
import {
  DiagnosticReportTest,
  isReportOfTest,
  testLabel,
  testQueryParams,
} from "@/pages/Encounters/useDiagnosticReportTests";
import {
  DIAGNOSTIC_REPORT_STATUS_COLORS,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import query from "@/Utils/request/query";
import { formatDateTime } from "@/Utils/utils";

interface DiagnosticReportTestSheetProps {
  test?: DiagnosticReportTest;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  encounterId?: string;
  facilityId?: string;
  status?: DiagnosticReportStatus;
}

/** One test: its results over time, or its only report. */
export function DiagnosticReportTestSheet({
  test,
  onOpenChange,
  ...props
}: DiagnosticReportTestSheetProps) {
  const { t } = useTranslation();

  return (
    <Sheet open={!!test} onOpenChange={onOpenChange}>
      <SheetContent size="lg" className="overflow-hidden">
        {test && (
          <>
            <SheetHeader>
              <SheetTitle>{testLabel(test.code)}</SheetTitle>
              <SheetDescription>
                {t("diagnostic_report_test_sheet_description")}
              </SheetDescription>
            </SheetHeader>
            <SheetBody>
              <TestRuns key={test.key} test={test} {...props} />
            </SheetBody>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

const RUNS_PAGE_SIZE = 10;

function TestRuns({
  test,
  patientId,
  encounterId,
  facilityId,
  status,
}: Omit<DiagnosticReportTestSheetProps, "onOpenChange"> & {
  test: DiagnosticReportTest;
}) {
  const { t } = useTranslation();
  // None picked: the results over time, if there is more than one report
  const [selectedId, setSelectedId] = useState<string>();

  const {
    data,
    isLoading,
    isError,
    isFetching,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    refetch,
  } = useInfiniteList({
    queryKey: [
      "infinite-diagnosticReports",
      patientId,
      encounterId,
      test.key,
      status,
    ],
    ...query.infinite(diagnosticReportApi.listDiagnosticReports, {
      pathParams: { patient_external_id: patientId },
      queryParams: {
        encounter: encounterId,
        status,
        ordering: "-created_date",
        ...testQueryParams(test.code),
      },
      pageSize: RUNS_PAGE_SIZE,
      silent: true,
    }),
  });

  // The server may predate the code filter and send every report
  const runs = (data?.results ?? []).filter(
    (report, index, all) =>
      isReportOfTest(report, test.code) &&
      all.findIndex(({ id }) => id === report.id) === index,
  );
  // Without the code filter, the first pages may hold none of the test's runs
  const needsMore = runs.length === 0 && !!hasNextPage;
  useEffect(() => {
    if (needsMore && !isFetchingNextPage) fetchNextPage();
  }, [needsMore, isFetchingNextPage, fetchNextPage]);
  const isRepeated =
    runs.length > 1 || (test.count !== 1 && (isLoading || needsMore));
  const showTable = !selectedId && isRepeated;
  const selected = showTable
    ? undefined
    : (runs.find(({ id }) => id === selectedId) ?? runs[0] ?? test.latest);

  if (isError) {
    return <ClinicalListError isFetching={isFetching} onRetry={refetch} />;
  }

  // Each report is a column, whose date opens it
  if (showTable) {
    return (
      <DiagnosticReportTrendTable
        runs={runs}
        patientId={patientId}
        encounterId={encounterId}
        onOpenRun={setSelectedId}
        showObservationHistory
        hasMore={!!hasNextPage}
        isLoadingMore={isFetchingNextPage}
        onLoadMore={() => fetchNextPage()}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {runs.length > 1 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2 h-7 px-2 text-muted-foreground"
            onClick={() => setSelectedId(undefined)}
          >
            <ArrowLeft aria-hidden="true" />
            {t("diagnostic_report_results_over_time")}
          </Button>
        ) : (
          <h3 className="text-sm font-semibold text-muted-foreground">
            {t("diagnostic_report_runs")}
          </h3>
        )}
        {isLoading || needsMore ? (
          <CardListSkeleton count={1} />
        ) : (
          <ul
            className="flex flex-wrap gap-2"
            aria-label={t("diagnostic_report_runs")}
          >
            {runs.map((run, index) => {
              const isSelected = run.id === selected?.id;
              return (
                <li key={run.id}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedId(run.id)}
                    className={cn(
                      "h-auto gap-2 py-1.5",
                      isSelected &&
                        "border-primary-600 bg-primary-50 hover:bg-primary-50",
                    )}
                  >
                    <time dateTime={run.created_date}>
                      {formatDateTime(run.created_date)}
                    </time>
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
                  </Button>
                </li>
              );
            })}
            {hasNextPage && (
              <li>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isFetchingNextPage}
                  onClick={() => fetchNextPage()}
                >
                  {t("diagnostic_report_earlier_runs")}
                </Button>
              </li>
            )}
          </ul>
        )}
      </div>
      {selected && (
        <DiagnosticReportDetailCard
          key={selected.id}
          reportId={selected.id}
          patientId={patientId}
          facilityId={facilityId}
          encounterId={encounterId}
          embedded
          showObservationHistory
        />
      )}
    </div>
  );
}
