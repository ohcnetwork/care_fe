import { CheckedState } from "@/components/ui/checkbox";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { format } from "date-fns";
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpRight,
  ChevronRight,
  Copy,
  EllipsisVertical,
} from "lucide-react";
import {
  Fragment,
  MouseEvent,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Item, ItemContent } from "@/components/ui/item";
import {
  MonetaryDisplay,
  numberFormatter,
} from "@/components/ui/monetary-display";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { TableSkeleton } from "@/components/Common/SkeletonLoading";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/Common/Table";

import useBreakpoints from "@/hooks/useBreakpoints";
import useFilters from "@/hooks/useFilters";
import { navigate } from "@/lib/router/navigate";
import { paymentListSearch } from "@/lib/router/search/billing";

import { RESULTS_PER_PAGE_LIMIT } from "@/common/constants";

import { multiply, toNumber } from "@/Utils/decimal";
import query from "@/Utils/request/query";
import { PaginatedResponse } from "@/Utils/request/types";
import { dateQueryString, dateTimeQueryString } from "@/Utils/utils";
import { ButtonLink } from "@/components/Common/ButtonLink";
import UserSelector from "@/components/Common/UserSelector";
import MultiFilter from "@/components/ui/multi-filter/MultiFilter";
import {
  dateFilter,
  locationFilter,
  paymentMethodFilter,
  paymentStatusFilter,
  paymentTypeFilter,
} from "@/components/ui/multi-filter/filterConfigs";
import {
  FilterDateRange,
  longDateRangeOptions,
} from "@/components/ui/multi-filter/utils/Utils";
import useMultiFilterState from "@/components/ui/multi-filter/utils/useMultiFilterState";
import {
  getPaymentTypeLabelKey,
  PAYMENT_RECONCILIATION_METHOD_MAP,
  PAYMENT_RECONCILIATION_STATUS_COLORS,
  PaymentReconciliationBase,
  PaymentReconciliationRead,
  PaymentReconciliationStatus,
} from "@/types/billing/paymentReconciliation/paymentReconciliation";
import paymentReconciliationApi from "@/types/billing/paymentReconciliation/paymentReconciliationApi";
import { LocationRead } from "@/types/location/location";
import locationApi from "@/types/location/locationApi";
import { UserReadMinimal } from "@/types/user/user";
import userApi from "@/types/user/userApi";
import ChangePaymentAccountSheet from "./ChangePaymentAccountSheet";

const SORT_OPTIONS = {
  "-payment_datetime": "sort_by_latest_payment",
  payment_datetime: "sort_by_oldest_payment",
  "-created_date": "sort_by_latest_created",
  created_date: "sort_by_oldest_created",
};

/** The same orderings, grouped by the date they sort on, for the header. */
const SORT_GROUPS: {
  label: string;
  options: (keyof typeof SORT_OPTIONS)[];
}[] = [
  { label: "payment_date", options: ["-payment_datetime", "payment_datetime"] },
  { label: "entry_date", options: ["-created_date", "created_date"] },
];

const NOT_COUNTED_STATUSES = [
  PaymentReconciliationStatus.cancelled,
  PaymentReconciliationStatus.entered_in_error,
];

const MOVABLE_PAYMENT_STATUSES = [
  PaymentReconciliationStatus.active,
  PaymentReconciliationStatus.draft,
];

/**
 * Why a payment can't be moved to another account, mirroring the backend
 * validations on `payment_reconciliation/change_account`. Returns `null` when
 * the payment can be moved.
 */
const getChangeAccountBlocker = (payment: PaymentReconciliationRead) => {
  if (payment.target_invoice) {
    return "payment_against_invoice_cannot_change_account";
  }
  if (!MOVABLE_PAYMENT_STATUSES.includes(payment.status)) {
    return "only_active_or_draft_payments_can_change_account";
  }
  return null;
};

export default function PaymentsData({
  facilityId,
  accountId,
  patientId,
  hideAccountColumn = false,
  canChangeAccount = false,
}: {
  facilityId: string;
  accountId?: string;
  patientId?: string;
  hideAccountColumn?: boolean;
  /**
   * Whether the user may move payments to another account. Mirrors the
   * backend's `can_write_payment_reconciliation_in_facility` check.
   */
  canChangeAccount?: boolean;
}) {
  const { t } = useTranslation();
  // Phones and tablets (below lg) get the list: the table needs a laptop's
  // width beside the sidebar.
  const isMobile = useBreakpoints({ default: true, lg: false });
  // The payment whose details the mobile ⋯ drawer shows.
  const [detailsPayment, setDetailsPayment] =
    useState<PaymentReconciliationRead>();
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Counts the drawer's openings, so a copy that finishes late closes only
  // the drawer it was started from, not one opened since (even the same
  // payment's).
  const detailsSession = useRef(0);
  const [createdBy, setCreatedBy] = useState<UserReadMinimal | undefined>(
    undefined,
  );
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [isChangeAccountOpen, setIsChangeAccountOpen] = useState(false);
  const { qParams, updateQuery, Pagination, resultsPerPage } = useFilters({
    schema: paymentListSearch,
    limit: RESULTS_PER_PAGE_LIMIT,
  });

  useEffect(() => {
    updateQuery({ ordering: "-payment_datetime" });
  }, []);

  // Resolve created_by_username from URL to user object
  const { data: selectedUser } = useQuery({
    queryKey: ["user", qParams.created_by_username],
    queryFn: query(userApi.get, {
      pathParams: { username: qParams.created_by_username ?? "" },
    }),
    enabled: !!qParams.created_by_username && !createdBy,
  });

  useEffect(() => {
    if (selectedUser && qParams.created_by_username) {
      setCreatedBy(selectedUser);
      updateQuery({ created_by: selectedUser.id });
    }
  }, [selectedUser]);

  useEffect(() => {
    if (createdBy && !qParams.created_by) {
      setCreatedBy(undefined);
    }
  }, [qParams.created_by]);

  // The location in the URL (a reload or a shared link), so the toolbar shows
  // the filter the list uses and it can be cleared.
  const { data: urlLocation } = useQuery({
    queryKey: ["location", facilityId, qParams.location],
    queryFn: query(locationApi.get, {
      pathParams: { facility_id: facilityId, id: qParams.location ?? "" },
    }),
    enabled: !!qParams.location,
  });

  const {
    data: response,
    isLoading,
    isPlaceholderData,
  } = useQuery({
    queryKey: ["payments", accountId, qParams],
    // A new page, sort or filter keeps the current list (dimmed, below) and
    // its pagination until it arrives, rather than drop to a skeleton: on a
    // slow connection that is seconds of a blank list and a jumping page.
    // Never another account's payments.
    placeholderData: (
      previous: PaginatedResponse<PaymentReconciliationBase> | undefined,
      previousQuery,
    ) => (previousQuery?.queryKey[1] === accountId ? previous : undefined),
    queryFn: query(paymentReconciliationApi.listPaymentReconciliation, {
      pathParams: { facilityId },
      queryParams: {
        account: accountId,
        limit: resultsPerPage,
        offset: ((qParams.page || 1) - 1) * resultsPerPage,
        status: qParams.status,
        created_date_after: qParams.created_date_after
          ? dateTimeQueryString(new Date(qParams.created_date_after))
          : undefined,
        created_date_before: qParams.created_date_before
          ? dateTimeQueryString(new Date(qParams.created_date_before), true)
          : undefined,
        reconciliation_type: qParams.reconciliation_type,
        method: qParams.method,
        location: qParams.location,
        ordering: qParams.ordering,
        created_by: qParams.created_by,
      },
    }),
  });

  const payments = useMemo(
    () => (response?.results as PaymentReconciliationRead[]) || [],
    [response?.results],
  );

  const showSelection = canChangeAccount && !!patientId && !!accountId;

  const movablePayments = payments.filter(
    (payment) => !getChangeAccountBlocker(payment),
  );
  const allMovableSelected =
    movablePayments.length > 0 &&
    movablePayments.every((payment) => selectedItems.has(payment.id));

  const selectedPayments = payments.filter((p) => selectedItems.has(p.id));
  // On a phone a disabled checkbox can't say why (its tooltip needs a
  // hover), so the list offers selection only when a payment on the page can
  // be moved.
  const showMobileSelection = showSelection && movablePayments.length > 0;

  useEffect(() => {
    if (!payments.length) {
      if (selectedItems.size > 0) {
        setSelectedItems(new Set());
      }
      return;
    }

    const validIds = new Set(
      payments
        .filter((payment) => !getChangeAccountBlocker(payment))
        .map((payment) => payment.id),
    );
    setSelectedItems((prev) => {
      const next = new Set([...prev].filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [payments, selectedItems.size]);

  const handleSelectItem = (id: string, checked: boolean) => {
    setSelectedItems((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedItems(new Set(movablePayments.map((p) => p.id)));
    } else {
      setSelectedItems(new Set());
    }
  };

  const filters = [
    paymentStatusFilter("status"),
    paymentTypeFilter("reconciliation_type"),
    paymentMethodFilter("method"),
    locationFilter("location"),
    dateFilter("created_date", t("date"), longDateRangeOptions),
  ];

  const onFilterUpdate = (filterQuery: Record<string, unknown>) => {
    let query = { ...filterQuery };
    for (const [key, value] of Object.entries(filterQuery)) {
      switch (key) {
        case "created_date":
          {
            const dateRange = value as FilterDateRange;
            query = {
              ...query,
              created_date: undefined,
              created_date_after: dateRange?.from
                ? dateQueryString(dateRange?.from as Date)
                : undefined,
              created_date_before: dateRange?.to
                ? dateQueryString(dateRange?.to as Date)
                : undefined,
            };
          }
          break;
        case "location":
          {
            // value can be LocationRead (single mode) or LocationRead[] (multi mode)
            const locationValue = value as LocationRead | LocationRead[];
            const locationId = Array.isArray(locationValue)
              ? locationValue[0]?.id
              : (locationValue as LocationRead)?.id;
            query = {
              ...query,
              location: locationId || undefined,
            };
          }
          break;
      }
    }
    updateQuery(query);
  };

  const {
    selectedFilters,
    handleFilterChange,
    handleOperationChange,
    handleClearAll,
    handleClearFilter,
  } = useMultiFilterState(filters, onFilterUpdate, {
    ...qParams,
    created_date:
      qParams.created_date_after || qParams.created_date_before
        ? {
            from: qParams.created_date_after
              ? new Date(qParams.created_date_after)
              : undefined,
            to: qParams.created_date_before
              ? new Date(qParams.created_date_before)
              : undefined,
          }
        : undefined,
    status: qParams.status ? [qParams.status] : undefined,
    reconciliation_type: qParams.reconciliation_type
      ? [qParams.reconciliation_type]
      : undefined,
    method: qParams.method ? [qParams.method] : undefined,
    // While the URL's location loads, leave the filter as it is: a location
    // just picked stays shown.
    location: urlLocation ? [urlLocation] : qParams.location ? undefined : [],
  });

  // The date column follows the sort: the payment's date, or when it was
  // entered when sorted by that. Its heading is "Date" either way.
  const ordering = qParams.ordering || "-payment_datetime";
  const byEntryDate = ordering.replace(/^-/, "") === "created_date";
  const newestFirst = ordering.startsWith("-");
  const SortIcon = newestFirst ? ArrowDown : ArrowUp;
  const dateOf = (payment: PaymentReconciliationRead) =>
    byEntryDate ? payment.created_date : payment.payment_datetime;

  const openPayment = (payment: PaymentReconciliationRead) =>
    navigate({
      to: "/facility/$facilityId/billing/payments/$paymentReconciliationId",
      params: { facilityId, paymentReconciliationId: payment.id },
    });

  /** Copies the ID, and says whether it was copied. */
  const copyPaymentId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      toast.success(t("copied_to_clipboard"));
      return true;
    } catch {
      toast.error(t("copy_payment_id_failed"));
      return false;
    }
  };

  /** Cancelled and entered-in-error payments don't count towards totals. */
  const isNotCounted = (payment: PaymentReconciliationRead) =>
    NOT_COUNTED_STATUSES.includes(payment.status);

  const typeLabel = (payment: PaymentReconciliationRead) =>
    t(
      getPaymentTypeLabelKey(
        payment.reconciliation_type,
        payment.is_credit_note,
      ),
    );

  // Only the exceptions (draft, cancelled, entered in error) carry a status:
  // active is the norm, and a badge on every row would hide them. As the
  // other status badges (referrals, detected issues): the status's color
  // with a dot, and its name.
  const renderStatus = (payment: PaymentReconciliationRead) =>
    payment.status === PaymentReconciliationStatus.active ? null : (
      <Badge
        variant={PAYMENT_RECONCILIATION_STATUS_COLORS[payment.status]}
        size="sm"
        dot
        className="shrink-0"
      >
        {t(payment.status)}
      </Badge>
    );

  /** Credit notes (outgoing transfers) are money out. */
  const signedAmount = (payment: PaymentReconciliationRead) =>
    multiply(payment.amount, payment.is_credit_note ? -1 : 1);
  const renderAmount = (payment: PaymentReconciliationRead) => (
    <MonetaryDisplay amount={signedAmount(payment)} />
  );

  const renderCheckbox = (payment: PaymentReconciliationRead) => {
    const changeAccountBlocker = getChangeAccountBlocker(payment);
    return changeAccountBlocker ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <Checkbox
              checked={false}
              disabled
              aria-label={t(changeAccountBlocker)}
            />
          </span>
        </TooltipTrigger>
        <TooltipContent>{t(changeAccountBlocker)}</TooltipContent>
      </Tooltip>
    ) : (
      <Checkbox
        checked={selectedItems.has(payment.id)}
        onCheckedChange={(checked: CheckedState) =>
          handleSelectItem(payment.id, checked === true)
        }
        aria-label={t("select_item")}
      />
    );
  };

  const formatDate = (date?: string) =>
    date ? format(new Date(date), "d MMM yyyy") : "—";
  const formatTime = (date?: string) =>
    date ? format(new Date(date), "h:mm a") : undefined;

  const stopRowClick = (event: MouseEvent) => event.stopPropagation();
  // The link's text, underlined; it and its arrow follow the link's hover.
  const linkText =
    "min-w-0 underline decoration-strong-border underline-offset-4 group-hover/link:text-primary group-hover/link:decoration-current";
  // Shown on hover or keyboard focus, after the link: in the cell's spare
  // room, or, on a link as wide as its cell, over the padding between the
  // cells, which the link's 8px end margin (pe-2) widens enough for it.
  // Nothing moves when it shows.
  const linkArrow = (
    <ArrowUpRight
      aria-hidden="true"
      className="absolute start-full ms-1 size-3.5 shrink-0 text-primary opacity-0 transition-opacity group-hover/link:opacity-100 group-focus-visible/link:opacity-100"
    />
  );

  const headerLabel = (main: string, sub?: string) => (
    <div className="flex flex-col">
      <span className="font-semibold">{main}</span>
      {sub && (
        <span className="text-sm font-normal text-muted-foreground">{sub}</span>
      )}
    </div>
  );

  const typeSub = (payment: PaymentReconciliationRead) =>
    [
      PAYMENT_RECONCILIATION_METHOD_MAP[payment.method],
      hideAccountColumn && t(payment.issuer_type),
    ]
      .filter(Boolean)
      .join(" · ");

  // A muted header, as in the medication request table. No lines between
  // the columns: each row reads as one, and opens the payment, all across.
  // Every cell is two lines at most: the invoice link has its cell to itself,
  // and the payment ID sits under the date and time, away from it. Below
  // 64rem the type, invoice, date and amount are as wide as their content, a
  // step wider as the table grows (48rem, 56rem); from 64rem they take a share
  // of the table, so the extra room goes to every column, not only the
  // account (or the type, without it), which takes the rest. The rows' 12px
  // padding keeps the links' and the copy button's 40px hit areas inside them.
  const cellPadding = "px-2 @4xl:px-3";
  const headCell = cn(
    "bg-muted-background h-auto py-2 whitespace-normal align-top",
    cellPadding,
  );
  const bodyCell = cn("py-3 align-top", cellPadding);

  const desktopTable = (
    <div className="@container">
      <Table className="bg-background table-fixed" aria-label={t("payments")}>
        <TableHeader>
          <TableRow>
            {showSelection && (
              <TableHead className={cn(headCell, "w-10")}>
                <Checkbox
                  checked={
                    allMovableSelected
                      ? true
                      : selectedItems.size > 0
                        ? "indeterminate"
                        : false
                  }
                  disabled={!movablePayments.length}
                  onCheckedChange={(checked: CheckedState) =>
                    handleSelectAll(checked === true)
                  }
                  aria-label={t("select_all")}
                />
              </TableHead>
            )}
            {!hideAccountColumn && (
              <TableHead className={headCell}>
                {headerLabel(t("account"), t("issuer_type"))}
              </TableHead>
            )}
            <TableHead
              className={cn(
                headCell,
                !hideAccountColumn && "w-36 @4xl:w-52 @5xl:w-1/5",
              )}
            >
              {headerLabel(
                `${t("type")} · ${t("status")}`,
                hideAccountColumn
                  ? `${t("method")} · ${t("issuer_type")}`
                  : t("method"),
              )}
            </TableHead>
            <TableHead className={cn(headCell, "w-36 @4xl:w-40 @5xl:w-1/6")}>
              {headerLabel(t("invoice"))}
            </TableHead>
            <TableHead
              className={cn(headCell, "w-32 @3xl:w-44 @5xl:w-1/6")}
              aria-sort={newestFirst ? "descending" : "ascending"}
            >
              <div className="flex flex-col">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="-mx-1 flex items-start gap-1.5 self-start rounded-sm px-1 font-semibold outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50"
                      aria-label={`${t("date")}, ${t("sort_by")}: ${t(SORT_OPTIONS[ordering as keyof typeof SORT_OPTIONS] ?? "")}`}
                    >
                      {t("date")}
                      <SortIcon
                        aria-hidden="true"
                        className="mt-0.5 size-3.5 shrink-0 text-primary"
                      />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuRadioGroup
                      value={qParams.ordering || ""}
                      onValueChange={(value) =>
                        updateQuery({ ordering: value as string })
                      }
                    >
                      {SORT_GROUPS.map(({ label, options }, index) => (
                        <Fragment key={label}>
                          {index > 0 && <DropdownMenuSeparator />}
                          <DropdownMenuGroup>
                            <DropdownMenuLabel>{t(label)}</DropdownMenuLabel>
                            {options.map((value) => (
                              <DropdownMenuRadioItem key={value} value={value}>
                                {t(SORT_OPTIONS[value])}
                              </DropdownMenuRadioItem>
                            ))}
                          </DropdownMenuGroup>
                        </Fragment>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
                <span className="text-sm font-normal text-muted-foreground">
                  {t("payment_id")}
                </span>
              </div>
            </TableHead>
            <TableHead className={cn(headCell, "w-28 text-right @4xl:w-32")}>
              {headerLabel(t("amount"))}
            </TableHead>
            <TableHead className="bg-muted-background h-auto w-14 py-2 align-top">
              <span className="sr-only">{t("view")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {payments.map((payment) => {
            const notCounted = isNotCounted(payment);
            const date = dateOf(payment);
            const time = formatTime(date);
            return (
              <TableRow
                key={payment.id}
                // The chevron is the link to the payment for the keyboard and
                // screen readers; the row is a larger target for the pointer.
                onClick={() => {
                  if (window.getSelection()?.toString()) return;
                  openPayment(payment);
                }}
                className={cn(
                  "hover:bg-soft-background cursor-pointer",
                  selectedItems.has(payment.id) && "bg-primary/5",
                )}
              >
                {showSelection && (
                  <TableCell className={bodyCell} onClick={stopRowClick}>
                    {renderCheckbox(payment)}
                  </TableCell>
                )}
                {!hideAccountColumn && (
                  <TableCell className={bodyCell}>
                    <div className="flex min-w-0 flex-col pe-2">
                      <Link
                        to="/facility/$facilityId/billing/account/$accountId"
                        params={{ facilityId, accountId: payment.account?.id }}
                        title={payment.account?.name}
                        onClick={stopRowClick}
                        className="group/link hit-area-y-2 flex max-w-full items-center gap-1 self-start rounded-sm text-base font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        {/* Wraps to a second line rather than hide the name. */}
                        <span
                          className={cn(
                            linkText,
                            "line-clamp-2 whitespace-normal wrap-break-word",
                          )}
                        >
                          {payment.account?.name}
                        </span>
                        {linkArrow}
                      </Link>
                      <span className="truncate text-sm text-muted-foreground">
                        {t(payment.issuer_type)}
                      </span>
                    </div>
                  </TableCell>
                )}
                <TableCell className={bodyCell}>
                  <div className="flex min-w-0 flex-col">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span className="truncate" title={typeLabel(payment)}>
                        {typeLabel(payment)}
                      </span>
                      {renderStatus(payment)}
                    </div>
                    <span
                      className="truncate text-sm text-muted-foreground"
                      title={typeSub(payment)}
                    >
                      {typeSub(payment)}
                    </span>
                  </div>
                </TableCell>
                <TableCell className={bodyCell}>
                  <div className="flex min-w-0 pe-2">
                    {payment.target_invoice ? (
                      <Link
                        to="/facility/$facilityId/billing/invoices/$invoiceId"
                        params={{
                          facilityId,
                          invoiceId: payment.target_invoice.id,
                        }}
                        title={
                          payment.target_invoice.number || t("view_invoice")
                        }
                        onClick={stopRowClick}
                        className="group/link hit-area-y-2 inline-flex max-w-full items-center gap-1 rounded-sm align-top text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        <span className={cn(linkText, "truncate")}>
                          {payment.target_invoice.number || t("view_invoice")}
                        </span>
                        {linkArrow}
                      </Link>
                    ) : (
                      <span className="text-base text-muted-foreground">—</span>
                    )}
                  </div>
                </TableCell>
                <TableCell className={bodyCell}>
                  <div className="flex min-w-0 flex-col">
                    {/* The time beside the date; under it only when the
                        column is too narrow for both. */}
                    <div className="flex flex-wrap gap-x-2">
                      <span>{formatDate(date)}</span>
                      {time && (
                        <span className="text-muted-foreground">{time}</span>
                      )}
                    </div>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {/* 24px tall, laid out at the line's height and in line
                            with the date; 40px to hit, as the links. */}
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="group/copy hit-area-y-2 -my-0.5 -ms-1.5 h-6 min-w-0 gap-1 self-start px-1.5 font-mono text-sm font-normal text-muted-foreground"
                          onClick={(event) => {
                            event.stopPropagation();
                            copyPaymentId(payment.id);
                          }}
                        >
                          {payment.id.slice(0, 8)}
                          <span className="sr-only">
                            {t("copy_payment_id")}
                          </span>
                          <Copy
                            aria-hidden="true"
                            // On the button's own hover or focus; always on a
                            // touch screen, which has no hover.
                            className="size-3.5 opacity-0 transition-opacity group-hover/copy:opacity-100 group-focus-visible/copy:opacity-100 pointer-coarse:opacity-100"
                          />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent className="font-mono">
                        {payment.id}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </TableCell>
                {/* Centred in the row, with "Not counted" under it as one block. */}
                <TableCell className={cn(bodyCell, "text-right align-middle")}>
                  <div className="flex flex-col items-end">
                    <span
                      className={cn(
                        "tabular-nums text-base",
                        notCounted
                          ? "font-medium text-muted-foreground line-through"
                          : "font-semibold",
                      )}
                    >
                      {renderAmount(payment)}
                    </span>
                    {notCounted && (
                      <span className="text-sm text-muted-foreground">
                        {t("not_counted")}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <ButtonLink
                        variant="ghost"
                        size="icon"
                        to="/facility/$facilityId/billing/payments/$paymentReconciliationId"
                        params={{
                          facilityId,
                          paymentReconciliationId: payment.id,
                        }}
                        // Each row's link says which payment it opens.
                        aria-label={t("view_payment_id", {
                          id: payment.id.slice(0, 8),
                        })}
                        onClick={stopRowClick}
                      >
                        <ChevronRight aria-hidden="true" />
                      </ButtonLink>
                    </TooltipTrigger>
                    <TooltipContent>{t("view")}</TooltipContent>
                  </Tooltip>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );

  // On a phone the payments are grouped by day, in the list's order, under
  // the day's date (the same date as the table's: the payment's, or when it
  // was entered when sorted by that). Display only, within the page.
  const paymentDays = payments.reduce<
    { key: string; label: string; payments: PaymentReconciliationRead[] }[]
  >((days, payment) => {
    const date = dateOf(payment);
    const key = date ? format(new Date(date), "yyyy-MM-dd") : "";
    const day = days.at(-1);
    if (day?.key === key) {
      day.payments.push(payment);
    } else {
      days.push({
        key,
        label: date ? format(new Date(date), "EEE, d MMM") : "—",
        payments: [payment],
      });
    }
    return days;
  }, []);

  // Each payment is a row that opens it, beside a ⋯ button that opens a
  // drawer with the rest: the account, the invoice and the ID are plain
  // text in the row, as links inside it would be too small to tap. The
  // checkbox, the row and the button are siblings, so none sets off another.
  const renderMobileRow = (payment: PaymentReconciliationRead) => {
    const notCounted = isNotCounted(payment);
    const details = [
      payment.target_invoice?.number,
      PAYMENT_RECONCILIATION_METHOD_MAP[payment.method],
    ]
      .filter(Boolean)
      .join(" · ");
    const amountText = numberFormatter.format(toNumber(signedAmount(payment)));
    return (
      <li
        key={payment.id}
        className={cn(
          "flex items-center",
          selectedItems.has(payment.id) && "bg-primary/5",
        )}
      >
        {showMobileSelection && (
          <div className="flex shrink-0 items-center ps-3">
            {renderCheckbox(payment)}
          </div>
        )}
        <Item
          asChild
          size="sm"
          className="active:bg-soft-background min-h-11 min-w-0 flex-1 flex-nowrap rounded-none py-3"
        >
          <Link
            to="/facility/$facilityId/billing/payments/$paymentReconciliationId"
            params={{ facilityId, paymentReconciliationId: payment.id }}
          >
            <ItemContent className="min-w-0 gap-1">
              <div className="flex items-baseline justify-between gap-3 text-base">
                {/* Two lines, as in the table: account names share their
                    start ("Visit account · …"), so one line can hide whose
                    it is. */}
                <span className="line-clamp-2 min-w-0 font-semibold wrap-break-word">
                  {hideAccountColumn
                    ? typeLabel(payment)
                    : payment.account?.name}
                </span>
                <span
                  className={cn(
                    "shrink-0 tabular-nums",
                    notCounted
                      ? "font-medium text-muted-foreground line-through"
                      : "font-semibold",
                  )}
                >
                  {renderAmount(payment)}
                </span>
                {notCounted && (
                  // The strike-through alone isn't read out.
                  <span className="sr-only">{t("not_counted")}</span>
                )}
              </div>
              {/* A status that doesn't fit beside the invoice and method goes
                  under them, still at the end, rather than squeeze them. */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                <span className="min-w-0 truncate">{details}</span>
                <span className="ms-auto flex shrink-0 items-center gap-2">
                  {renderStatus(payment)}
                  {formatTime(dateOf(payment))}
                </span>
              </div>
            </ItemContent>
          </Link>
        </Item>
        {/* CareUI's icon button: 48px on a phone, 40px from md, as every
            other button. */}
        <Button
          variant="ghost"
          size="icon"
          className="me-1 shrink-0"
          aria-label={[t("more_options"), amountText, payment.account?.name]
            .filter(Boolean)
            .join(", ")}
          onClick={() => {
            detailsSession.current += 1;
            setDetailsPayment(payment);
            setDetailsOpen(true);
          }}
        >
          <EllipsisVertical aria-hidden="true" />
        </Button>
      </li>
    );
  };

  // The ⋯ drawer: the payment's other details, and where to go from it.
  // The actions are one group, a line between each, so every row reads as
  // its own target.
  const detailsItem =
    "flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-start outline-none hover:bg-muted focus-visible:bg-muted active:bg-soft-background";
  const detailsText = (title: string, sub?: ReactNode) => (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="text-base font-medium">{title}</span>
      {sub && (
        <span className="truncate text-sm text-muted-foreground">{sub}</span>
      )}
    </span>
  );
  const detailsIcon = "size-4 shrink-0 text-muted-foreground";
  const detailsChevron = (
    <ChevronRight aria-hidden="true" className={detailsIcon} />
  );
  const closeDetails = () => setDetailsOpen(false);
  const renderDetails = (payment: PaymentReconciliationRead) => {
    const date = dateOf(payment);
    return (
      <>
        {/* The amount first and largest, whose it is under it, then the
            rest in a quieter line; the ID is in the copy row below. */}
        <DrawerHeader className="gap-1 px-4 pt-2 pb-4 md:p-4">
          <DrawerTitle className="flex flex-col gap-0.5">
            <span
              className={cn(
                "text-2xl tabular-nums",
                isNotCounted(payment)
                  ? "font-medium text-muted-foreground line-through"
                  : "font-semibold",
              )}
            >
              {renderAmount(payment)}
            </span>
            <span className="line-clamp-2 text-base font-medium wrap-break-word">
              {payment.account?.name ?? typeLabel(payment)}
            </span>
          </DrawerTitle>
          <DrawerDescription>
            {[
              typeLabel(payment),
              date && format(new Date(date), "d MMM, h:mm a"),
              `${t("issuer")}: ${t(payment.issuer_type)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </DrawerDescription>
          {payment.status !== PaymentReconciliationStatus.active && (
            <div className="mt-1">{renderStatus(payment)}</div>
          )}
        </DrawerHeader>
        {/* Scrolls under the header when the drawer is short (a phone on its
            side), so the lower actions stay in reach. */}
        <DrawerBody className="pt-0">
          <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
            <Link
              to="/facility/$facilityId/billing/payments/$paymentReconciliationId"
              params={{ facilityId, paymentReconciliationId: payment.id }}
              onClick={closeDetails}
              className={detailsItem}
            >
              {detailsText(t("open_payment"))}
              {detailsChevron}
            </Link>
            {!hideAccountColumn && payment.account && (
              <Link
                to="/facility/$facilityId/billing/account/$accountId"
                params={{ facilityId, accountId: payment.account.id }}
                onClick={closeDetails}
                className={detailsItem}
              >
                {detailsText(t("open_account"), payment.account.name)}
                {detailsChevron}
              </Link>
            )}
            {payment.target_invoice && (
              <Link
                to="/facility/$facilityId/billing/invoices/$invoiceId"
                params={{ facilityId, invoiceId: payment.target_invoice.id }}
                onClick={closeDetails}
                className={detailsItem}
              >
                {detailsText(t("open_invoice"), payment.target_invoice.number)}
                {detailsChevron}
              </Link>
            )}
            <button
              type="button"
              className={detailsItem}
              onClick={async () => {
                const session = detailsSession.current;
                const copied = await copyPaymentId(payment.id);
                if (copied && session === detailsSession.current) {
                  closeDetails();
                }
              }}
            >
              {detailsText(
                t("copy_payment_id"),
                <span className="font-mono">{payment.id.slice(0, 8)}</span>,
              )}
              {/* Where the links have their chevron: this row copies. */}
              <Copy aria-hidden="true" className={detailsIcon} />
            </button>
          </div>
        </DrawerBody>
      </>
    );
  };

  // Each day is one frame: its date heads the payments made on it.
  const mobileList = (
    <div className="flex flex-col gap-4">
      {showMobileSelection && (
        // Select all, as the table's header checkbox.
        <div className="flex min-h-11 items-center gap-3 rounded-md border bg-card ps-3">
          <Checkbox
            id="payments-select-all"
            checked={
              allMovableSelected
                ? true
                : selectedItems.size > 0
                  ? "indeterminate"
                  : false
            }
            disabled={!movablePayments.length}
            onCheckedChange={(checked: CheckedState) =>
              handleSelectAll(checked === true)
            }
          />
          <label
            htmlFor="payments-select-all"
            className="flex-1 py-3 text-sm font-medium"
          >
            {t("select_all")}
          </label>
        </div>
      )}
      {paymentDays.map((day) => (
        <section
          key={day.key}
          aria-labelledby={`payments-day-${day.key}`}
          className="overflow-hidden rounded-md border bg-card"
        >
          <h3
            id={`payments-day-${day.key}`}
            className="bg-muted-background border-b px-4 py-2 text-sm font-semibold tracking-wide text-muted-foreground uppercase"
          >
            {day.label}
          </h3>
          <ul className="flex flex-col divide-y">
            {day.payments.map(renderMobileRow)}
          </ul>
        </section>
      ))}
      <Drawer open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DrawerContent>
          {/* Kept while it closes, so its content doesn't vanish mid-way. */}
          {detailsPayment && renderDetails(detailsPayment)}
        </DrawerContent>
      </Drawer>
    </div>
  );

  return (
    <>
      <div className="my-4 flex w-full flex-col gap-2 md:flex-row md:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start">
          <div className="w-full sm:w-auto sm:shrink-0">
            <UserSelector
              selected={createdBy}
              onChange={(user) => {
                setCreatedBy(user);
                updateQuery({
                  created_by: user.id,
                  created_by_username: user.username,
                });
              }}
              onClear={() => {
                setCreatedBy(undefined);
                updateQuery({
                  created_by: undefined,
                  created_by_username: undefined,
                });
              }}
              placeholder={t("filter_by_user")}
              facilityId={facilityId}
            />
          </div>
          <div className="w-full sm:w-auto">
            <MultiFilter
              compact
              selectedFilters={selectedFilters}
              onFilterChange={handleFilterChange}
              onOperationChange={handleOperationChange}
              onClearAll={handleClearAll}
              onClearFilter={handleClearFilter}
              className="w-full sm:w-auto"
              facilityId={facilityId}
            />
          </div>
        </div>
        <div className="w-full md:w-auto md:shrink-0">
          <Select
            value={qParams.ordering || ""}
            onValueChange={(value) => {
              updateQuery({ ordering: value });
            }}
          >
            <SelectTrigger className="w-full md:w-auto md:min-w-48">
              <SelectValue placeholder={t("sort_by")} />
            </SelectTrigger>
            <SelectContent align="end">
              {Object.entries(SORT_OPTIONS).map(([value, text]) => (
                <SelectItem key={text} value={value}>
                  {t(text)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {showSelection && selectedItems.size > 0 && !!payments.length && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md border bg-primary/5 border-primary/20 p-3">
          <span className="text-sm font-medium">
            {selectedItems.size} {t("items_selected")}
          </span>
          {/* Not while the next page loads: the selection is checked
              against it when it arrives. */}
          <Button
            variant="outline"
            size="sm"
            disabled={isPlaceholderData}
            onClick={() => setIsChangeAccountOpen(true)}
          >
            <ArrowRightLeft className="size-4 mr-2" />
            {t("change_account")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={isPlaceholderData}
            onClick={() => setSelectedItems(new Set())}
          >
            {t("clear_selection")}
          </Button>
        </div>
      )}
      {isLoading ? (
        <TableSkeleton count={3} />
      ) : !payments?.length ? (
        <EmptyState
          icon={
            <CareIcon icon="l-credit-card" className="text-primary size-6" />
          }
          title={t("no_payments")}
          description={t("no_payments_description")}
        />
      ) : (
        // The list being replaced: dimmed (after a moment, so a quick load
        // doesn't flicker) and out of reach, so no stale row is opened or
        // selected.
        <div
          aria-busy={isPlaceholderData}
          inert={isPlaceholderData}
          className={cn(
            "transition-opacity",
            isPlaceholderData && "opacity-50 delay-300",
          )}
        >
          {isMobile ? mobileList : desktopTable}
        </div>
      )}
      {response && <Pagination totalCount={response.count} />}

      {showSelection && patientId && accountId && (
        <ChangePaymentAccountSheet
          open={isChangeAccountOpen}
          onOpenChange={setIsChangeAccountOpen}
          facilityId={facilityId}
          patientId={patientId}
          currentAccountId={accountId}
          payments={selectedPayments}
          onSuccess={() => setSelectedItems(new Set())}
        />
      )}
    </>
  );
}
