import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import type { Code } from "@/types/base/code/code";
import {
  type ObservationListRead,
  ObservationStatus,
} from "@/types/emr/observation/observation";
import observationApi from "@/types/emr/observation/observationApi";
import query from "@/Utils/request/query";

import { shouldLoadMore } from "./plotData";

const PAGE_SIZE = 100;
/** Stops loading after this many pages, so a long history cannot load without end. */
const MAX_PAGES = 20;

// Amended results replace final ones, so both are charted.
const RESULT_STATUSES = [
  ObservationStatus.FINAL,
  ObservationStatus.AMENDED,
].join(",");

interface UsePlotObservationsOptions {
  patientId: string;
  /** Limits readings to this encounter. Omit to load the patient's readings. */
  encounterId?: string;
  /** Every code of the plot, so the whole plot loads with one list. */
  codes: Code[];
  /**
   * The earliest reading to load, or a function that works it out from the
   * first page (to pick a window from the readings themselves). It is not
   * part of the query key: every window shares the loaded pages, so a wider
   * window only loads more of them.
   */
  windowStart?:
    number | ((firstPage: ObservationListRead[]) => number | undefined);
  enabled?: boolean;
}

/**
 * Loads the readings of a plot page by page until the start of the window
 * (or every reading, when the window has no start), up to {@link MAX_PAGES}.
 */
export function usePlotObservations({
  patientId,
  encounterId,
  codes,
  windowStart,
  enabled = true,
}: UsePlotObservationsOptions) {
  const codesParam = [...new Set(codes.map((code) => code.code))]
    .sort()
    .join(",");

  const infinite = query.infinite(observationApi.list, {
    pathParams: { patientId },
    queryParams: {
      codes: codesParam,
      status: RESULT_STATUSES,
      ...(encounterId ? { encounter: encounterId } : {}),
    },
    pageSize: PAGE_SIZE,
  });

  const startOf = (firstPage: ObservationListRead[]) =>
    typeof windowStart === "function" ? windowStart(firstPage) : windowStart;

  // Next pages follow the current window: TanStack Query works out
  // `hasNextPage` again with these options on every render.
  const result = useInfiniteQuery({
    queryKey: ["plot-observations", patientId, encounterId, codesParam],
    ...infinite,
    getNextPageParam: (lastPage, allPages, lastOffset) =>
      allPages.length < MAX_PAGES &&
      shouldLoadMore(lastPage.results, startOf(allPages[0].results))
        ? infinite.getNextPageParam(lastPage, allPages, lastOffset)
        : undefined,
    enabled: enabled && !!codesParam,
  });

  const {
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isError,
    fetchNextPage,
  } = result;

  // Not while the loaded pages are being read again: asking for the next
  // page then would stop that and start it over.
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) fetchNextPage();
  }, [hasNextPage, isFetching, isError, fetchNextPage]);

  const pages = result.data?.pages ?? [];
  // A reading recorded while the pages load moves the rest down the list, so
  // one can come on two pages. It is one reading, and counts once in a total.
  const seen = new Set<string>();
  const observations = pages
    .flatMap((page) => page.results)
    .filter((observation) => {
      if (seen.has(observation.id)) return false;
      seen.add(observation.id);
      return true;
    });
  const lastPage = pages.at(-1);
  const firstPage = pages[0]?.results;

  return {
    ...result,
    observations,
    /** The most recently modified readings; undefined until loaded. */
    firstPage,
    /** Still loading pages inside the window. */
    isLoadingMore: isFetchingNextPage || (!!hasNextPage && !isError),
    /** The page limit was reached before the start of the window. */
    isTruncated:
      pages.length >= MAX_PAGES &&
      !!lastPage &&
      observations.length < lastPage.count &&
      shouldLoadMore(lastPage.results, startOf(firstPage ?? [])),
  };
}
