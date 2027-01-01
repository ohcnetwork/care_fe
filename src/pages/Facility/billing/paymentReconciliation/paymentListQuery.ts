import { RESULTS_PER_PAGE_LIMIT } from "@/common/constants";

import type { PaymentListSearch } from "@/lib/router/search/billing";
import paymentReconciliationApi from "@/types/billing/paymentReconciliation/paymentReconciliationApi";
import query from "@/Utils/request/query";
import { dateTimeQueryString } from "@/Utils/utils";

/** Payments on a page of the list. */
export const PAYMENTS_PER_PAGE = RESULTS_PER_PAGE_LIMIT;

/** Newest payment first, unless the list's search chooses a sort. */
export const DEFAULT_PAYMENT_ORDERING = "-payment_datetime";

/**
 * A page of the payment list, for its search (`paymentListSearch`, as the
 * list reads it from its URL). The list and the payment detail page's
 * previous / next share it: the same search finds the same cached page.
 */
export function paymentListQuery(
  facilityId: string,
  accountId: string | undefined,
  search: PaymentListSearch,
) {
  return {
    queryKey: ["payments", accountId, search] as const,
    queryFn: query(paymentReconciliationApi.listPaymentReconciliation, {
      pathParams: { facilityId },
      queryParams: {
        account: accountId,
        limit: PAYMENTS_PER_PAGE,
        offset: ((search.page || 1) - 1) * PAYMENTS_PER_PAGE,
        status: search.status,
        created_date_after: search.created_date_after
          ? dateTimeQueryString(new Date(search.created_date_after))
          : undefined,
        created_date_before: search.created_date_before
          ? dateTimeQueryString(new Date(search.created_date_before), true)
          : undefined,
        reconciliation_type: search.reconciliation_type,
        method: search.method,
        location: search.location,
        ordering: search.ordering || DEFAULT_PAYMENT_ORDERING,
        created_by: search.created_by,
      },
    }),
  };
}
