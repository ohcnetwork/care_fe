import { useEffect } from "react";

import { useInfiniteList } from "@/hooks/useInfiniteList";
import {
  isReportOfTest,
  TestCode,
  testQueryParams,
  testToken,
} from "@/pages/Encounters/useDiagnosticReportTests";
import {
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import query from "@/Utils/request/query";

interface UseDiagnosticReportListOptions {
  patientId: string;
  encounterId?: string;
  status?: DiagnosticReportStatus;
  /** Lists only this test's reports. */
  code?: TestCode;
  /** Lists only the reports of service requests with this title. */
  requestTitle?: string;
  pageSize: number;
  enabled?: boolean;
  silent?: boolean;
}

/**
 * A patient's (or one encounter's) reports, newest first, page by page.
 *
 * The server cannot filter by title, and one without the code filters sends
 * every report. The list then drops the reports that do not match, and keeps
 * fetching until it has a page of those that do: otherwise a test repeated ten
 * times could look like it ran once, or not at all.
 */
export function useDiagnosticReportList({
  patientId,
  encounterId,
  status,
  code,
  requestTitle,
  pageSize,
  enabled,
  silent,
}: UseDiagnosticReportListOptions) {
  const {
    data,
    hasNextPage,
    isLoading,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    isError,
    fetchNextPage,
    refetch,
    ref,
  } = useInfiniteList({
    queryKey: [
      "infinite-diagnosticReports",
      patientId,
      {
        encounter: encounterId,
        status,
        test: code ? testToken(code) : undefined,
        pageSize,
      },
    ],
    ...query.infinite(diagnosticReportApi.listDiagnosticReports, {
      pathParams: { patient_external_id: patientId },
      queryParams: {
        encounter: encounterId,
        status,
        ordering: "-created_date",
        ...testQueryParams(code),
      },
      pageSize,
      silent,
    }),
    enabled,
  });

  const isMatch = (report: DiagnosticReportRead) =>
    (!code || isReportOfTest(report, code)) &&
    (!requestTitle || report.service_request?.title === requestTitle);

  /** The matching reports of the pages fetched so far. */
  const listReports = (pages = data): DiagnosticReportRead[] => {
    // Offset pages repeat a report added mid-scroll
    const unique = new Map(
      (pages?.results ?? []).map((report) => [report.id, report]),
    );
    return [...unique.values()].filter(isMatch);
  };

  const reports = listReports();
  const isUnfiltered = !!data?.results.some((report) => !isMatch(report));
  // Stops at a failed page: there is no retry limit to end the loop otherwise
  const isFilling =
    isUnfiltered &&
    reports.length < pageSize &&
    hasNextPage &&
    !isFetchNextPageError;

  useEffect(() => {
    if (isFilling && !isFetching) fetchNextPage({ cancelRefetch: false });
  }, [isFilling, isFetching, fetchNextPage]);

  /** Fetches until the list grows, or ends. */
  const loadMore = async () => {
    let result = await fetchNextPage();
    while (
      result.hasNextPage &&
      !result.isError &&
      listReports(result.data).length <= reports.length
    ) {
      result = await fetchNextPage();
    }
  };

  return {
    data,
    reports,
    listReports,
    hasNextPage,
    /** Nothing to show yet. */
    isLoading: isLoading || (isFilling && reports.length === 0),
    /** Some reports are shown, and more of the first page are on the way. */
    isFilling,
    isFetching,
    isFetchingNextPage,
    /** The first reports failed to load, so an empty list proves nothing. */
    isError: isError && reports.length === 0,
    isLoadMoreError: isFetchNextPageError && reports.length > 0,
    retry: () => (isFetchNextPageError ? loadMore() : refetch()),
    fetchNextPage,
    loadMore,
    ref,
  };
}
