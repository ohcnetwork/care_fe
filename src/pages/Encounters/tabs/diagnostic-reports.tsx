import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Layers,
  Menu,
  Printer,
  Table2,
} from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import Autocomplete from "@/components/ui/autocomplete";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { EmptyState } from "@/components/ui/empty-state";
import { ScrollArea } from "@/components/ui/scroll-area";

import { CardListSkeleton } from "@/components/Common/SkeletonLoading";
import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";

import useBreakpoints from "@/hooks/useBreakpoints";
import { useScopedQueryParams } from "@/hooks/useScopedQueryParams";
import { navigate } from "@/lib/router/navigate";
import { diagnosticReportListSearch } from "@/lib/router/search/encounter";
import { cn } from "@/lib/utils";
import { DiagnosticReportDetailCard } from "@/pages/Encounters/DiagnosticReportDetailCard";
import { DiagnosticReportTrendTable } from "@/pages/Encounters/DiagnosticReportTrendTable";
import { useDiagnosticReportList } from "@/pages/Encounters/useDiagnosticReportList";
import {
  DiagnosticReportTest,
  parseTestToken,
  testLabel,
  testToken,
  useDiagnosticReportTests,
} from "@/pages/Encounters/useDiagnosticReportTests";
import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { buildEncounterUrl } from "@/pages/Encounters/utils/utils";
import activityDefinitionApi from "@/types/emr/activityDefinition/activityDefinitionApi";
import {
  DIAGNOSTIC_REPORT_STATUS_COLORS,
  DiagnosticReportRead,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import query from "@/Utils/request/query";
import { formatDateTime, relativeTime } from "@/Utils/utils";

/** The `test` search value that lists every report. */
const ALL_REPORTS = "all";

const CARD_CLASS =
  "h-auto min-w-0 flex-1 justify-start whitespace-normal p-3 text-left text-sm font-normal tracking-normal border border-border hover:border-primary-500 transition-colors rounded-md";
const ACTIVE_CARD_CLASS = "border-primary-600 bg-primary-50";

function reportTitle(report: DiagnosticReportRead, fallback: string) {
  return report.service_request?.title || fallback;
}

interface LeftCardProps {
  report: DiagnosticReportRead;
  isActive: boolean;
  onClick: () => void;
  /** In one test's list, the reports differ by date, so it leads. */
  dateFirst?: boolean;
}

function LeftCard({ report, isActive, onClick, dateFirst }: LeftCardProps) {
  const { t } = useTranslation();
  const title = reportTitle(report, t("diagnostic_report", { count: 1 }));

  return (
    <Button
      type="button"
      variant="ghost"
      aria-current={isActive ? "true" : undefined}
      onClick={onClick}
      className={cn(CARD_CLASS, isActive && ACTIVE_CARD_CLASS)}
    >
      <div className="flex w-full items-center justify-between">
        <div className="flex-1 min-w-0">
          <div className="font-medium pb-1 truncate">
            {dateFirst
              ? formatDateTime(report.created_date, "D MMM YYYY, h:mm A")
              : title}
          </div>
          {/* An order for several reports gives them all its title */}
          {!dateFirst &&
            report.code?.display &&
            report.code.display !== title && (
              <div className="text-xs text-muted-foreground truncate">
                {report.code.display}
              </div>
            )}
          <div className="text-xs text-muted-foreground truncate">
            {dateFirst ? title : formatDateTime(report.created_date)}
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <Badge
              variant={DIAGNOSTIC_REPORT_STATUS_COLORS[report.status]}
              className="text-xs"
            >
              {t(report.status)}
            </Badge>
            {!dateFirst && report.category?.display && (
              <span className="text-xs text-muted-foreground">
                {report.category.display}
              </span>
            )}
          </div>
        </div>
        {isActive && (
          <ArrowRight className="size-4 text-muted-foreground ml-2" />
        )}
      </div>
    </Button>
  );
}

interface TestCardProps {
  test: DiagnosticReportTest;
  isActive: boolean;
  onClick: () => void;
}

function TestCard({ test, isActive, onClick }: TestCardProps) {
  const { t } = useTranslation();
  const { latest } = test;

  return (
    <Button
      type="button"
      variant="ghost"
      aria-current={isActive ? "true" : undefined}
      onClick={onClick}
      className={cn(CARD_CLASS, isActive && ACTIVE_CARD_CLASS)}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="font-medium pb-1 [overflow-wrap:anywhere]">
            {testLabel(test) ?? t("diagnostic_report", { count: 1 })}
          </div>
          {latest && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <Badge
                variant={DIAGNOSTIC_REPORT_STATUS_COLORS[latest.status]}
                className="text-xs"
              >
                {t(latest.status)}
              </Badge>
              <time
                dateTime={latest.created_date}
                title={formatDateTime(
                  latest.created_date,
                  "D MMM YYYY, h:mm A",
                )}
              >
                {t("diagnostic_report_latest_on", {
                  date: relativeTime(latest.created_date),
                })}
              </time>
              {test.count !== undefined && test.count > 1 && (
                <span>
                  {t("diagnostic_report_result_count", { count: test.count })}
                </span>
              )}
            </div>
          )}
        </div>
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      </div>
    </Button>
  );
}

interface ActivityDefinitionFilterProps {
  facilityId: string;
  value?: string;
  onChange: (title: string | undefined) => void;
}

function ActivityDefinitionFilter({
  facilityId,
  value,
  onChange,
}: ActivityDefinitionFilterProps) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["activityDefinitions", facilityId, searchQuery],
    queryFn: query.debounced(activityDefinitionApi.listActivityDefinition, {
      pathParams: { facilityId },
      queryParams: { title: searchQuery || undefined, limit: 50 },
    }),
  });

  return (
    <div className="relative w-full pb-2">
      <Autocomplete
        value={value || ""}
        onChange={(title) => onChange(title || undefined)}
        onSearch={setSearchQuery}
        options={(data?.results ?? []).map(({ title }) => ({
          label: title,
          value: title,
        }))}
        isLoading={isLoading}
        placeholder={t("all")}
        inputPlaceholder={t("search")}
        noOptionsMessage={t("no_results_found")}
      />
    </div>
  );
}

interface TestsPanelProps {
  tests: DiagnosticReportTest[];
  isLoading: boolean;
  /** Older reports without a test code may exist that `tests` leaves out. */
  mayMissUncoded: boolean;
  selectedReportId?: string;
  onTestClick: (test: DiagnosticReportTest) => void;
  onShowAll: () => void;
  filter?: ActivityDefinitionFilterProps;
}

/**
 * One entry per test, so a test that is repeated does not lengthen the list.
 * A test that ran once is its report, which opens beside the list.
 */
function TestsPanel({
  tests,
  isLoading,
  mayMissUncoded,
  selectedReportId,
  onTestClick,
  onShowAll,
  filter,
}: TestsPanelProps) {
  const { t } = useTranslation();

  if (isLoading) return <CardListSkeleton count={6} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {filter && <ActivityDefinitionFilter {...filter} />}
      <Button
        type="button"
        variant="ghost"
        onClick={onShowAll}
        className={cn(CARD_CLASS, "w-full flex-none justify-between")}
      >
        <span className="flex min-w-0 items-center gap-2 font-medium">
          <Layers aria-hidden="true" className="size-4 shrink-0" />
          {t("all_diagnostic_reports")}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      </Button>
      <h3 className="px-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {t("diagnostic_report_tests", { count: tests.length })}
      </h3>
      <ul
        className="grid flex-1 grid-cols-1 content-start gap-2 overflow-y-auto"
        aria-label={t("diagnostic_report_tests", { count: tests.length })}
      >
        {tests.map((test) => (
          <li key={test.key} className="flex">
            {test.count === 1 && test.latest ? (
              <LeftCard
                report={test.latest}
                isActive={test.latest.id === selectedReportId}
                onClick={() => onTestClick(test)}
              />
            ) : (
              <TestCard
                test={test}
                isActive={!!test.latest && test.latest.id === selectedReportId}
                onClick={() => onTestClick(test)}
              />
            )}
          </li>
        ))}
      </ul>
      {mayMissUncoded && (
        <p className="px-1 text-xs text-muted-foreground">
          {t("diagnostic_report_older_uncoded_hint")}
        </p>
      )}
    </div>
  );
}

interface PrintSelection {
  ids: Set<string>;
  onChange: (ids: Set<string>) => void;
  onSelectAll: (checked: boolean) => void;
  isSelectingAll: boolean;
  onPrint: () => void;
}

// Keeps the print URL within server length limits
const MAX_PRINT_REPORTS = 50;

interface ReportsPanelProps {
  reports: DiagnosticReportRead[];
  isLoading: boolean;
  isFetchingNextPage: boolean;
  hasNextPage: boolean;
  selectedReportId?: string;
  onReportClick: (report: DiagnosticReportRead) => void;
  scrollRef: (node?: Element | null) => void;
  selection?: PrintSelection;
  /** Shown above the list when it is one of the groups of the tests panel. */
  heading?: { title: string; onBack: () => void };
  /** Leads one test's list, for its results side by side. */
  overview?: { isActive: boolean; onClick: () => void };
  filter?: ActivityDefinitionFilterProps;
  dateFirst?: boolean;
}

function ReportsPanel({
  reports,
  isLoading,
  isFetchingNextPage,
  hasNextPage,
  selectedReportId,
  onReportClick,
  scrollRef,
  selection,
  heading,
  overview,
  filter,
  dateFirst,
}: ReportsPanelProps) {
  const { t } = useTranslation();
  const selectAllId = useId();
  const tickedCount = selection
    ? reports.filter(({ id }) => selection.ids.has(id)).length
    : 0;
  const allTicked = reports.length > 0 && tickedCount === reports.length;
  const tooMany = tickedCount > MAX_PRINT_REPORTS;

  return (
    <>
      {heading && (
        <div className="flex flex-col items-start gap-1 pb-2">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 h-7 px-2 text-muted-foreground"
            onClick={heading.onBack}
          >
            <ArrowLeft aria-hidden="true" />
            {t("diagnostic_report_back_to_tests")}
          </Button>
          <h3 className="px-1 text-base font-semibold [overflow-wrap:anywhere]">
            {heading.title}
          </h3>
        </div>
      )}

      {filter && <ActivityDefinitionFilter {...filter} />}

      {overview && (
        <Button
          type="button"
          variant="ghost"
          aria-current={overview.isActive ? "true" : undefined}
          onClick={overview.onClick}
          className={cn(
            CARD_CLASS,
            "mb-2 w-full flex-none justify-between",
            overview.isActive && ACTIVE_CARD_CLASS,
          )}
        >
          <span className="flex min-w-0 items-center gap-2 font-medium">
            <Table2 aria-hidden="true" className="size-4 shrink-0" />
            {t("diagnostic_report_results_over_time")}
          </span>
          {overview.isActive ? (
            <ArrowRight
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground"
            />
          ) : (
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground"
            />
          )}
        </Button>
      )}

      {selection && reports.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex items-center gap-2">
            <Checkbox
              id={selectAllId}
              aria-label={t("select_all")}
              checked={allTicked}
              indeterminate={tickedCount > 0 && !allTicked}
              disabled={selection.isSelectingAll}
              onCheckedChange={selection.onSelectAll}
            />
            <label
              htmlFor={selectAllId}
              className="text-sm font-medium cursor-pointer"
            >
              {t("select_all")}
            </label>
          </div>
          <Button
            variant="outline"
            disabled={!tickedCount || tooMany || selection.isSelectingAll}
            onClick={selection.onPrint}
          >
            <Printer />
            {t("print_selected")}
          </Button>
          {tooMany && (
            <p className="w-full text-xs text-muted-foreground">
              {t("max_items_selected_limit_warning", {
                count: MAX_PRINT_REPORTS,
              })}
            </p>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <CardListSkeleton count={6} />
        ) : (
          <ul
            className="grid grid-cols-1 gap-2"
            aria-label={
              heading?.title ?? t("ENCOUNTER_TAB__diagnostic_reports")
            }
          >
            {reports.map((report) => (
              <li key={report.id} className="flex items-center gap-2">
                {selection && (
                  <Checkbox
                    checked={selection.ids.has(report.id)}
                    onCheckedChange={(checked) => {
                      const next = new Set(selection.ids);
                      if (checked) next.add(report.id);
                      else next.delete(report.id);
                      selection.onChange(next);
                    }}
                    aria-label={`${reportTitle(
                      report,
                      t("diagnostic_report", { count: 1 }),
                    )}, ${formatDateTime(report.created_date)}`}
                  />
                )}
                <LeftCard
                  report={report}
                  isActive={selectedReportId === report.id}
                  onClick={() => onReportClick(report)}
                  dateFirst={dateFirst}
                />
              </li>
            ))}
            <div ref={scrollRef} />
            {isFetchingNextPage && <CardListSkeleton count={3} />}
            {!hasNextPage && reports.length > 0 && (
              <div className="border-b border-border pb-2" />
            )}
          </ul>
        )}
      </div>
    </>
  );
}

interface DiagnosticReportsTabProps {
  patientId: string;
  encounterId?: string;
  facilityId?: string;
  embedded?: boolean;
  showObservationHistory?: boolean;
}

export const DiagnosticReportsTab = ({
  patientId,
  encounterId,
  facilityId,
  embedded = false,
  showObservationHistory = false,
}: DiagnosticReportsTabProps) => {
  const { t } = useTranslation();
  const [qParams, setQueryParams] = useScopedQueryParams(
    diagnosticReportListSearch,
  );

  const { reportId, test, activityDefinition } = qParams;
  const testCode =
    test && test !== ALL_REPORTS ? parseTestToken(test) : undefined;

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const trendHeadingId = useId();
  const isMobile = useBreakpoints({ default: true, md: false });

  const testsQuery = useDiagnosticReportTests({ patientId, encounterId });
  const { tests } = testsQuery;
  // A patient whose reports carry no test codes has nothing to group by, and
  // a server without the codes endpoint fails it: list the reports instead.
  const canGroup =
    !testsQuery.isError && (testsQuery.isLoading || testsQuery.hasCodes);
  const showTests = !test && !activityDefinition && canGroup;

  const filterKey = `${test ?? ""}|${activityDefinition ?? ""}`;
  const [ticks, setTicks] = useState({
    filter: filterKey,
    ids: new Set<string>(),
  });
  // Reset on any filter change, including Back
  if (ticks.filter !== filterKey) {
    setTicks({ filter: filterKey, ids: new Set() });
  }
  const printIds = ticks.filter === filterKey ? ticks.ids : new Set<string>();
  const setPrintIds = (ids: Set<string>) =>
    setTicks({ filter: filterKey, ids });
  const [isSelectingAll, setIsSelectingAll] = useState(false);

  const list = useDiagnosticReportList({
    patientId,
    encounterId,
    code: testCode,
    requestTitle: testCode ? undefined : activityDefinition,
    pageSize: 14,
    enabled: !showTests,
  });
  const { reports } = list;
  const isLoading = showTests ? testsQuery.isLoading : list.isLoading;

  const shownReports = showTests
    ? tests.flatMap(({ latest }) => (latest ? [latest] : []))
    : reports;
  // A repeated test opens on its results side by side
  const isRepeated = !!testCode && (reports.length > 1 || list.isFilling);
  const showTrend = isRepeated && !reportId;
  // A link may name an earlier report of a repeated test
  const listedReport = (showTests ? testsQuery.recentReports : reports).find(
    ({ id }) => id === reportId,
  );
  // Or one that is not loaded yet. Same key as the report's own card.
  const linkedQuery = useQuery({
    queryKey: ["diagnosticReport", reportId],
    queryFn: query(diagnosticReportApi.retrieveDiagnosticReport, {
      pathParams: {
        patient_external_id: patientId,
        external_id: reportId ?? "",
      },
      silent: true,
    }),
    enabled: !!reportId && !isLoading && !listedReport,
  });
  // The link outlives a switch to another encounter, whose report it is not.
  // The cached report may also be another patient's, as its key names no patient.
  const linkedReport =
    reportId &&
    linkedQuery.data?.id === reportId &&
    linkedQuery.data.encounter.patient.id === patientId &&
    (!encounterId || linkedQuery.data.encounter.id === encounterId)
      ? linkedQuery.data
      : undefined;
  const isLinkLoading = !listedReport && linkedQuery.isLoading;
  const selectedReport =
    showTrend || isLinkLoading
      ? undefined
      : (listedReport ?? linkedReport ?? shownReports[0]);

  const selectedTest = testCode
    ? tests.find(({ key }) => key === testToken(testCode))
    : undefined;
  const heading =
    !showTests && (canGroup || testCode)
      ? {
          title: testCode
            ? testLabel({
                code: selectedTest?.code ?? reports[0]?.code ?? testCode,
              })!
            : t("all_diagnostic_reports"),
          onBack: () => {
            const {
              test: _test,
              activityDefinition: _activityDefinition,
              reportId: _reportId,
              ...rest
            } = qParams;
            setQueryParams(rest);
          },
        }
      : undefined;

  const handleSelectAll = async (checked: boolean) => {
    let { data } = list;
    if (checked && list.hasNextPage) {
      setIsSelectingAll(true);
      let result = await list.fetchNextPage();
      while (result.hasNextPage && !result.isError) {
        result = await list.fetchNextPage();
      }
      setIsSelectingAll(false);
      data = result.data;
    }
    setPrintIds(
      new Set(checked ? list.listReports(data).map(({ id }) => id) : []),
    );
  };

  const handlePrint = () => {
    // List order, not tick order
    const ids = reports
      .filter(({ id }) => printIds.has(id))
      .map(({ id }) => id);
    navigate({
      href: buildEncounterUrl(
        patientId,
        `/diagnostic_reports/${ids.join(",")}/print`,
        facilityId,
      ),
    });
  };

  // Only an encounter's reports share one facility's letterhead
  const selection: PrintSelection | undefined = encounterId
    ? {
        ids: printIds,
        onChange: setPrintIds,
        onSelectAll: handleSelectAll,
        isSelectingAll,
        onPrint: handlePrint,
      }
    : undefined;

  const handleReportClick = (report: DiagnosticReportRead) => {
    setQueryParams({ ...qParams, reportId: report.id });
    if (isMobile) setIsDrawerOpen(false);
  };

  const handleTestClick = (selected: DiagnosticReportTest) => {
    const { reportId: _reportId, ...rest } = qParams;
    setQueryParams(
      selected.count === 1
        ? { ...rest, reportId: selected.latest?.id }
        : { ...rest, test: selected.key },
    );
    if (isMobile) setIsDrawerOpen(false);
  };

  const handleShowTrend = () => {
    const { reportId: _reportId, ...rest } = qParams;
    setQueryParams(rest);
    if (isMobile) setIsDrawerOpen(false);
  };

  const handleShowAll = () => {
    setQueryParams({
      ...qParams,
      test: ALL_REPORTS,
      reportId: selectedReport?.id,
    });
  };

  const handleActivityDefinitionChange = (title: string | undefined) => {
    // The report that was open may not match the filter
    const {
      activityDefinition: _activityDefinition,
      reportId: _reportId,
      ...rest
    } = qParams;
    setQueryParams(title ? { ...rest, activityDefinition: title } : rest);
  };

  if (!showTests && list.isError) {
    return (
      <ClinicalListError isFetching={list.isFetching} onRetry={list.retry} />
    );
  }

  if (!isLoading && shownReports.length === 0 && !(showTests && tests.length)) {
    return (
      <EmptyState
        title={t("no_diagnostic_reports_found")}
        description={t("no_diagnostic_reports_found_description")}
        action={
          heading && testCode ? (
            <Button variant="outline" onClick={heading.onBack}>
              {t("diagnostic_report_back_to_tests")}
            </Button>
          ) : activityDefinition ? (
            <Button
              variant="outline"
              onClick={() => handleActivityDefinitionChange(undefined)}
            >
              {t("remove_filter")}
            </Button>
          ) : undefined
        }
        className="size-full"
      />
    );
  }

  const filter =
    facilityId && !testCode
      ? {
          facilityId,
          value: activityDefinition,
          onChange: handleActivityDefinitionChange,
        }
      : undefined;

  const leftPanel = showTests ? (
    <TestsPanel
      tests={tests}
      isLoading={testsQuery.isLoading}
      mayMissUncoded={testsQuery.mayMissUncoded}
      selectedReportId={selectedReport?.id}
      onTestClick={handleTestClick}
      onShowAll={handleShowAll}
      filter={filter}
    />
  ) : (
    <ReportsPanel
      reports={reports}
      isLoading={list.isLoading}
      isFetchingNextPage={list.isFetchingNextPage}
      hasNextPage={list.hasNextPage}
      selectedReportId={selectedReport?.id}
      onReportClick={handleReportClick}
      scrollRef={list.ref}
      selection={selection}
      heading={heading}
      overview={
        isRepeated
          ? { isActive: showTrend, onClick: handleShowTrend }
          : undefined
      }
      filter={filter}
      dateFirst={!!testCode}
    />
  );

  return (
    <div className="flex flex-col md:flex-row h-full">
      <div className="hidden md:flex md:w-1/4 flex-col gap-3 pt-1 md:h-full md:overflow-y-auto pr-3">
        {leftPanel}
      </div>

      {isMobile && (
        <div className="p-3 border-b md:hidden flex justify-center">
          <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
            <DrawerTrigger asChild>
              <Button variant="outline" size="sm" className="w-full">
                <Menu className="size-4 mr-2" />
                {t("ENCOUNTER_TAB__diagnostic_reports")}
              </Button>
            </DrawerTrigger>
            <DrawerContent aria-describedby={undefined} height="fixed">
              <DrawerHeader className="pl-1 border-b" showCloseButton>
                <DrawerTitle>
                  {t("ENCOUNTER_TAB__diagnostic_reports")}
                </DrawerTitle>
              </DrawerHeader>
              <DrawerBody className="flex min-h-0 p-2 flex-col pb-[env(safe-area-inset-bottom)]">
                {leftPanel}
              </DrawerBody>
            </DrawerContent>
          </Drawer>
        </div>
      )}

      {/* Right Panel - Report Details */}
      <div className="flex-1 h-full overflow-y-auto">
        <ScrollArea className="h-full">
          <div className="space-y-4 p-3">
            {isLoading || isLinkLoading ? (
              <CardListSkeleton count={1} />
            ) : showTrend ? (
              <section aria-labelledby={trendHeadingId} className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3
                    id={trendHeadingId}
                    className="text-base font-semibold [overflow-wrap:anywhere]"
                  >
                    {heading?.title}
                  </h3>
                  {selectedTest?.count !== undefined && (
                    <span className="text-sm text-muted-foreground">
                      {t("diagnostic_report_result_count", {
                        count: selectedTest.count,
                      })}
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  {t("diagnostic_report_results_over_time_hint")}
                </p>
                <DiagnosticReportTrendTable
                  runs={reports}
                  patientId={patientId}
                  encounterId={encounterId}
                  onOpenRun={(id) =>
                    setQueryParams({ ...qParams, reportId: id })
                  }
                  showObservationHistory={showObservationHistory}
                  hasMore={list.hasNextPage}
                  isLoadingMore={list.isFetchingNextPage}
                  isLoadMoreError={list.isLoadMoreError}
                  onLoadMore={list.loadMore}
                />
              </section>
            ) : (
              selectedReport && (
                <>
                  {/* The list may be missing reports, and not say so */}
                  {!showTests && list.isLoadMoreError && (
                    <ClinicalListError
                      isFetching={list.isFetching}
                      onRetry={list.retry}
                    />
                  )}
                  {isRepeated && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="-ml-2 h-7 px-2 text-muted-foreground md:hidden"
                      onClick={handleShowTrend}
                    >
                      <ArrowLeft aria-hidden="true" />
                      {t("diagnostic_report_results_over_time")}
                    </Button>
                  )}
                  <DiagnosticReportDetailCard
                    reportId={selectedReport.id}
                    patientId={patientId}
                    facilityId={facilityId}
                    embedded={embedded}
                    encounterId={encounterId}
                    showObservationHistory={showObservationHistory}
                  />
                </>
              )
            )}
          </div>
        </ScrollArea>
      </div>
    </div>
  );
};

export const EncounterDiagnosticReportsTab = () => {
  const {
    selectedEncounterId: encounterId,
    facilityId,
    patientId,
  } = useEncounter();

  return (
    <DiagnosticReportsTab
      patientId={patientId}
      encounterId={encounterId}
      facilityId={facilityId}
      showObservationHistory={true}
    />
  );
};
