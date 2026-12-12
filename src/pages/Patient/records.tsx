import { Link } from "@tanstack/react-router";
import dayjs from "dayjs";
import {
  ChevronRight,
  Clock,
  FileText,
  Pill,
  UserRound,
  UserRoundPlus,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { ButtonLink } from "@/components/Common/ButtonLink";

import { usePatientContext } from "@/hooks/usePatientUser";

import { useQueryParams } from "@/lib/router/queryParams";
import { patientRecordsSearch } from "@/lib/router/search/patient";
import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import {
  PRESCRIPTION_STATUS_STYLES,
  PrescriptionStatus,
} from "@/types/emr/prescription/prescription";
import {
  PublicDiagnosticReport,
  PublicMedicationPrescription,
} from "@/types/otp/records";

import { reportCategory, reportTitle } from "./records/reportDisplay";
import {
  PRESCRIPTION_STATUSES,
  PROCESSING_REPORT_STATUSES,
  READY_REPORT_STATUSES,
  usePatientPrescriptions,
  usePatientReports,
} from "./records/usePatientRecords";

type ReportFilter = "all" | "ready" | "processing";

const REPORT_FILTER_STATUSES: Record<ReportFilter, DiagnosticReportStatus[]> = {
  all: [...READY_REPORT_STATUSES, ...PROCESSING_REPORT_STATUSES],
  ready: READY_REPORT_STATUSES,
  processing: PROCESSING_REPORT_STATUSES,
};

type PrescriptionFilter = "all" | "active" | "completed";

const PRESCRIPTION_FILTER_STATUSES: Record<
  PrescriptionFilter,
  PrescriptionStatus[]
> = {
  all: PRESCRIPTION_STATUSES,
  active: [PrescriptionStatus.active],
  completed: [PrescriptionStatus.completed],
};

const PRESCRIPTION_FILTERS: { value: PrescriptionFilter; label: string }[] = [
  { value: "all", label: "all" },
  { value: "active", label: "active" },
  { value: "completed", label: "completed" },
];

const REPORT_FILTERS: { value: ReportFilter; label: string }[] = [
  { value: "all", label: "all" },
  { value: "ready", label: "ready" },
  { value: "processing", label: "in_progress" },
];

const NEW_REPORT_DAYS = 3;

const ROW_FOCUS =
  "block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none";

function ReportIcon({
  tone,
  children,
}: {
  tone: "ready" | "processing" | "neutral";
  children: React.ReactNode;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-lg [&_svg]:size-5",
        tone === "ready" &&
          "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
        tone === "processing" &&
          "bg-blue-100 text-blue-800 dark:bg-blue-400/15 dark:text-blue-300",
        tone === "neutral" && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function RecordRow({
  icon,
  title,
  fullTitle,
  subtitle,
  badge,
  isNew = false,
}: {
  icon: React.ReactNode;
  title: string;
  fullTitle?: string;
  subtitle: string;
  badge?: React.ReactNode;
  isNew?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card p-3.5 shadow-xs transition-colors hover:border-gray-400/60 hover:bg-accent/40">
      {icon}
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-medium" title={fullTitle}>
          <span className="truncate">{title}</span>
          {isNew && (
            <Badge variant="warning" size="sm" className="shrink-0">
              {t("new")}
            </Badge>
          )}
        </p>
        <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
      </div>
      {badge}
      <ChevronRight
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
    </div>
  );
}

function ProcessingRow({
  title,
  fullTitle,
  subtitle,
}: {
  title: string;
  fullTitle?: string;
  subtitle: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-start gap-3 rounded-xl border border-dashed border-gray-300 bg-card/60 p-3.5 dark:border-gray-600">
      <ReportIcon tone="processing">
        <Clock />
      </ReportIcon>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={fullTitle}>
          {title}
        </p>
        <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
        <p className="mt-1 text-sm text-muted-foreground italic">
          {t("result_pending")}
        </p>
      </div>
      <Badge variant="blue" className="shrink-0">
        {t("in_progress")}
      </Badge>
    </div>
  );
}

function RecordsSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function RecordsSkeleton() {
  return (
    <div className="space-y-2.5">
      <Skeleton className="h-[70px] w-full rounded-xl" />
      <Skeleton className="h-[70px] w-full rounded-xl" />
      <Skeleton className="h-[70px] w-full rounded-xl" />
    </div>
  );
}

function RecordsError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      className="rounded-xl border border-dashed bg-card"
      icon={<FileText className="size-6 text-muted-foreground" />}
      title={t("could_not_load_records")}
      action={
        <Button variant="outline" onClick={onRetry}>
          {t("retry")}
        </Button>
      }
    />
  );
}

function StatusFilter<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const { t } = useTranslation();
  return (
    <ToggleGroup
      value={[value]}
      onValueChange={(values) => {
        const next = options.find((option) => option.value === values[0]);
        if (next) onChange(next.value);
      }}
      multiple={false}
      aria-label={t("filter_by_status")}
      spacing={1.5}
      className="flex-wrap"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="h-9 cursor-pointer rounded-full border border-border bg-card px-3.5 text-muted-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background data-pressed:border-foreground data-pressed:bg-foreground data-pressed:text-background"
        >
          {t(option.label)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function dateGroupLabel(date: string, t: (key: string) => string) {
  const day = dayjs(date);
  if (day.isSame(dayjs(), "day")) return t("today");
  if (day.isSame(dayjs().subtract(1, "day"), "day")) return t("yesterday");
  return day.format("MMMM YYYY");
}

function uniqueById<T extends { id: string }>(records: T[]) {
  return [...new Map(records.map((record) => [record.id, record])).values()];
}

function groupByDate<T extends { id: string; created_date: string }>(
  records: T[],
  t: (key: string) => string,
) {
  const groups = new Map<string, T[]>();
  // A record added while scrolling shifts the pages, so one can repeat.
  const sorted = uniqueById(records).sort((a, b) =>
    b.created_date.localeCompare(a.created_date),
  );
  for (const record of sorted) {
    const label = dateGroupLabel(record.created_date, t);
    groups.set(label, [...(groups.get(label) ?? []), record]);
  }
  return [...groups];
}

function RetryRow({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-2 py-2 text-sm text-muted-foreground"
    >
      {t("could_not_load_records")}
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {t("retry")}
      </Button>
    </div>
  );
}

function ListEnd({
  sentinelRef,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  fetchNextPage,
}: {
  sentinelRef: (node?: Element | null) => void;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => unknown;
}) {
  if (!hasNextPage) return null;
  if (isFetchNextPageError) return <RetryRow onRetry={() => fetchNextPage()} />;
  return (
    <div ref={sentinelRef} className="space-y-2.5">
      {isFetchingNextPage && (
        <>
          <Skeleton className="h-[70px] w-full rounded-xl" />
          <Skeleton className="h-[70px] w-full rounded-xl" />
        </>
      )}
    </div>
  );
}

function FilteredEmpty({ onShowAll }: { onShowAll: () => void }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      className="rounded-xl border border-dashed bg-card"
      icon={<FileText className="size-6 text-muted-foreground" />}
      title={t("no_matches_found")}
      description={t("records_filter_empty_description")}
      action={
        <Button variant="outline" onClick={onShowAll}>
          {t("show_all")}
        </Button>
      }
    />
  );
}

function ReportsList({
  status,
  onShowAll,
}: {
  status: DiagnosticReportStatus[];
  onShowAll?: () => void;
}) {
  const { t } = useTranslation();
  const processingStatuses = status.filter((value) =>
    PROCESSING_REPORT_STATUSES.includes(value),
  );
  const readyStatuses = status.filter((value) =>
    READY_REPORT_STATUSES.includes(value),
  );
  // With both kinds listed, reports in progress load on their own, so one on
  // a later page doesn't appear above the list while it scrolls.
  const split = processingStatuses.length > 0 && readyStatuses.length > 0;
  const top = usePatientReports(processingStatuses, { enabled: split });
  const {
    data,
    isLoading,
    isError,
    refetch,
    ref,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = usePatientReports(split ? readyStatuses : status);

  if (isLoading || (split && top.isLoading)) return <RecordsSkeleton />;
  if (isError && !data) return <RecordsError onRetry={refetch} />;
  const topFailed = split && top.isError && !top.data;
  // A disabled query still returns what it cached under the "All" filter.
  // A record that changed status between the two requests is in both: the
  // main list's copy wins.
  const results = uniqueById([
    ...(split ? (top.data?.results ?? []) : []),
    ...(data?.results ?? []),
  ]);
  if (!results.length && !topFailed) {
    if (onShowAll) return <FilteredEmpty onShowAll={onShowAll} />;
    return (
      <EmptyState
        className="rounded-xl border border-dashed bg-card"
        icon={<FileText className="size-6 text-muted-foreground" />}
        title={t("no_reports_yet")}
        description={t("no_reports_description")}
      />
    );
  }

  const describe = (report: PublicDiagnosticReport) => {
    return {
      ...reportTitle(report, t),
      subtitle: [
        reportCategory(report, t),
        dayjs(report.created_date).format("DD MMM YYYY"),
      ]
        .filter(Boolean)
        .join(" · "),
    };
  };

  const isReady = (report: PublicDiagnosticReport) =>
    READY_REPORT_STATUSES.includes(report.status);
  const processing = groupByDate(
    results.filter((report) => !isReady(report)),
    t,
  ).flatMap(([, reports]) => reports);
  const groups = groupByDate(results.filter(isReady), t);

  return (
    <div className="space-y-6">
      {topFailed ? (
        <RecordsSection title={t("in_progress")}>
          <RetryRow onRetry={() => top.refetch()} />
        </RecordsSection>
      ) : (
        processing.length > 0 && (
          <RecordsSection title={t("in_progress")}>
            {processing.map((report) => (
              <ProcessingRow key={report.id} {...describe(report)} />
            ))}
            {split && (
              <ListEnd
                sentinelRef={top.ref}
                hasNextPage={top.hasNextPage}
                isFetchingNextPage={top.isFetchingNextPage}
                isFetchNextPageError={top.isFetchNextPageError}
                fetchNextPage={top.fetchNextPage}
              />
            )}
          </RecordsSection>
        )
      )}
      {groups.map(([label, reports]) => (
        <RecordsSection key={label} title={label}>
          {reports.map((report) => (
            <Link
              key={report.id}
              to="/patient/records/reports/$reportId"
              params={{ reportId: report.id }}
              className={ROW_FOCUS}
            >
              <RecordRow
                icon={
                  <ReportIcon tone="ready">
                    <FileText />
                  </ReportIcon>
                }
                {...describe(report)}
                isNew={
                  dayjs().diff(dayjs(report.modified_date), "day") <
                  NEW_REPORT_DAYS
                }
                badge={
                  <Badge variant="green" className="shrink-0">
                    {t("ready")}
                  </Badge>
                }
              />
            </Link>
          ))}
        </RecordsSection>
      ))}
      <ListEnd
        sentinelRef={ref}
        hasNextPage={hasNextPage}
        isFetchingNextPage={isFetchingNextPage}
        isFetchNextPageError={isFetchNextPageError}
        fetchNextPage={fetchNextPage}
      />
    </div>
  );
}

function PrescriptionsList({
  status,
  onShowAll,
}: {
  status: PrescriptionStatus[];
  onShowAll?: () => void;
}) {
  const { t } = useTranslation();
  const otherStatuses = status.filter(
    (value) => value !== PrescriptionStatus.active,
  );
  // As with reports: active prescriptions load on their own.
  const split =
    status.includes(PrescriptionStatus.active) && otherStatuses.length > 0;
  const top = usePatientPrescriptions([PrescriptionStatus.active], {
    enabled: split,
  });
  const {
    data,
    isLoading,
    isError,
    refetch,
    ref,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = usePatientPrescriptions(split ? otherStatuses : status);

  if (isLoading || (split && top.isLoading)) return <RecordsSkeleton />;
  if (isError && !data) return <RecordsError onRetry={refetch} />;
  const topFailed = split && top.isError && !top.data;
  // A disabled query still returns what it cached under the "All" filter.
  // A record that changed status between the two requests is in both: the
  // main list's copy wins.
  const results = uniqueById([
    ...(split ? (top.data?.results ?? []) : []),
    ...(data?.results ?? []),
  ]);
  if (!results.length && !topFailed) {
    if (onShowAll) return <FilteredEmpty onShowAll={onShowAll} />;
    return (
      <EmptyState
        className="rounded-xl border border-dashed bg-card"
        icon={<Pill className="size-6 text-muted-foreground" />}
        title={t("no_prescriptions_yet")}
        description={t("no_prescriptions_description")}
      />
    );
  }

  const isActive = (prescription: PublicMedicationPrescription) =>
    prescription.status === PrescriptionStatus.active;
  const active = groupByDate(results.filter(isActive), t).flatMap(
    ([, prescriptions]) => prescriptions,
  );
  const groups = groupByDate(
    results.filter((prescription) => !isActive(prescription)),
    t,
  );

  const row = (prescription: PublicMedicationPrescription) => (
    <Link
      key={prescription.id}
      to="/patient/records/prescriptions/$prescriptionId"
      params={{ prescriptionId: prescription.id }}
      className={ROW_FOCUS}
    >
      <RecordRow
        icon={
          <ReportIcon tone={isActive(prescription) ? "ready" : "neutral"}>
            <Pill />
          </ReportIcon>
        }
        title={prescription.name || t("prescription")}
        subtitle={dayjs(prescription.created_date).format("DD MMM YYYY")}
        badge={
          prescription.status && (
            <Badge
              variant={PRESCRIPTION_STATUS_STYLES[prescription.status]}
              className="shrink-0"
            >
              {t(prescription.status)}
            </Badge>
          )
        }
      />
    </Link>
  );

  return (
    <div className="space-y-6">
      {topFailed ? (
        <RecordsSection title={t("active")}>
          <RetryRow onRetry={() => top.refetch()} />
        </RecordsSection>
      ) : (
        active.length > 0 && (
          <RecordsSection title={t("active")}>
            {active.map(row)}
            {split && (
              <ListEnd
                sentinelRef={top.ref}
                hasNextPage={top.hasNextPage}
                isFetchingNextPage={top.isFetchingNextPage}
                isFetchNextPageError={top.isFetchNextPageError}
                fetchNextPage={top.fetchNextPage}
              />
            )}
          </RecordsSection>
        )
      )}
      {groups.map(([label, prescriptions]) => (
        <RecordsSection key={label} title={label}>
          {prescriptions.map(row)}
        </RecordsSection>
      ))}
      <ListEnd
        sentinelRef={ref}
        hasNextPage={hasNextPage}
        isFetchingNextPage={isFetchingNextPage}
        isFetchNextPageError={isFetchNextPageError}
        fetchNextPage={fetchNextPage}
      />
    </div>
  );
}

function TabCount({ count }: { count?: number }) {
  if (count === undefined) return null;
  return (
    <span className="rounded-full bg-muted px-1.5 text-xs leading-5 text-muted-foreground tabular-nums group-data-active:bg-primary-100 group-data-active:text-primary-800">
      {count}
    </span>
  );
}

export default function PatientRecords() {
  const { t } = useTranslation();
  const { selectedPatient, patients, isPatientsError, refetchPatients } =
    usePatientContext();
  const [{ tab, report_status, prescription_status }, setQueryParams] =
    useQueryParams(patientRecordsSearch);
  const activeTab = tab ?? "reports";
  const reportFilter: ReportFilter = report_status ?? "all";
  const prescriptionFilter: PrescriptionFilter = prescription_status ?? "all";
  const setReportFilter = (next: ReportFilter) =>
    setQueryParams(
      { report_status: next === "all" ? undefined : next },
      { replace: true, overwrite: false },
    );
  const setPrescriptionFilter = (next: PrescriptionFilter) =>
    setQueryParams(
      { prescription_status: next === "all" ? undefined : next },
      { replace: true, overwrite: false },
    );
  const reportCount = usePatientReports(REPORT_FILTER_STATUSES.all).data?.count;
  const prescriptionCount = usePatientPrescriptions().data?.count;

  return (
    <div className="container mx-auto max-w-3xl space-y-6 py-6 md:py-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
          {t("records")}
        </h1>
        {selectedPatient && (
          <p className="text-sm text-muted-foreground">
            {t("records_description", { name: selectedPatient.name })}
          </p>
        )}
      </div>

      {isPatientsError ? (
        <EmptyState
          className="rounded-xl border border-dashed bg-card"
          icon={<UserRound className="size-6 text-muted-foreground" />}
          title={t("could_not_load_patients")}
          action={
            <Button variant="outline" onClick={() => refetchPatients()}>
              {t("retry")}
            </Button>
          }
        />
      ) : !patients ? (
        <RecordsSkeleton />
      ) : patients.length === 0 ? (
        <EmptyState
          className="rounded-xl border border-dashed bg-card"
          icon={<UserRoundPlus className="size-6 text-muted-foreground" />}
          title={t("no_people_on_number")}
          description={t("no_people_on_number_description")}
          action={
            <ButtonLink variant="primary" to="/patient/profile/add">
              {t("register_patient")}
            </ButtonLink>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              className="w-full sm:w-auto"
              value={activeTab}
              onValueChange={(next) =>
                setQueryParams(
                  { tab: next },
                  { replace: true, overwrite: false },
                )
              }
            >
              <TabsList className="w-full sm:w-auto">
                <TabsTrigger value="reports" className="group gap-2">
                  {t("reports")}
                  <TabCount count={reportCount} />
                </TabsTrigger>
                <TabsTrigger value="prescriptions" className="group gap-2">
                  {t("prescriptions")}
                  <TabCount count={prescriptionCount} />
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {activeTab === "reports" ? (
              <StatusFilter
                value={reportFilter}
                options={REPORT_FILTERS}
                onChange={setReportFilter}
              />
            ) : (
              <StatusFilter
                value={prescriptionFilter}
                options={PRESCRIPTION_FILTERS}
                onChange={setPrescriptionFilter}
              />
            )}
          </div>
          {activeTab === "reports" ? (
            <ReportsList
              key={`${selectedPatient?.id}-${reportFilter}`}
              status={REPORT_FILTER_STATUSES[reportFilter]}
              onShowAll={
                reportFilter === "all"
                  ? undefined
                  : () => setReportFilter("all")
              }
            />
          ) : (
            <PrescriptionsList
              key={`${selectedPatient?.id}-${prescriptionFilter}`}
              status={PRESCRIPTION_FILTER_STATUSES[prescriptionFilter]}
              onShowAll={
                prescriptionFilter === "all"
                  ? undefined
                  : () => setPrescriptionFilter("all")
              }
            />
          )}
        </>
      )}
    </div>
  );
}
