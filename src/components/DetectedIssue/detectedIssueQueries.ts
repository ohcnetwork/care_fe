import { QueryClient, useQueries } from "@tanstack/react-query";

import {
  DETECTED_ISSUE_CLOSED_STATUSES,
  DETECTED_ISSUE_OPEN_STATUSES,
  DETECTED_ISSUE_SEVERITIES,
  DetectedIssueRead,
  DetectedIssueStatus,
} from "@/types/emr/detectedIssue/detectedIssue";
import detectedIssueApi from "@/types/emr/detectedIssue/detectedIssueApi";
import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";

/**
 * The list endpoint filters one status at a time, so each view reads one page
 * per status. A page this large holds every open issue of a real encounter.
 */
export const DETECTED_ISSUE_PAGE_SIZE = 100;

export type DetectedIssueView = "open" | "closed";

const VIEW_STATUSES: Record<DetectedIssueView, readonly DetectedIssueStatus[]> =
  {
    open: DETECTED_ISSUE_OPEN_STATUSES,
    closed: DETECTED_ISSUE_CLOSED_STATUSES,
  };

export const detectedIssueKeys = {
  patient: (patientId: string) => ["detected-issues", patientId] as const,
  list: (patientId: string, encounterId: string, status: DetectedIssueStatus) =>
    ["detected-issues", patientId, "list", encounterId, status] as const,
  detail: (patientId: string, issueId: string) =>
    ["detected-issues", patientId, "detail", issueId] as const,
  resource: (patientId: string, issueId: string, resourceId: string) =>
    [
      "detected-issues",
      patientId,
      "detail",
      issueId,
      "resource",
      resourceId,
    ] as const,
};

/** Lists and open details of a patient share one prefix; refresh them together. */
export function invalidateDetectedIssues(
  client: QueryClient,
  patientId: string,
) {
  return client.invalidateQueries({
    queryKey: detectedIssueKeys.patient(patientId),
  });
}

/** Open issues lead with the most severe; history leads with the latest change. */
function sortIssues(issues: DetectedIssueRead[], view: DetectedIssueView) {
  return [...issues].sort((a, b) => {
    if (view === "closed")
      return b.modified_date.localeCompare(a.modified_date);
    return (
      DETECTED_ISSUE_SEVERITIES.indexOf(a.severity) -
        DETECTED_ISSUE_SEVERITIES.indexOf(b.severity) ||
      b.created_date.localeCompare(a.created_date)
    );
  });
}

export interface DetectedIssueListState {
  issues: DetectedIssueRead[];
  /**
   * Every issue in the view, including those past the first page. Zero when
   * a request failed: a total of the statuses that did load would mislead.
   */
  count: number;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  /** The server refused the list: the user cannot read detected issues. */
  isDenied: boolean;
  /** The server has no such endpoint: it predates detected issues. */
  isUnavailable: boolean;
  refetch: () => void;
}

export function useDetectedIssueList({
  patientId,
  encounterId,
  view,
  enabled = true,
}: {
  patientId: string;
  encounterId: string;
  view: DetectedIssueView;
  enabled?: boolean;
}): DetectedIssueListState {
  return useQueries({
    queries: VIEW_STATUSES[view].map((status) => ({
      queryKey: detectedIssueKeys.list(patientId, encounterId, status),
      queryFn: query(detectedIssueApi.list, {
        pathParams: { patientId },
        queryParams: {
          encounter: encounterId,
          status,
          ordering: "-created_date",
          limit: DETECTED_ISSUE_PAGE_SIZE,
        },
        silent: true,
      }),
      enabled,
      retry: false,
    })),
    combine: (results) => {
      const isError = results.some((result) => result.isError);
      const failedWith = (status: number) =>
        results.some(
          (result) =>
            result.error instanceof HTTPError && result.error.status === status,
        );
      return {
        // A partial list would hide issues without saying so.
        issues: isError
          ? []
          : sortIssues(
              results.flatMap((result) => result.data?.results ?? []),
              view,
            ),
        count: isError
          ? 0
          : results.reduce((sum, result) => sum + (result.data?.count ?? 0), 0),
        isLoading: results.some((result) => result.isLoading),
        isFetching: results.some((result) => result.isFetching),
        isError,
        isDenied: failedWith(403),
        isUnavailable: failedWith(404),
        refetch: () => results.forEach((result) => void result.refetch()),
      };
    },
  });
}
