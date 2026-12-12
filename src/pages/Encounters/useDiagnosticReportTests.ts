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

/** One kind of test the patient had, however often it was repeated. */
export interface DiagnosticReportTest {
  /** `system|code`, the FHIR token of the test's code. */
  key: string;
  code: Code;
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

export function testLabel(code: TestCode & { display?: string }) {
  return code.display || code.code;
}

/**
 * Most patients' recent reports cover every test they had, so one page of
 * them usually tells the latest report of each test without a request per test.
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
 * most recent first. A test repeated many times is still one entry.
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
    enabled: enabled && !!patientId && !!codes.data?.length,
  });

  const latestByTest = new Map<string, DiagnosticReportRead>();
  const countByTest = new Map<string, number>();
  for (const report of recent.data?.results ?? []) {
    if (!report.code) continue;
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

  const tests: DiagnosticReportTest[] = (codes.data ?? [])
    .map((code) => ({
      key: testToken(code),
      code,
      latest: latestByTest.get(testToken(code)),
      count: recentIsComplete ? countByTest.get(testToken(code)) : undefined,
    }))
    .sort((a, b) => {
      if (a.latest && b.latest) {
        return b.latest.created_date.localeCompare(a.latest.created_date);
      }
      if (a.latest || b.latest) return a.latest ? -1 : 1;
      return testLabel(a.code).localeCompare(testLabel(b.code));
    });

  const isLoading =
    codes.isLoading ||
    (!!codes.data?.length && recent.isLoading) ||
    older.some((result) => result.isLoading);

  return {
    tests,
    isLoading,
    isError: codes.isError || recent.isError,
    isFetching: codes.isFetching || recent.isFetching,
    refetch: () => {
      codes.refetch();
      recent.refetch();
    },
  };
}
