import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Menu, Printer } from "lucide-react";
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

import useBreakpoints from "@/hooks/useBreakpoints";
import { useInfiniteList } from "@/hooks/useInfiniteList";
import { useScopedQueryParams } from "@/hooks/useScopedQueryParams";
import { navigate } from "@/lib/router/navigate";
import { diagnosticReportListSearch } from "@/lib/router/search/encounter";
import { cn } from "@/lib/utils";
import { DiagnosticReportDetailCard } from "@/pages/Encounters/DiagnosticReportDetailCard";
import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { buildEncounterUrl } from "@/pages/Encounters/utils/utils";
import activityDefinitionApi from "@/types/emr/activityDefinition/activityDefinitionApi";
import {
  DIAGNOSTIC_REPORT_STATUS_COLORS,
  DiagnosticReportRead,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import query from "@/Utils/request/query";
import { formatDateTime } from "@/Utils/utils";

interface LeftCardProps {
  report: DiagnosticReportRead;
  isActive: boolean;
  onClick: () => void;
}

function LeftCard({ report, isActive, onClick }: LeftCardProps) {
  const { t } = useTranslation();

  return (
    <Button
      type="button"
      variant="ghost"
      aria-current={isActive ? "true" : undefined}
      onClick={onClick}
      className={cn(
        "h-auto min-w-0 flex-1 justify-start whitespace-normal p-3 text-left text-sm font-normal tracking-normal border border-border hover:border-primary-500 transition-colors rounded-md",
        isActive && "border-primary-600 bg-primary-50",
      )}
    >
      <div className="flex w-full items-center justify-between">
        <div className="flex-1 min-w-0">
          <div className="font-medium pb-1 truncate">
            {report.service_request?.title ||
              t("diagnostic_report", { count: 1 })}
          </div>
          <div className="text-xs text-muted-foreground">
            {formatDateTime(report.created_date)}
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <Badge
              variant={DIAGNOSTIC_REPORT_STATUS_COLORS[report.status]}
              className="text-xs"
            >
              {t(report.status)}
            </Badge>
            {report.category?.display && (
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

interface LeftPanelProps {
  reports: DiagnosticReportRead[];
  isLoading: boolean;
  isFetchingNextPage: boolean;
  hasNextPage: boolean;
  selectedReportId?: string;
  selectedActivityDefinition?: string;
  facilityId: string;
  onReportClick: (report: DiagnosticReportRead) => void;
  onActivityDefinitionChange: (activityDefinition: string | undefined) => void;
  scrollRef: (node?: Element | null) => void;
  /** Ticks for printing several reports; left out where they can't be printed together. */
  selection?: PrintSelection;
}

interface PrintSelection {
  ids: Set<string>;
  onChange: (ids: Set<string>) => void;
  onSelectAll: (checked: boolean) => void;
  isSelectingAll: boolean;
  onPrint: () => void;
}

// Keeps the print URL well within the server's request-line limit
const MAX_PRINT_REPORTS = 50;

function LeftPanel({
  reports,
  isLoading,
  isFetchingNextPage,
  hasNextPage,
  selectedReportId,
  selectedActivityDefinition,
  facilityId,
  onReportClick,
  onActivityDefinitionChange,
  scrollRef,
  selection,
}: LeftPanelProps) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  const selectAllId = useId();
  const tickedCount = selection
    ? reports.filter(({ id }) => selection.ids.has(id)).length
    : 0;
  const allTicked = reports.length > 0 && tickedCount === reports.length;
  const tooMany = tickedCount > MAX_PRINT_REPORTS;

  const { data: activityDefinitionsData, isLoading: isSearching } = useQuery({
    queryKey: ["activityDefinitions", facilityId, searchQuery],
    queryFn: query.debounced(activityDefinitionApi.listActivityDefinition, {
      pathParams: { facilityId },
      queryParams: {
        title: searchQuery || undefined,
        limit: 50,
      },
    }),
    enabled: !!facilityId,
  });

  const activityDefinitions = activityDefinitionsData?.results || [];

  const options = activityDefinitions.map((activityDef) => ({
    label: activityDef.title,
    value: activityDef.title,
  }));

  return (
    <>
      {facilityId && (
        <div className="relative w-full pb-2">
          <Autocomplete
            value={selectedActivityDefinition || ""}
            onChange={(value) => onActivityDefinitionChange(value || undefined)}
            onSearch={setSearchQuery}
            options={options}
            isLoading={isSearching}
            placeholder={t("all")}
            inputPlaceholder={t("search")}
            noOptionsMessage={t("no_results_found")}
          />
        </div>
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
          <ul className="grid grid-cols-1 gap-2">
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
                    aria-label={`${
                      report.service_request?.title ||
                      t("diagnostic_report", { count: 1 })
                    }, ${formatDateTime(report.created_date)}`}
                  />
                )}
                <LeftCard
                  report={report}
                  isActive={selectedReportId === report.id}
                  onClick={() => onReportClick(report)}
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

  const { reportId, activityDefinition } = qParams;

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const isMobile = useBreakpoints({ default: true, md: false });

  const [ticks, setTicks] = useState({
    filter: activityDefinition,
    ids: new Set<string>(),
  });
  // Cleared, not just hidden, when the filter changes, including on Back
  if (ticks.filter !== activityDefinition) {
    setTicks({ filter: activityDefinition, ids: new Set() });
  }
  const printIds =
    ticks.filter === activityDefinition ? ticks.ids : new Set<string>();
  const setPrintIds = (ids: Set<string>) =>
    setTicks({ filter: activityDefinition, ids });
  const [isSelectingAll, setIsSelectingAll] = useState(false);

  const {
    data: reportsData,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    fetchNextPage,
    ref,
  } = useInfiniteList({
    queryKey: [
      "infinite-diagnosticReports",
      patientId,
      encounterId,
      activityDefinition,
    ],
    ...query.infinite(diagnosticReportApi.listDiagnosticReports, {
      pathParams: { patient_external_id: patientId },
      queryParams: { encounter: encounterId },
      pageSize: 14,
    }),
  });

  const listReports = (data = reportsData) => {
    // Offset pages can repeat a report when one is added while scrolling
    const unique = new Map(
      (data?.results ?? []).map((report) => [report.id, report]),
    );
    return [...unique.values()].filter(
      (report) =>
        !activityDefinition ||
        report.service_request?.title === activityDefinition,
    );
  };

  const reports = listReports();

  const selectedReport = reports.find((r) => r.id === reportId) || reports[0];

  const handleSelectAll = async (checked: boolean) => {
    let data = reportsData;
    if (checked && hasNextPage) {
      setIsSelectingAll(true);
      let result = await fetchNextPage();
      while (result.hasNextPage && !result.isError) {
        result = await fetchNextPage();
      }
      setIsSelectingAll(false);
      data = result.data;
    }
    setPrintIds(new Set(checked ? listReports(data).map(({ id }) => id) : []));
  };

  const handlePrint = () => {
    // In list order, and only the reports the filter shows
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

  // Only an encounter's reports share one facility's letterhead and identifiers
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

  const handleActivityDefinitionChange = (
    newActivityDefinition: string | undefined,
  ) => {
    if (newActivityDefinition) {
      setQueryParams({ ...qParams, activityDefinition: newActivityDefinition });
    } else {
      const { activityDefinition: _activityDefinition, ...rest } = qParams;
      setQueryParams(rest);
    }
  };

  if (!isLoading && reports.length === 0) {
    return (
      <EmptyState
        title={t("no_diagnostic_reports_found")}
        description={t("no_diagnostic_reports_found_description")}
        action={
          activityDefinition ? (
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

  return (
    <div className="flex flex-col md:flex-row h-full">
      <div className="hidden md:flex md:w-1/4 flex-col gap-3 pt-1 md:h-full md:overflow-y-auto pr-3">
        <LeftPanel
          reports={reports}
          isLoading={isLoading}
          isFetchingNextPage={isFetchingNextPage}
          hasNextPage={!!hasNextPage}
          selectedReportId={selectedReport?.id}
          selectedActivityDefinition={activityDefinition}
          facilityId={facilityId || ""}
          onReportClick={handleReportClick}
          onActivityDefinitionChange={handleActivityDefinitionChange}
          scrollRef={ref}
          selection={selection}
        />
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
                <LeftPanel
                  reports={reports}
                  isLoading={isLoading}
                  isFetchingNextPage={isFetchingNextPage}
                  hasNextPage={!!hasNextPage}
                  selectedReportId={selectedReport?.id}
                  selectedActivityDefinition={activityDefinition}
                  facilityId={facilityId || ""}
                  onReportClick={handleReportClick}
                  onActivityDefinitionChange={handleActivityDefinitionChange}
                  scrollRef={ref}
                  selection={selection}
                />
              </DrawerBody>
            </DrawerContent>
          </Drawer>
        </div>
      )}

      {/* Right Panel - Report Details */}
      <div className="flex-1 h-full overflow-y-auto">
        <ScrollArea className="h-full">
          <div className="space-y-4 p-3">
            {isLoading ? (
              <CardListSkeleton count={1} />
            ) : (
              selectedReport && (
                <DiagnosticReportDetailCard
                  reportId={selectedReport.id}
                  patientId={patientId}
                  facilityId={facilityId}
                  embedded={embedded}
                  encounterId={encounterId}
                  showObservationHistory={showObservationHistory}
                />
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
