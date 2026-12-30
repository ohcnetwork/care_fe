import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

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

import { DiagnosticReportDetailCard } from "@/pages/Encounters/DiagnosticReportDetailCard";
import { DiagnosticReportTrendTable } from "@/pages/Encounters/DiagnosticReportTrendTable";
import { useDiagnosticReportList } from "@/pages/Encounters/useDiagnosticReportList";
import {
  DiagnosticReportTest,
  TestCode,
  testLabel,
} from "@/pages/Encounters/useDiagnosticReportTests";
import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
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
              <SheetTitle>
                {testLabel(test) ?? t("diagnostic_report", { count: 1 })}
              </SheetTitle>
              <SheetDescription>
                {test.latest &&
                  t("diagnostic_report_latest_on", {
                    date: formatDateTime(
                      test.latest.created_date,
                      "D MMM YYYY, h:mm A",
                    ),
                  })}
              </SheetDescription>
            </SheetHeader>
            <SheetBody>
              {test.code ? (
                <TestRuns
                  key={test.key}
                  test={test}
                  code={test.code}
                  {...props}
                />
              ) : (
                test.latest && (
                  <DiagnosticReportDetailCard
                    reportId={test.latest.id}
                    patientId={props.patientId}
                    facilityId={props.facilityId}
                    encounterId={props.encounterId}
                    embedded
                    showObservationHistory
                  />
                )
              )}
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
  code,
  patientId,
  encounterId,
  facilityId,
  status,
}: Omit<DiagnosticReportTestSheetProps, "onOpenChange"> & {
  test: DiagnosticReportTest;
  code: TestCode;
}) {
  const { t } = useTranslation();
  // None picked: the results over time, if there is more than one report
  const [selectedId, setSelectedId] = useState<string>();
  const list = useDiagnosticReportList({
    patientId,
    encounterId,
    status,
    code,
    pageSize: RUNS_PAGE_SIZE,
    silent: true,
  });
  const { reports } = list;

  if (list.isError) {
    return (
      <ClinicalListError isFetching={list.isFetching} onRetry={list.retry} />
    );
  }
  if (list.isLoading) return <CardListSkeleton count={2} />;

  // Each report is a column, whose date opens it
  if (!selectedId && (reports.length > 1 || list.isFilling)) {
    return (
      <DiagnosticReportTrendTable
        runs={reports}
        patientId={patientId}
        encounterId={encounterId}
        onOpenRun={setSelectedId}
        showObservationHistory
        hasMore={list.hasNextPage}
        isLoadingMore={list.isFetchingNextPage}
        isLoadMoreError={list.isLoadMoreError}
        onLoadMore={list.loadMore}
      />
    );
  }

  const selected =
    reports.find(({ id }) => id === selectedId) ?? reports[0] ?? test.latest;

  return (
    <div className="space-y-4">
      {/* The only report found so far may not be the only one there is */}
      {list.isLoadMoreError && (
        <ClinicalListError isFetching={list.isFetching} onRetry={list.retry} />
      )}
      {reports.length > 1 && (
        <div className="space-y-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSelectedId(undefined)}
          >
            <ArrowLeft aria-hidden="true" />
            {t("diagnostic_report_results_over_time")}
          </Button>
          <ul
            className="flex flex-wrap gap-2"
            aria-label={t("diagnostic_report_runs")}
          >
            {reports.map((run) => (
              <li key={run.id}>
                <Button
                  type="button"
                  variant={run.id === selected?.id ? "secondary" : "outline"}
                  size="sm"
                  aria-pressed={run.id === selected?.id}
                  onClick={() => setSelectedId(run.id)}
                >
                  <time dateTime={run.created_date}>
                    {formatDateTime(run.created_date, "D MMM YYYY, h:mm A")}
                  </time>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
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
