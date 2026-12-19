import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useCurrentLocation } from "@/lib/router/location";
import { navigate } from "@/lib/router/navigate";
import {
  paymentListSearch,
  type PaymentListSearch,
} from "@/lib/router/search/billing";
import { readSearch } from "@/lib/router/search/fields";
import paymentReconciliationApi from "@/types/billing/paymentReconciliation/paymentReconciliationApi";
import { previousHref } from "@/Utils/navigationTrail";
import query from "@/Utils/request/query";

import { PAYMENTS_PER_PAGE, paymentListQuery } from "./paymentListQuery";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /**
     * The page of the payment list that a payment opened by its previous /
     * next is on, when it isn't the page the list is on.
     */
    paymentListPage?: number;
  }
}

/** The payments page, of every payment or of one account (`?accountId=`). */
const PAYMENTS_PAGE = /^\/facility\/([^/]+)\/billing\/payments\/?$/;
/** An account's Payments tab. */
const ACCOUNT_PAYMENTS_TAB =
  /^\/facility\/([^/]+)\/billing\/account\/([^/]+)\/payments\/?$/;

interface PaymentList {
  accountId?: string;
  search: PaymentListSearch;
}

/**
 * The payment list that the history entry before this one shows, as Back
 * would open it: its account and its search (page, sort and filters).
 */
function listBehind(facilityId: string): PaymentList | undefined {
  const href = previousHref();
  if (!href) return undefined;
  const url = new URL(href, window.location.origin);
  const search = readSearch(
    paymentListSearch,
    Object.fromEntries(url.searchParams.entries()),
  );
  const page = url.pathname.match(PAYMENTS_PAGE);
  if (page?.[1] === facilityId) {
    const accountId = url.searchParams.get("accountId") ?? undefined;
    return { accountId, search };
  }
  const tab = url.pathname.match(ACCOUNT_PAYMENTS_TAB);
  if (tab?.[1] === facilityId) return { accountId: tab[2], search };
  return undefined;
}

export interface PaymentListNavigation {
  /** The payment's place in the list, from 1. */
  position: number;
  total: number;
  previous?: () => void;
  next?: () => void;
  /** Loads what `previous` / `next` will show, ahead of the click. */
  prefetchPrevious: () => void;
  prefetchNext: () => void;
}

/**
 * Previous / next payment in the list the payment was opened from. Nothing
 * when it wasn't opened from a list (a link, a bookmark, a reload, another
 * page), or when that list no longer has it.
 *
 * The list's page is usually still cached, so this costs no request. Its
 * neighbouring page is fetched only to step past the page's first or last
 * payment. A step replaces the history entry: Back still goes to the list.
 */
export function usePaymentListNavigation(
  facilityId: string,
  paymentId: string,
): PaymentListNavigation | undefined {
  const queryClient = useQueryClient();
  // The entry behind stays the list while the steps replace this one.
  const [list] = useState(() => listBehind(facilityId));
  const location = useCurrentLocation();
  const listPage = list?.search.page ?? 1;
  const page = location.state.paymentListPage ?? listPage;

  /** The search of a page: the list's own, for its own page. */
  const searchFor = (target: number): PaymentListSearch =>
    target === listPage || !list
      ? (list?.search ?? {})
      : { ...list.search, page: target };
  const pageQuery = (target: number) =>
    paymentListQuery(facilityId, list?.accountId, searchFor(target));

  const { data } = useQuery({
    ...pageQuery(page),
    enabled: !!list,
    // The list's cached page as it is: no refetch to step through it.
    staleTime: Infinity,
  });

  const results = data?.results ?? [];
  const index = results.findIndex((payment) => payment.id === paymentId);
  if (!list || !data || index === -1) return undefined;

  const pages = Math.ceil(data.count / PAYMENTS_PER_PAGE);
  const open = (id: string, target: number) =>
    navigate({
      to: "/facility/$facilityId/billing/payments/$paymentReconciliationId",
      params: { facilityId, paymentReconciliationId: id },
      replace: true,
      state: { paymentListPage: target },
    });
  const fetchPage = (target: number) =>
    queryClient.query({ ...pageQuery(target), staleTime: Infinity });
  // Prefetches fail quietly: the step itself shows the error, if any.
  const prefetchPage = (target: number) =>
    fetchPage(target).catch(() => undefined);
  const prefetchPayment = (id: string) =>
    queryClient
      .query({
        queryKey: ["paymentReconciliation", id],
        queryFn: query(paymentReconciliationApi.retrievePaymentReconciliation, {
          pathParams: { facilityId, paymentReconciliationId: id },
        }),
        // A pointer that rests on the button doesn't fetch it again and again.
        staleTime: 30_000,
      })
      .catch(() => undefined);

  // A failed page fetch has already shown its error: the step just doesn't
  // happen.
  const previousId = results[index - 1]?.id;
  const nextId = results[index + 1]?.id;
  const hasPrevious = !!previousId || page > 1;
  const hasNext = !!nextId || page < pages;

  return {
    position: (page - 1) * PAYMENTS_PER_PAGE + index + 1,
    total: data.count,
    previous: hasPrevious
      ? async () => {
          if (previousId) return open(previousId, page);
          const previousPage = await fetchPage(page - 1).catch(() => undefined);
          const last = previousPage?.results.at(-1);
          if (last) open(last.id, page - 1);
        }
      : undefined,
    next: hasNext
      ? async () => {
          if (nextId) return open(nextId, page);
          const nextPage = await fetchPage(page + 1).catch(() => undefined);
          const first = nextPage?.results[0];
          if (first) open(first.id, page + 1);
        }
      : undefined,
    prefetchPrevious: () => {
      if (previousId) prefetchPayment(previousId);
      else if (hasPrevious) prefetchPage(page - 1);
    },
    prefetchNext: () => {
      if (nextId) prefetchPayment(nextId);
      else if (hasNext) prefetchPage(page + 1);
    },
  };
}
