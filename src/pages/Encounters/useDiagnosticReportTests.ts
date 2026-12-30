import { useQueries, useQuery } from "@tanstack/react-query";

import { Code } from "@/types/base/code/code";
import {
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import query from "@/Utils/request/query";

/** The code of a test, as the unique codes endpoint returns it. */
export type TestCode = Pick<Code, "code"> & Partial<Pick<Code, "system">>;

/**
 * One kind of test the patient had, however often it was repeated. Or one
 * report that has no test code, which nothing says is a repeat of another.
 */
export interface DiagnosticReportTest {
  /** The {@link testToken} of its code, or the id of the report without one. */
  key: string;
  /** Absent for a report without a test code. */
  code?: Code;
  /** The test's most recent report, once known. */
  latest?: DiagnosticReportRead;
  /** How many reports the test has, when every report was fetched. */
  count?: number;
}

/** The FHIR token search form of a code, `system|code`. */
export function testToken(code: TestCode) {
  return `${code.system ?? ""}|${code.code}`;
}

/** The code a {@link testToken} stands for. */
export function parseTestToken(token: string): TestCode | undefined {
  const separator = token.indexOf("|");
  if (separator < 0) return undefined;
  const code = token.slice(separator + 1);
  if (!code) return undefined;
  return { system: token.slice(0, separator) || undefined, code };
}

export function isReportOfTest(
  report: Pick<DiagnosticReportRead, "code">,
  code: TestCode,
) {
  return (
    !!report.code &&
    report.code.code === code.code &&
    (report.code.system || undefined) === (code.system || undefined)
  );
}

/**
 * Query params that narrow the report list to one test. A server without the
 * code filters ignores them, so callers must also check the reports they get
 * with {@link isReportOfTest}.
 */
export function testQueryParams(code?: TestCode) {
  return code
    ? { code: code.code, code_system: code.system || undefined }
    : undefined;
}

/** The test's name, or undefined for a report without one of its own. */
export function testLabel({
  code,
  latest,
}: {
  code?: TestCode & { display?: string };
  latest?: DiagnosticReportRead;
}) {
  return code
    ? code.display || code.code
    : latest?.service_request?.title || undefined;
}

/**
 * Most patients' recent reports cover every test they had, so one page of
 * them usually tells the latest report of each test without a request per
 * test. It is also the only source of reports without a test code, which the
 * unique codes endpoint leaves out.
 */
const RECENT_REPORTS = 50;

interface UseDiagnosticReportTestsOptions {
  patientId: string;
  encounterId?: string;
  status?: DiagnosticReportStatus;
  enabled?: boolean;
}

/**
 * The tests of a patient (or of one encounter), each with its latest report,
 * most recent first. A test repeated many times is still one entry. Recent
 * reports without a test code are entries of their own, so that the newest
 * result is never missing: only orders whose activity definition lists report
 * codes give their reports one.
 */
export function useDiagnosticReportTests({
  patientId,
  encounterId,
  status,
  enabled = true,
}: UseDiagnosticReportTestsOptions) {
  const pathParams = { patient_external_id: patientId };
  const filters = { encounter: encounterId, status };

  const codes = useQuery({
    queryKey: ["diagnosticReportCodes", patientId, filters],
    queryFn: query(diagnosticReportApi.listUniqueReportCodes, {
      pathParams,
      queryParams: filters,
      silent: true,
    }),
    enabled: enabled && !!patientId,
  });

  const recent = useQuery({
    queryKey: ["diagnosticReports", patientId, filters, "recent"],
    queryFn: query(diagnosticReportApi.listDiagnosticReports, {
      pathParams,
      queryParams: {
        ...filters,
        ordering: "-created_date",
        limit: RECENT_REPORTS,
      },
      silent: true,
    }),
    enabled: enabled && !!patientId,
  });

  const latestByTest = new Map<string, DiagnosticReportRead>();
  const countByTest = new Map<string, number>();
  const uncoded: DiagnosticReportTest[] = [];
  for (const report of recent.data?.results ?? []) {
    if (!report.code) {
      uncoded.push({ key: report.id, latest: report, count: 1 });
      continue;
    }
    const key = testToken(report.code);
    if (!latestByTest.has(key)) latestByTest.set(key, report);
    countByTest.set(key, (countByTest.get(key) ?? 0) + 1);
  }
  // The recent page holds every report when it is not full, so a test missing
  // from it has none left to find.
  const recentIsComplete =
    !!recent.data && recent.data.results.length >= recent.data.count;
  const unseen = recent.data
    ? (codes.data ?? []).filter(
        (code) => !recentIsComplete && !latestByTest.has(testToken(code)),
      )
    : [];

  const older = useQueries({
    queries: unseen.map((code) => ({
      queryKey: [
        "diagnosticReports",
        patientId,
        filters,
        "latest",
        testToken(code),
      ],
      queryFn: query(diagnosticReportApi.listDiagnosticReports, {
        pathParams,
        queryParams: {
          ...filters,
          ...testQueryParams(code),
          ordering: "-created_date",
          limit: 1,
        },
        silent: true,
      }),
      select: (page: { results: DiagnosticReportRead[] }) =>
        page.results.find((report) => isReportOfTest(report, code)) ?? null,
      enabled,
    })),
  });
  unseen.forEach((code, index) => {
    const latest = older[index]?.data;
    if (latest) latestByTest.set(testToken(code), latest);
  });

  const coded: DiagnosticReportTest[] = (codes.data ?? []).map((code) => ({
    key: testToken(code),
    code,
    latest: latestByTest.get(testToken(code)),
    count: recentIsComplete ? countByTest.get(testToken(code)) : undefined,
  }));
  const tests = [...coded, ...uncoded].sort((a, b) => {
    if (a.latest && b.latest) {
      return b.latest.created_date.localeCompare(a.latest.created_date);
    }
    if (a.latest || b.latest) return a.latest ? -1 : 1;
    return (testLabel(a) ?? "").localeCompare(testLabel(b) ?? "");
  });

  const isLoading =
    codes.isLoading ||
    recent.isLoading ||
    older.some((result) => result.isLoading);

  return {
    tests,
    /** Whether any report has a test code, so that grouping means something. */
    hasCodes: coded.length > 0,
    /** Older reports without a test code may exist that `tests` leaves out. */
    mayMissUncoded: !!recent.data && !recentIsComplete,
    recentReports: recent.data?.results ?? [],
    isLoading,
    isError: codes.isError || recent.isError,
    isFetching: codes.isFetching || recent.isFetching,
    refetch: () => {
      codes.refetch();
      recent.refetch();
    },
  };
}
