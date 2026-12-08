import { useMemo } from "react";

import { QueryClient, useQueries, useQuery } from "@tanstack/react-query";

import {
  DETECTED_ISSUE_CLOSED_STATUSES,
  DETECTED_ISSUE_OPEN_STATUSES,
  DETECTED_ISSUE_SEVERITIES,
  DetectedIssueRead,
  DetectedIssueResourceType,
  DetectedIssueRetrieve,
  DetectedIssueStatus,
  isOpenDetectedIssue,
} from "@/types/emr/detectedIssue/detectedIssue";
import detectedIssueApi from "@/types/emr/detectedIssue/detectedIssueApi";
import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";

/**
 * Each view reads one page of all its statuses. A page this large holds every
 * open issue of a real encounter.
 */
export const DETECTED_ISSUE_PAGE_SIZE = 100;

/** The lookup of issues by linked record takes this many record ids. */
const DETECTED_ISSUE_LOOKUP_SIZE = 100;

/**
 * Automated checks (such as an AI check of a new prescription) raise issues a
 * few seconds after the records are saved. A lookup for a new set of records
 * looks again this often, this many times, so their alerts appear on their own.
 */
const AUTOMATED_CHECK_POLL_MS = 3000;
const AUTOMATED_CHECK_POLLS = 10;

export type DetectedIssueView = "open" | "closed";

const VIEW_STATUSES: Record<DetectedIssueView, readonly DetectedIssueStatus[]> =
  {
    open: DETECTED_ISSUE_OPEN_STATUSES,
    closed: DETECTED_ISSUE_CLOSED_STATUSES,
  };

export const detectedIssueKeys = {
  patient: (patientId: string) => ["detected-issues", patientId] as const,
  list: (patientId: string, encounterId: string, view: DetectedIssueView) =>
    ["detected-issues", patientId, "list", encounterId, view] as const,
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
  byResources: (
    patientId: string,
    encounterId: string,
    resourceType: DetectedIssueResourceType,
    resourceIds: readonly string[],
  ) =>
    [
      "detected-issues",
      patientId,
      "by-resources",
      encounterId,
      resourceType,
      resourceIds,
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
function sortIssues<T extends DetectedIssueRead>(
  issues: T[],
  view: DetectedIssueView,
) {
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
  /** Every issue in the view, including those past the first page. */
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
  const result = useQuery({
    queryKey: detectedIssueKeys.list(patientId, encounterId, view),
    queryFn: query(detectedIssueApi.list, {
      pathParams: { patientId },
      queryParams: {
        encounter: encounterId,
        status: VIEW_STATUSES[view].join(","),
        ordering: "-created_date",
        limit: DETECTED_ISSUE_PAGE_SIZE,
      },
      silent: true,
    }),
    enabled,
    retry: false,
  });
  const failedWith = (status: number) =>
    result.error instanceof HTTPError && result.error.status === status;
  const issues = useMemo(
    () => sortIssues(result.data?.results ?? [], view),
    [result.data, view],
  );
  return {
    issues,
    count: result.data?.count ?? 0,
    isLoading: result.isLoading,
    isFetching: result.isFetching,
    isError: result.isError,
    isDenied: failedWith(403),
    isUnavailable: failedWith(404),
    refetch: () => void result.refetch(),
  };
}

/** The open issues that link each record, most severe first. */
export type OpenIssuesByRecord = Readonly<
  Record<string, DetectedIssueRetrieve[]>
>;

/**
 * The open issues of an encounter that link the given records, for a list
 * that shows an alert on each record. A record with no open issue has no
 * entry. When the lookup fails or the server has no such endpoint, no record
 * has an entry: the list shows without alerts.
 */
export function useOpenIssuesByRecord({
  patientId,
  encounterId,
  resourceType,
  resourceIds,
  enabled = true,
}: {
  patientId: string;
  encounterId: string;
  resourceType: DetectedIssueResourceType;
  resourceIds: readonly string[];
  enabled?: boolean;
}): OpenIssuesByRecord {
  // Sorted and without repeats, so that the same records give the same query.
  const ids = [...new Set(resourceIds)].sort();
  const chunks: string[][] = [];
  for (let start = 0; start < ids.length; start += DETECTED_ISSUE_LOOKUP_SIZE)
    chunks.push(ids.slice(start, start + DETECTED_ISSUE_LOOKUP_SIZE));

  return useQueries({
    queries: chunks.map((chunk) => ({
      queryKey: detectedIssueKeys.byResources(
        patientId,
        encounterId,
        resourceType,
        chunk,
      ),
      queryFn: query(detectedIssueApi.byResources, {
        pathParams: { patientId },
        queryParams: { status: DETECTED_ISSUE_OPEN_STATUSES.join(",") },
        body: {
          encounter: encounterId,
          resource_type: resourceType,
          resource_ids: chunk,
        },
        silent: true,
      }),
      enabled,
      retry: false,
      refetchInterval: (query: { state: { dataUpdateCount: number } }) =>
        query.state.dataUpdateCount < AUTOMATED_CHECK_POLLS
          ? AUTOMATED_CHECK_POLL_MS
          : false,
    })),
    combine: (results) => {
      const byRecord: Record<string, DetectedIssueRetrieve[]> = {};
      const open = results
        .flatMap((result) => result.data?.results ?? [])
        .filter((issue) => isOpenDetectedIssue(issue.status));
      for (const issue of sortIssues(open, "open"))
        for (const resource of issue.resources)
          if (resource.resource_type === resourceType)
            (byRecord[resource.resource_id] ??= []).push(issue);
      return byRecord;
    },
  });
}
