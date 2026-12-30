import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, PlusIcon } from "lucide-react";
import React from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  fieldTriggerLayout,
  fieldTriggerSurface,
  triggerFocus,
} from "@/components/ui/field-trigger-styles";
import { Indicator } from "@/components/ui/indicator";
import { MonetaryDisplay } from "@/components/ui/monetary-display";
import {
  accountBillingStatusFilter,
  accountStatusFilter,
  dateFilter,
  encounterClassFilter,
  tagFilter,
} from "@/components/ui/multi-filter/filterConfigs";
import MultiFilter from "@/components/ui/multi-filter/MultiFilter";
import useMultiFilterState from "@/components/ui/multi-filter/utils/useMultiFilterState";
import {
  FilterDateRange,
  longDateRangeOptions,
} from "@/components/ui/multi-filter/utils/Utils";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { Avatar } from "@/components/Common/Avatar";
import Page from "@/components/Common/Page";
import {
  CardListSkeleton,
  TableSkeleton,
} from "@/components/Common/SkeletonLoading";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/Common/Table";
import { PatientIdentifierFilter } from "@/components/Patient/PatientIdentifierFilter";
import TagAssignmentSheet from "@/components/Tags/TagAssignmentSheet";
import TagBadge from "@/components/Tags/TagBadge";
import { getTagExpiry, isTagExpired } from "@/components/Tags/tagExpiry";

import { getPermissions } from "@/common/Permissions";
import { usePermissions } from "@/context/PermissionContext";
import useBreakpoints from "@/hooks/useBreakpoints";
import useFilters from "@/hooks/useFilters";
import { navigate } from "@/lib/router/navigate";
import { accountListSearch } from "@/lib/router/search/billing";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";

import {
  ACCOUNT_BILLING_STATUS_COLORS,
  ACCOUNT_STATUS_COLORS,
  type AccountRead,
} from "@/types/billing/account/Account";
import accountApi from "@/types/billing/account/accountApi";
import { TagConfig, TagResource } from "@/types/emr/tagConfig/tagConfig";
import useTagConfigs from "@/types/emr/tagConfig/useTagConfig";
import query from "@/Utils/request/query";
import { dateTimeQueryString, formatDateTime } from "@/Utils/utils";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { isNegative, isPositive, isZero, roundWhole } from "@/Utils/decimal";
import AccountSheet from "./AccountSheet";

function formatDate(date?: string) {
  if (!date) return "-";
  return new Date(date).toLocaleDateString("en-IN", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// For the compact cards: "17/12/26", short enough to share a line with the
// billing status and the billable amount.
function formatShortDate(date?: string) {
  if (!date) return "-";
  return new Date(date).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}

/**
 * The tag selector's trigger for an account row, styled as a field like the
 * Select triggers. It shows the first tag beside a count of the others; only
 * a tag too long for the field wraps, between words. Opening the selector
 * lists them all, under Selected tags.
 */
function AccountTagsTrigger({
  tags,
  className,
  "aria-describedby": describedBy,
  ...props
}: { tags: TagConfig[] } & React.ComponentProps<"button">) {
  const { t } = useTranslation();
  const [firstTag, ...otherTags] = tags;
  const expiryId = React.useId();
  // The badge is hidden from assistive technology, so its expiry is
  // described here instead.
  const firstTagExpiry = firstTag && getTagExpiry(firstTag);
  const expiryText =
    firstTagExpiry &&
    `${firstTag.display}: ${t(
      isTagExpired(firstTag) ? "tag_expired_at" : "tag_expires_at",
      { date: formatDateTime(firstTagExpiry) },
    )}`;

  return (
    <button
      type="button"
      aria-label={
        tags.length
          ? `${t("manage_tags")}: ${tags.map((tag) => tag.display).join(", ")}`
          : undefined
      }
      aria-describedby={
        [describedBy, expiryText && expiryId].filter(Boolean).join(" ") ||
        undefined
      }
      className={cn(
        fieldTriggerLayout,
        fieldTriggerSurface,
        triggerFocus,
        "w-full min-w-0 cursor-pointer justify-between overflow-hidden font-normal disabled:cursor-not-allowed disabled:opacity-50",
        tags.length > 0 && "h-auto min-h-12 py-1.5 md:h-auto md:min-h-10",
        className,
      )}
      {...props}
    >
      {expiryText && (
        <span id={expiryId} className="sr-only">
          {expiryText}
        </span>
      )}
      {!firstTag ? (
        <span className="truncate text-placeholder-foreground">
          {t("add_tags")}
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="flex min-w-0 flex-1 items-center gap-1"
        >
          {/* One line beside the count; only a tag too long for the field
              wraps, between words, and a single word wider than the field
              breaks so the count stays in view. */}
          <TagBadge
            tag={firstTag}
            className="min-w-0 shrink border-blue-300 bg-blue-100 text-left whitespace-normal text-blue-900 wrap-anywhere"
          />
          {otherTags.length > 0 && (
            <Badge variant="neutral" className="shrink-0">
              +{otherTags.length}
            </Badge>
          )}
        </span>
      )}
      {firstTag ? (
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      ) : (
        <PlusIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      )}
    </button>
  );
}

export function AccountList({
  facilityId,
  patientId,
  hideTitleOnPage = false,
  hidePatientName = false,
  className,
}: {
  facilityId: string;
  patientId?: string;
  hideTitleOnPage?: boolean;
  hidePatientName?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [editingAccount, setEditingAccount] =
    React.useState<AccountRead | null>(null);
  const { qParams, updateQuery, Pagination, resultsPerPage } = useFilters({
    schema: accountListSearch,
    limit: 15,
    defaultQueryParams: { status: "active" },
  });

  const { facility } = useCurrentFacility();
  const { hasPermission } = usePermissions();

  const { canCreateAccount } = getPermissions(
    hasPermission,
    facility?.permissions ?? [],
  );

  const tagIds = qParams.tags?.split(",") || [];
  const tagQueries = useTagConfigs({ ids: tagIds, facilityId });
  const selectedTags = tagQueries
    .map((query) => query.data)
    .filter(Boolean) as TagConfig[];

  const { created_date_after, created_date_before } = qParams;

  const filters = [
    accountStatusFilter("status"),
    dateFilter("created_date", t("period"), longDateRangeOptions, false),
    accountBillingStatusFilter("billing_status"),
    encounterClassFilter("encounter_class"),
    tagFilter("tags", TagResource.ACCOUNT, "multi", "tags"),
  ];

  const onFilterUpdate = (query: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(query)) {
      switch (key) {
        case "tags":
          query.tags = (value as TagConfig[])?.map((tag) => tag.id).join(",");
          break;
        case "created_date":
          {
            const dateRange = value as FilterDateRange;
            query = {
              ...query,
              created_date: undefined,
              created_date_after: dateRange?.from
                ? dateTimeQueryString(dateRange?.from as Date)
                : undefined,
              created_date_before: dateRange?.to
                ? dateTimeQueryString(dateRange?.to as Date, true)
                : undefined,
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
    status: qParams.status ? [qParams.status] : undefined,
    created_date:
      created_date_after || created_date_before
        ? {
            from: created_date_after ? new Date(created_date_after) : undefined,
            to: created_date_before ? new Date(created_date_before) : undefined,
          }
        : undefined,
    billing_status: qParams.billing_status
      ? [qParams.billing_status]
      : undefined,
    encounter_class: qParams.encounter_class
      ? [qParams.encounter_class]
      : undefined,
    tags: selectedTags,
  });

  // Scoped by facility and patient, so one patient's list never shows
  // another's cached accounts; a tag save refreshes this same entry.
  const accountsQueryKey = ["accounts", facilityId, patientId, qParams];
  const { data: response, isLoading } = useQuery({
    queryKey: accountsQueryKey,
    queryFn: query.debounced(accountApi.listAccount, {
      pathParams: { facilityId },
      queryParams: {
        patient: patientId || qParams.patient_filter,
        limit: resultsPerPage,
        offset: ((qParams.page || 1) - 1) * resultsPerPage,
        status: qParams.status,
        billing_status: qParams.billing_status,
        encounter_class: qParams.encounter_class,
        created_date_after: qParams.created_date_after,
        created_date_before: qParams.created_date_before,
        tags: qParams.tags,
        tags_behavior: qParams.tags_behavior,
      },
    }),
  });

  const accounts = (response?.results as AccountRead[]) || [];

  const openAccount = (account: AccountRead) =>
    navigate({
      to: "/facility/$facilityId/billing/account/$accountId",
      params: { facilityId, accountId: account.id },
    });
  const stopRowClick = (event: React.MouseEvent) => event.stopPropagation();
  // Cards instead of the table below lg, as the payments list does: with
  // the sidebar open, the table is too narrow there for its columns.
  const isMobile = useBreakpoints({ default: true, lg: false });

  // What the table row and the card both show for an account.
  const describeAccount = (account: AccountRead) => {
    const statusColor = ACCOUNT_STATUS_COLORS[account.status];
    return {
      balance: roundWhole(account.total_balance),
      statusTone: statusColor === "secondary" ? "neutral" : statusColor,
      periodStart: formatDate(
        account.service_period?.start || account.created_date,
      ),
      periodEnd: account.service_period?.end
        ? formatDate(account.service_period.end)
        : t("ongoing"),
      shortPeriod: `${formatShortDate(
        account.service_period?.start || account.created_date,
      )} – ${
        account.service_period?.end
          ? formatShortDate(account.service_period.end)
          : t("ongoing")
      }`,
      billingStatusBadge: (
        <Badge variant={ACCOUNT_BILLING_STATUS_COLORS[account.billing_status]}>
          {t(account.billing_status)}
        </Badge>
      ),
    } as const;
  };

  const renderTags = (
    account: AccountRead,
    { className }: { className?: string } = {},
  ) => (
    <TagAssignmentSheet
      entityType="account"
      entityId={account.id}
      facilityId={facilityId}
      currentTags={account.tags ?? []}
      onUpdate={() => {
        queryClient.invalidateQueries({ queryKey: accountsQueryKey });
      }}
      patientId={account.patient.id}
      trigger={
        <AccountTagsTrigger tags={account.tags ?? []} className={className} />
      }
    />
  );

  // As the payments list: a muted header, no lines between the columns, and
  // every row opens its account, all across. The columns follow the width of
  // the table, not of the screen, and fold so that nothing scrolls sideways:
  // from @5xl the billing status and the period have a column each; below it
  // they share one, which moves under the account below @3xl. Below @5xl the
  // billable amount also moves under the balance.
  const cellPadding = "px-2 @4xl:px-3";
  const headCell = cn(
    "bg-muted-background h-auto py-2 whitespace-normal align-top",
    cellPadding,
  );
  const bodyCell = cn("py-3 align-top", cellPadding);
  const headerLabel = (main: string, sub?: string) => (
    <div className="flex flex-col">
      <span className="font-semibold">{main}</span>
      {sub && (
        <span className="text-sm font-normal text-muted-foreground">{sub}</span>
      )}
    </div>
  );

  return (
    <Page
      title={t("accounts")}
      hideTitleOnPage={hideTitleOnPage}
      className={cn(hideTitleOnPage && "md:px-0", className)}
    >
      <div className={cn("mx-auto", !hideTitleOnPage && "mt-2")}>
        <div className="mb-4">
          {patientId && (
            <AccountSheet
              open={sheetOpen}
              onOpenChange={(open) => {
                setSheetOpen(open);
                if (!open) setEditingAccount(null);
              }}
              facilityId={facilityId}
              patientId={patientId}
              initialValues={editingAccount ? editingAccount : undefined}
              isEdit={!!editingAccount}
            />
          )}
          <div className="flex flex-wrap items-start gap-2">
            <div className="w-full sm:w-auto sm:shrink-0">
              <PatientIdentifierFilter
                onSelect={(patientId, patientName) =>
                  updateQuery({
                    patient_filter: patientId,
                    patient_name: patientName,
                  })
                }
                className="w-full sm:w-96"
                patientId={qParams.patient_filter}
                patientName={qParams.patient_name}
              />
            </div>
            <div className="w-full sm:w-auto">
              <MultiFilter
                selectedFilters={selectedFilters}
                onFilterChange={handleFilterChange}
                onOperationChange={handleOperationChange}
                onClearAll={handleClearAll}
                onClearFilter={handleClearFilter}
                className="w-full items-start sm:w-auto sm:flex-row sm:flex-wrap sm:items-center"
                triggerButtonClassName="self-start sm:self-center"
                clearAllButtonClassName="self-center"
                facilityId={facilityId}
              />
            </div>
          </div>
          <div className="flex justify-end w-full">
            {patientId && canCreateAccount && (
              <Button
                className="w-full sm:w-auto mt-2"
                onClick={() => setSheetOpen(true)}
              >
                {t("create_account")}
                <PlusIcon />
              </Button>
            )}
          </div>
        </div>
        {isLoading ? (
          isMobile ? (
            <div className="flex flex-col gap-3">
              <CardListSkeleton count={5} />
            </div>
          ) : (
            <TableSkeleton count={5} />
          )
        ) : accounts.length === 0 ? (
          <EmptyState
            icon={<CareIcon icon="l-user" className="text-primary size-6" />}
            title={t("no_accounts_found")}
            description={t("adjust_account_filters")}
          />
        ) : isMobile ? (
          <div className="@container">
            <ul
              className="grid grid-cols-1 gap-3 @2xl:grid-cols-2"
              aria-label={t("accounts")}
            >
              {accounts.map((account: AccountRead) => {
                const { balance, statusTone, shortPeriod, billingStatusBadge } =
                  describeAccount(account);
                return (
                  <li
                    key={account.id}
                    className="bg-background relative flex flex-col rounded-lg border p-3 shadow-xs"
                  >
                    <div className="flex items-start gap-3">
                      {!hidePatientName && (
                        <div className="hidden shrink-0 md:block">
                          <Avatar
                            name={account.patient.name}
                            className="size-10"
                          />
                        </div>
                      )}
                      {/* Two pairs, each line beside its amount: the name
                          and the balance, then the patient and account
                          status beside what the balance is. */}
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex items-baseline justify-between gap-3">
                          {/* The name is the link to the account; its click
                              area covers the whole card. */}
                          <Link
                            to="/facility/$facilityId/billing/account/$accountId"
                            params={{ facilityId, accountId: account.id }}
                            title={account.name}
                            className="line-clamp-2 min-w-0 text-base font-semibold wrap-break-word after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                          >
                            {account.name}
                          </Link>
                          <span
                            className={cn(
                              "shrink-0 text-base whitespace-nowrap tabular-nums",
                              isPositive(balance) || isNegative(balance)
                                ? "font-semibold text-foreground"
                                : "text-muted-foreground",
                            )}
                          >
                            <MonetaryDisplay amount={balance} />
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
                          <span className="flex min-w-0 items-center gap-1.5">
                            {!hidePatientName && (
                              <span
                                className="min-w-0 truncate"
                                title={account.patient.name}
                              >
                                {account.patient.name}
                              </span>
                            )}
                            <span className="inline-flex shrink-0 items-center gap-1">
                              <Indicator
                                variant="outlined"
                                size="sm"
                                tone={statusTone}
                              />
                              {t(account.status)}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            {isNegative(balance)
                              ? t("paid_in_excess")
                              : t("balance")}
                          </span>
                        </div>
                      </div>
                    </div>
                    {/* One line when it fits; the billable amount sits under
                        the balance and wraps to its own line on narrow
                        cards or with large amounts. */}
                    <div className="mt-2.5 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                      {billingStatusBadge}
                      <span className="whitespace-nowrap tabular-nums">
                        <span className="sr-only">{t("period")}:</span>
                        {shortPeriod}
                      </span>
                      <span className="ml-auto inline-flex gap-x-1 whitespace-nowrap">
                        {t("billable")}
                        <span className="tabular-nums text-foreground">
                          <MonetaryDisplay
                            amount={account.total_billable_charge_items}
                          />
                        </span>
                      </span>
                    </div>
                    {/* The tags are the card's footer, edge to edge, rather
                        than a field boxed inside the card. Positioned after
                        the card's link, so it paints above the link's
                        overlay and the tags open on their own; no z-index,
                        so it stays under the sticky page header. */}
                    <div className="relative -mx-3 mt-auto -mb-3 border-t">
                      {renderTags(account, {
                        className:
                          "h-auto min-h-12 rounded-none rounded-b-lg border-0 bg-transparent px-3 py-1.5 shadow-none md:h-auto md:min-h-10 md:px-3",
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="@container">
            <Table
              className="bg-background table-fixed"
              aria-label={t("accounts")}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className={headCell}>
                    {headerLabel(t("account"))}
                  </TableHead>
                  <TableHead
                    className={cn(
                      headCell,
                      "hidden w-40 @3xl:table-cell @4xl:w-48 @5xl:hidden",
                    )}
                  >
                    {headerLabel(t("billing_status"), t("period"))}
                  </TableHead>
                  <TableHead
                    className={cn(
                      headCell,
                      "hidden w-36 @5xl:table-cell @7xl:w-44",
                    )}
                  >
                    {headerLabel(t("billing_status"))}
                  </TableHead>
                  <TableHead
                    className={cn(
                      headCell,
                      "hidden w-32 @5xl:table-cell @7xl:w-40",
                    )}
                  >
                    {headerLabel(t("period"))}
                  </TableHead>
                  <TableHead
                    className={cn(
                      headCell,
                      "w-48 @4xl:w-56 @5xl:w-60 @7xl:w-64",
                    )}
                  >
                    {headerLabel(t("tags_proper"))}
                  </TableHead>
                  <TableHead
                    className={cn(
                      headCell,
                      "hidden w-32 border-l border-border text-right @5xl:table-cell @7xl:w-40",
                    )}
                  >
                    {headerLabel(t("billable"))}
                  </TableHead>
                  <TableHead
                    className={cn(
                      headCell,
                      "w-36 border-l border-border text-right @7xl:w-44",
                    )}
                  >
                    {headerLabel(t("balance"))}
                  </TableHead>
                  <TableHead className="bg-muted-background h-auto w-14 py-2 align-top">
                    <span className="sr-only">{t("go_to_account")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.map((account: AccountRead) => {
                  const {
                    balance,
                    statusTone,
                    periodStart,
                    periodEnd,
                    billingStatusBadge,
                  } = describeAccount(account);
                  return (
                    <TableRow
                      key={account.id}
                      // The chevron is the link to the account for the
                      // keyboard and screen readers; the row is a larger
                      // target for the pointer.
                      onClick={() => {
                        if (window.getSelection()?.toString()) return;
                        openAccount(account);
                      }}
                      className="hover:bg-soft-background cursor-pointer"
                    >
                      <TableCell className={bodyCell}>
                        <div className="flex min-w-0 items-start gap-3">
                          {!hidePatientName && (
                            <div className="hidden shrink-0 @2xl:block">
                              <Avatar
                                name={account.patient.name}
                                className="size-8"
                              />
                            </div>
                          )}
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="line-clamp-2 text-base font-semibold whitespace-normal wrap-break-word">
                              {account.name}
                            </span>
                            <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                              {!hidePatientName && (
                                <span
                                  className="min-w-0 truncate"
                                  title={account.patient.name}
                                >
                                  {account.patient.name}
                                </span>
                              )}
                              <span className="inline-flex shrink-0 items-center gap-1">
                                <Indicator
                                  variant="outlined"
                                  size="sm"
                                  tone={statusTone}
                                />
                                {t(account.status)}
                              </span>
                            </div>
                            {/* Folded from the billing status and period
                                column while it is hidden. */}
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground @3xl:hidden">
                              {billingStatusBadge}
                              <span className="whitespace-nowrap">
                                {periodStart} – {periodEnd}
                              </span>
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell
                        className={cn(
                          bodyCell,
                          "hidden @3xl:table-cell @5xl:hidden",
                        )}
                      >
                        <div className="flex flex-col items-start gap-1.5">
                          {billingStatusBadge}
                          <span className="flex flex-wrap gap-x-1 text-sm">
                            <span className="whitespace-nowrap">
                              {periodStart}
                            </span>
                            <span className="whitespace-nowrap text-muted-foreground">
                              – {periodEnd}
                            </span>
                          </span>
                        </div>
                      </TableCell>
                      <TableCell
                        className={cn(bodyCell, "hidden @5xl:table-cell")}
                      >
                        {billingStatusBadge}
                      </TableCell>
                      <TableCell
                        className={cn(bodyCell, "hidden @5xl:table-cell")}
                      >
                        <div className="flex flex-col text-sm">
                          <span className="whitespace-nowrap">
                            {periodStart}
                          </span>
                          <span className="whitespace-nowrap text-muted-foreground">
                            – {periodEnd}
                          </span>
                        </div>
                      </TableCell>
                      {/* Using the tags, in the cell or in its popover (a
                          portal, whose clicks still bubble here), never
                          opens the account. */}
                      <TableCell className={bodyCell} onClick={stopRowClick}>
                        {renderTags(account)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          bodyCell,
                          "hidden border-l border-border text-right align-middle @5xl:table-cell",
                        )}
                      >
                        <span
                          className={cn(
                            "text-base whitespace-nowrap tabular-nums",
                            isZero(account.total_billable_charge_items) &&
                              "text-muted-foreground",
                          )}
                        >
                          <MonetaryDisplay
                            amount={account.total_billable_charge_items}
                          />
                        </span>
                      </TableCell>
                      <TableCell
                        className={cn(
                          bodyCell,
                          "border-l border-border text-right align-middle",
                        )}
                      >
                        <div className="flex flex-col items-end">
                          <span
                            className={cn(
                              "text-base whitespace-nowrap tabular-nums",
                              // A zero balance recedes; any other is owed
                              // one way or the other.
                              isPositive(balance) || isNegative(balance)
                                ? "font-semibold text-foreground"
                                : "text-muted-foreground",
                            )}
                          >
                            <MonetaryDisplay amount={balance} />
                          </span>
                          {isNegative(balance) && (
                            <span className="text-sm text-muted-foreground">
                              {t("paid_in_excess")}
                            </span>
                          )}
                          {/* Folded from the billable column while it is
                              hidden. */}
                          <span className="flex flex-wrap justify-end gap-x-1 text-sm text-muted-foreground @5xl:hidden">
                            <span>{t("billable")}</span>
                            <span className="whitespace-nowrap tabular-nums">
                              <MonetaryDisplay
                                amount={account.total_billable_charge_items}
                              />
                            </span>
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <ButtonLink
                              variant="ghost"
                              size="icon"
                              to="/facility/$facilityId/billing/account/$accountId"
                              params={{ facilityId, accountId: account.id }}
                              aria-label={t("go_to_account")}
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
        )}
        {response && response.count > resultsPerPage && (
          <div className="mt-4 flex justify-center">
            <Pagination totalCount={response.count} />
          </div>
        )}
      </div>
    </Page>
  );
}

export default AccountList;
