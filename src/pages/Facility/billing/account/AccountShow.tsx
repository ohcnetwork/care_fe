import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Hash, Info, MoreVertical } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import CareIcon from "@/CAREUI/icons/CareIcon";
import TagBadge from "@/components/Tags/TagBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MonetaryDisplay } from "@/components/ui/monetary-display";
import { NavTabs } from "@/components/ui/nav-tabs";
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
import TagAssignmentSheet from "@/components/Tags/TagAssignmentSheet";

import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { getPermissions } from "@/common/Permissions";
import { usePermissions } from "@/context/PermissionContext";
import { useShortcutSubContext } from "@/context/ShortcutContext";
import { PaymentReconciliationSheet } from "@/pages/Facility/billing/PaymentReconciliationSheet";
import InvoicesData from "@/pages/Facility/billing/invoice/InvoicesData";
import PaymentsData from "@/pages/Facility/billing/paymentReconciliation/PaymentsData";
import {
  ACCOUNT_STATUS_COLORS,
  AccountBillingStatus,
  AccountRead,
  AccountStatus,
  closeBillingStatusColorMap,
} from "@/types/billing/account/Account";
import accountApi from "@/types/billing/account/accountApi";
import { ChargeItemStatus } from "@/types/billing/chargeItem/chargeItem";
import chargeItemApi from "@/types/billing/chargeItem/chargeItemApi";

import { isPositive, isZero, roundWhole } from "@/Utils/decimal";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import BackButton from "@/components/Common/BackButton";
import { ButtonHrefLink } from "@/components/Common/ButtonHrefLink";
import { ButtonLink } from "@/components/Common/ButtonLink";
import { ReportTemplateSearchList } from "@/components/Files/GenerateReportDropdown";
import { ReportSubTab } from "@/components/Files/ReportSubTab";
import { useReportTemplateOptions } from "@/components/Files/reportTemplateOptions";
import { PatientHeader } from "@/components/Patient/PatientHeader";
import useBreakpoints from "@/hooks/useBreakpoints";
import { navigate } from "@/lib/router/navigate";
import {
  isAccountActiveAndBillable,
  isAccountBillingClosed,
} from "@/pages/Facility/billing/account/utils";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";
import { getPatientIdentifiers } from "@/types/emr/patient/patient";
import { ReportType } from "@/types/emr/report/report";
import AccountSheet from "./AccountSheet";
import TransferPaymentSheet from "./TransferPaymentSheet";
import BedChargeItemsTable from "./components/BedChargeItemsTable";
import ChargeItemsTable from "./components/ChargeItemsTable";

function formatDate(date?: string) {
  if (!date) return "-";
  return new Date(date).toLocaleDateString("en-IN", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export const ACCOUNT_TABS = [
  "invoices",
  "charge_items",
  "payments",
  "reports",
  "bed_charge_items",
] as const;
export type AccountTab = (typeof ACCOUNT_TABS)[number];

export const ACCOUNT_PAYMENT_TYPES = ["pay", "credit_note"] as const;
export type AccountPaymentType = (typeof ACCOUNT_PAYMENT_TYPES)[number];

const closedStatusText = {
  [AccountBillingStatus.closed_baddebt]: "close_account_help_closed_baddebt",
  [AccountBillingStatus.closed_voided]: "close_account_help_closed_voided",
  [AccountBillingStatus.closed_completed]:
    "close_account_help_closed_completed",
  [AccountBillingStatus.closed_combined]: "close_account_help_closed_combined",
};

function AccountShow({
  facilityId,
  accountId,
  tab,
  paymentType,
}: {
  facilityId: string;
  accountId: string;
  tab: string;
  paymentType?: string;
}) {
  const { t } = useTranslation();
  const [sheetOpen, setSheetOpen] = useState(false);
  const openPaymentSheet = (type: AccountPaymentType) => {
    navigate({
      to: "/facility/$facilityId/billing/account/$accountId/$tab/payment/$paymentType",
      params: { facilityId, accountId, tab, paymentType: type },
      replace: true,
      resetScroll: false,
    });
  };
  const closePaymentSheet = () => {
    navigate({
      to: "/facility/$facilityId/billing/account/$accountId/$tab",
      params: { facilityId, accountId, tab },
      replace: true,
      resetScroll: false,
    });
  };
  const [transferPaymentOpen, setTransferPaymentOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const queryClient = useQueryClient();
  const [closeAccountStatus, setCloseAccountStatus] = useState<{
    sheetOpen: boolean;
    reason: AccountBillingStatus;
  }>({ sheetOpen: false, reason: AccountBillingStatus.closed_baddebt });

  const { facility } = useCurrentFacility();
  const { hasPermission } = usePermissions();

  const {
    canUpdateAccount,
    canCreateChargeItem,
    canWritePaymentReconciliation,
    canListTemplate: canListTemplates,
  } = getPermissions(hasPermission, facility?.permissions || []);

  useShortcutSubContext("facility:account:show&facility:billing");

  const { data: account, isLoading } = useQuery({
    queryKey: ["account", accountId],
    queryFn: query(accountApi.retrieveAccount, {
      pathParams: { facilityId, accountId },
    }),
  });

  const { data: billableChargeItems } = useQuery({
    queryKey: ["billableChargeItems", accountId],
    queryFn: query(chargeItemApi.listChargeItem, {
      pathParams: { facilityId },
      queryParams: {
        account: accountId,
        status: ChargeItemStatus.billable,
        limit: 1,
      },
    }),
    enabled: !!accountId && closeAccountStatus.sheetOpen,
  });

  const hasBillableItems = (billableChargeItems?.count ?? 0) > 0;

  const {
    templates: accountTemplates,
    isLoading: isLoadingTemplates,
    search: accountTemplateSearch,
    setSearch: setAccountTemplateSearch,
  } = useReportTemplateOptions({
    facilityId,
    associatingId: accountId,
    reportType: ReportType.ACCOUNT_REPORT,
    enabled: dropdownOpen && canListTemplates,
  });

  const showMoreAfterIndex = useBreakpoints({
    default: 1,
    xs: 2,
    sm: 6,
    xl: 9,
    "2xl": 12,
  });

  const isBillingClosed = !!account && isAccountBillingClosed(account);

  const defaultCloseReason = (): AccountBillingStatus => {
    if (!account) return AccountBillingStatus.closed_baddebt;
    if (isBillingClosed) return account.billing_status;
    return isZero(account.total_balance)
      ? AccountBillingStatus.closed_completed
      : AccountBillingStatus.closed_baddebt;
  };

  const openCloseDialog = () =>
    setCloseAccountStatus({ sheetOpen: true, reason: defaultCloseReason() });

  const rebalanceMutation = useMutation({
    mutationFn: mutate(accountApi.rebalanceAccount, {
      pathParams: { facilityId, accountId },
    }),
    onSuccess: () => {
      toast.success(t("account_rebalanced_successfully"));
      queryClient.invalidateQueries({
        queryKey: ["account", accountId],
      });
    },
    onError: (_error) => {
      toast.error(t("account_rebalance_failed"));
    },
  });

  const { mutate: closeAccount } = useMutation({
    mutationFn: mutate(accountApi.updateAccount, {
      pathParams: { facilityId, accountId },
    }),
    onSuccess: () => {
      toast.success(t("account_closed_successfully"));
      queryClient.invalidateQueries({
        queryKey: ["account", accountId],
      });
    },
  });

  const { mutate: updateBillingStatus } = useMutation({
    mutationFn: mutate(accountApi.updateAccount, {
      pathParams: { facilityId, accountId },
    }),
    onSuccess: () => {
      toast.success(t("billing_status_updated_successfully"));
      queryClient.invalidateQueries({
        queryKey: ["account", accountId],
      });
    },
  });

  const advanceBillingStatus = (targetStatus: AccountBillingStatus) => {
    updateBillingStatus({
      id: accountId,
      name: account?.name || "",
      description: account?.description,
      status: account?.status || AccountStatus.active,
      billing_status: targetStatus,
      service_period: {
        start: account?.service_period?.start || new Date().toISOString(),
        ...(account?.service_period?.end && {
          end: account.service_period.end,
        }),
      },
      patient: account?.patient?.id || "",
      extensions: account?.extensions || {},
      primary_encounter: account?.primary_encounter?.id,
    });
  };

  const handleCloseAccount = () => {
    closeAccount({
      id: accountId,
      name: account?.name || "",
      description: account?.description,
      status: AccountStatus.inactive,
      billing_status: closeAccountStatus.reason,
      service_period: {
        start: account?.service_period?.start || new Date().toISOString(),
        end: new Date().toISOString(),
      },
      patient: account?.patient?.id || "",
      extensions: account?.extensions || {},
    });
    setCloseAccountStatus({
      sheetOpen: false,
      reason: AccountBillingStatus.closed_baddebt,
    });
  };

  if (isLoading) {
    return <TableSkeleton count={5} />;
  }

  if (!account) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold">{t("account_not_found")}</h2>
          <p className="mt-2 text-gray-600">{t("account_may_not_exist")}</p>
          <ButtonHrefLink
            className="mt-4"
            href={`/facility/${facilityId}/billing/account`}
            back
          >
            {t("back_to_accounts")}
          </ButtonHrefLink>
        </div>
      </div>
    );
  }

  const isAccountBillableAndActive = isAccountActiveAndBillable(account);

  const roundedBalance = roundWhole(account.total_balance);
  const roundedBilledGross = roundWhole(account.total_gross);

  const tabs = {
    invoices: {
      label: t("invoices"),
      component: (
        <InvoicesData
          facilityId={facilityId}
          accountId={accountId}
          hideAccountColumn
        />
      ),

      shortcutId: "switch-to-invoices-tab",
    },
    charge_items: {
      label: t("charge_items"),
      component: (
        <ChargeItemsTable
          facilityId={facilityId}
          accountId={accountId}
          patientId={account.patient.id}
          canAddChargeItems={isAccountBillableAndActive}
          canChangeAccount={canCreateChargeItem}
        />
      ),
      shortcutId: "switch-to-charge-items-tab",
    },
    payments: {
      label: t("payments"),
      component: (
        <PaymentsData
          facilityId={facilityId}
          accountId={accountId}
          patientId={account.patient.id}
          hideAccountColumn
          canChangeAccount={canWritePaymentReconciliation}
        />
      ),
      shortcutId: "switch-to-payments-tab",
    },
    reports: {
      label: t("reports"),
      component: (
        <ReportSubTab
          associatingId={accountId}
          reportType={ReportType.ACCOUNT_REPORT}
          facilityId={facilityId}
        />
      ),
      shortcutId: "switch-to-reports-tab",
    },
    bed_charge_items: {
      label: t("bed_charge_items"),
      component: (
        <BedChargeItemsTable
          facilityId={facilityId}
          account={account}
          canAddChargeItems={isAccountBillableAndActive}
        />
      ),
      shortcutId: "switch-to-bed-charge-items-tab",
    },
  };

  const hasPatientTags =
    account.patient.instance_tags.length > 0 ||
    !!account.patient.facility_tags?.length;
  const hasPatientIdentifiers =
    getPatientIdentifiers(account.patient).length > 0;

  return (
    <div className="space-y-3">
      <BackButton size="xs">
        <CareIcon icon="l-arrow-left" className="size-4" />
        {t("back")}
      </BackButton>
      <Card className="rounded-none shadow-none border-none flex flex-col md:flex-row md:flex-wrap md:justify-between bg-transparent gap-4">
        <PatientHeader
          patient={account.patient}
          facilityId={facilityId}
          className={cn(
            "min-w-0 p-0 bg-transparent shadow-none md:grow",
            // Identifiers only show from xl, so they need the room only there.
            hasPatientTags
              ? "md:basis-[44rem]"
              : hasPatientIdentifiers
                ? "md:basis-auto xl:basis-[44rem]"
                : "md:basis-auto",
          )}
        />
        <div className="flex gap-2 md:ml-auto">
          {isAccountBillableAndActive && (
            <div className="hidden lg:flex gap-2">
              <Button
                variant="ghost"
                className="text-gray-950 gap-1 flex flex-row items-center justify-between"
                onClick={openCloseDialog}
              >
                <CareIcon icon="l-check" className="size-5" />
                <span className="underline">{t("settle_close")}</span>
                <ShortcutBadge actionId="settle-close-account" />
              </Button>
              <ButtonLink
                variant="outline"
                className="border-gray-400 text-gray-950"
                to="/facility/$facilityId/billing/account/$accountId/invoices/create"
                params={{ facilityId, accountId }}
              >
                <CareIcon icon="l-plus" className="mr-2 size-4" />
                {t("create_invoice")}
                <ShortcutBadge actionId="create-invoice" />
              </ButtonLink>
              <Button variant="primary" onClick={() => openPaymentSheet("pay")}>
                <CareIcon icon="l-plus" className="size-4" />
                {t("add_credit_payment")}
                <ShortcutBadge actionId="credit-payment-account" />
              </Button>
            </div>
          )}
          {isAccountBillableAndActive && (
            <div className="lg:hidden flex justify-end gap-2">
              <ButtonLink
                variant="outline"
                className="border-gray-400 text-gray-950"
                to="/facility/$facilityId/billing/account/$accountId/invoices/create"
                params={{ facilityId, accountId }}
              >
                <CareIcon icon="l-plus" className="size-4" />
                {t("invoice")}
                <ShortcutBadge actionId="create-invoice" />
              </ButtonLink>
              <Button variant="primary" onClick={() => openPaymentSheet("pay")}>
                <CareIcon icon="l-plus" className="size-4" />
                {t("credit")}
                <ShortcutBadge actionId="record-payment-account" />
              </Button>
            </div>
          )}
          {account.status == AccountStatus.active && (
            <DropdownMenu
              open={dropdownOpen}
              onOpenChange={(open) => {
                setDropdownOpen(open);
                if (!open) setAccountTemplateSearch("");
              }}
            >
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="border-gray-400"
                >
                  <MoreVertical className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-full max-w-[calc(100vw-3rem)] sm:max-w-xs p-0"
              >
                {!isAccountBillingClosed(account) && (
                  <>
                    <DropdownMenuItem
                      className="lg:hidden"
                      onClick={openCloseDialog}
                    >
                      {t("settle_close")}
                      <ShortcutBadge actionId="settle-close-account" />
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => openPaymentSheet("credit_note")}
                    >
                      <CareIcon icon="l-plus" className="mr-2 size-4" />
                      {t("record_credit_note")}
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuItem onClick={() => setTransferPaymentOpen(true)}>
                  <CareIcon icon="l-exchange" className="mr-2 size-4" />
                  {t("transfer_payment")}
                </DropdownMenuItem>
                {canListTemplates && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>{t("reports")}</DropdownMenuLabel>
                    <ReportTemplateSearchList
                      templates={accountTemplates}
                      isLoading={isLoadingTemplates}
                      search={accountTemplateSearch}
                      onSearchChange={setAccountTemplateSearch}
                    />
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </Card>
      <div className="bg-gray-100 p-3 space-y-4 rounded-lg">
        <div className="bg-gray-100 rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col md:flex-row md:items-center gap-4 md:gap-6">
            <div>
              <p className="text-sm text-gray-700 font-medium">
                {t("account")}
              </p>
              <p className="font-medium text-base text-gray-950">
                {account.name}
              </p>
            </div>
            <div className="flex md:items-center gap-6">
              <div>
                <p className="text-sm text-gray-700 font-medium">
                  {t("status")}
                </p>
                <Badge variant={ACCOUNT_STATUS_COLORS[account.status]}>
                  {t(account.status)}
                </Badge>
              </div>
              <div>
                <p className="text-sm text-gray-700 font-medium">
                  {t("start_date")}
                </p>
                <p className="font-medium text-base text-gray-950">
                  {account.service_period?.start
                    ? formatDate(account.service_period?.start)
                    : formatDate(account.created_date)}
                </p>
              </div>
              <div>
                <p className="text-sm text-gray-700 font-medium">
                  {t("end_date")}
                </p>
                <p className="font-medium text-base text-gray-950">
                  {account.service_period?.end
                    ? formatDate(account.service_period?.end)
                    : t("ongoing")}
                </p>
              </div>
            </div>
            <div>
              <p className="text-sm text-gray-700 font-medium">
                {t("tags_proper")}
              </p>
              <div className="flex flex-wrap gap-1">
                <TagAssignmentSheet
                  entityType="account"
                  entityId={accountId}
                  facilityId={facilityId}
                  currentTags={account.tags ?? []}
                  onUpdate={() => {
                    queryClient.invalidateQueries({
                      queryKey: ["account", accountId],
                    });
                  }}
                  patientId={account.patient.id}
                  trigger={
                    <Button variant="outline" size="xs" className="rounded-sm">
                      <Hash />
                      {account.tags && account.tags.length > 0
                        ? t("manage_tags")
                        : t("add_tags")}
                    </Button>
                  }
                />
                {account.tags?.map((tag) => (
                  <TagBadge key={tag.id} tag={tag} className="text-xs" />
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ButtonLink
              variant="link"
              className="text-gray-950 underline"
              to="/facility/$facilityId/patient/$patientId/{-$tab}"
              params={{
                facilityId,
                patientId: account.patient.id,
                tab: "accounts",
              }}
            >
              {t("past_accounts")}
            </ButtonLink>
            {canUpdateAccount && (
              <Button
                variant="outline"
                className="border-gray-400 gap-1"
                onClick={() => setSheetOpen(true)}
              >
                <CareIcon
                  icon="l-edit"
                  className="size-5 stroke-gray-450 stroke-1"
                />
                {t("edit")}
                <ShortcutBadge actionId="edit-account" />
              </Button>
            )}
          </div>
        </div>

        {/* Financial Summary Section */}
        <div className="flex flex-col md:flex-row rounded-lg border border-gray-200 bg-white flex-wrap">
          <div className="flex-1 p-6 border-b md:border-r border-gray-200">
            <div className="space-y-1">
              <p className="text-sm font-medium text-gray-500 flex items-center gap-1">
                {t("amount_due")}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="size-3.5 text-gray-400 cursor-pointer" />
                  </TooltipTrigger>
                  <TooltipContent>
                    <MonetaryDisplay amount={account.total_balance} />
                  </TooltipContent>
                </Tooltip>
              </p>
              <div className="flex items-end">
                <p
                  className={cn(
                    "text-3xl font-bold",
                    isPositive(roundedBalance)
                      ? "text-red-500"
                      : "text-green-700",
                  )}
                >
                  <MonetaryDisplay amount={roundedBalance} />
                </p>
              </div>
              <p className="text-xs text-gray-500">
                {isPositive(roundedBalance)
                  ? t("pending_from_patient")
                  : t("overpaid_amount")}
              </p>
            </div>
          </div>

          <div className="flex-1 p-6 border-b md:border-r border-gray-200">
            <div className="space-y-1">
              <p className="text-sm font-medium text-gray-500">
                {t("total_paid")}
              </p>
              <div className="flex items-end">
                <p className="text-3xl font-bold text-gray-900">
                  <MonetaryDisplay amount={account.total_paid} />
                </p>
              </div>
              <p className="text-xs text-gray-500">{t("payments_received")}</p>
            </div>
          </div>

          <div className="flex-1 p-6 border-b md:border-r border-gray-200">
            <div className="space-y-1">
              <p className="text-sm font-medium text-gray-500 flex items-center gap-1">
                {t("billed_gross")}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="size-3.5 text-gray-400 cursor-pointer" />
                  </TooltipTrigger>
                  <TooltipContent>
                    <MonetaryDisplay amount={account.total_gross} />
                  </TooltipContent>
                </Tooltip>
              </p>
              <div className="flex items-end">
                <p className="text-3xl font-bold text-gray-900">
                  <MonetaryDisplay amount={roundedBilledGross} />
                </p>
              </div>
              <p className="text-xs text-gray-500">
                {t("total_billed_before_adjustments")}
              </p>
            </div>
          </div>

          <div className="flex-1 p-6">
            <div className="space-y-1">
              <p className="text-sm font-medium text-gray-500">
                {t("total_billable")}
              </p>
              <div className="flex items-end">
                <p className="text-3xl font-bold text-gray-900">
                  <MonetaryDisplay
                    amount={account.total_billable_charge_items}
                  />
                </p>
              </div>
              <p className="text-xs text-gray-500">
                {t("total_billable_charge_items_description")}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 items-center justify-between">
          <div className="flex gap-2 items-center">
            <Button
              variant="outline"
              className="gap-2 border-gray-400 text-gray-950 hidden"
            >
              <CareIcon icon="l-eye" className="size-4" />
              {t("view_statement")}
            </Button>
            {canUpdateAccount && (
              <Button
                variant="link"
                className="gap-2 underline"
                disabled={rebalanceMutation.isPending}
                onClick={() => rebalanceMutation.mutate({})}
              >
                <CareIcon icon="l-refresh" className="size-4" />
                {rebalanceMutation.isPending
                  ? t("rebalancing")
                  : t("rebalance")}
              </Button>
            )}
            {account.calculated_at && (
              <span
                className="text-xs text-gray-500 cursor-default"
                title={new Date(account.calculated_at).toLocaleString("en-IN", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              >
                {t("last_calculated_at", {
                  time: formatDistanceToNow(new Date(account.calculated_at), {
                    addSuffix: true,
                  }),
                })}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-gray-500">
              {t("billing_status")}
            </span>
            <BillingLifecycleStepper
              account={account}
              isAccountBillingClosed={isBillingClosed}
              canUpdateAccount={canUpdateAccount}
              onAdvance={advanceBillingStatus}
              onSettleClose={openCloseDialog}
            />
          </div>
        </div>
      </div>

      {/* Tabs Section */}
      <NavTabs
        className="w-full mt-4"
        tabContentClassName="mt-6"
        tabs={tabs}
        currentTab={tab}
        onTabChange={(value) =>
          navigate({
            to: "/facility/$facilityId/billing/account/$accountId/$tab",
            params: { facilityId, accountId, tab: value },
            resetScroll: false,
          })
        }
        setPageTitle={false}
        showMoreAfterIndex={showMoreAfterIndex}
      />

      <AccountSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        facilityId={facilityId}
        patientId={account.patient.id}
        initialValues={account}
        isEdit
      />

      <PaymentReconciliationSheet
        open={paymentType !== undefined}
        onOpenChange={(open) => !open && closePaymentSheet()}
        facilityId={facilityId}
        accountId={accountId}
        isCreditNote={paymentType === "credit_note"}
        account={account}
      />

      <TransferPaymentSheet
        open={transferPaymentOpen}
        onOpenChange={setTransferPaymentOpen}
        facilityId={facilityId}
        account={account}
      />

      <Dialog
        open={closeAccountStatus.sheetOpen}
        onOpenChange={(open) =>
          setCloseAccountStatus({ ...closeAccountStatus, sheetOpen: open })
        }
      >
        <DialogHeader></DialogHeader>
        <DialogContent>
          <DialogTitle>{t("close_account")}</DialogTitle>
          <DialogDescription className="text-xs text-gray-500 -mt-1">
            {t(
              closedStatusText[
                closeAccountStatus.reason as keyof typeof closedStatusText
              ],
            )}
          </DialogDescription>
          <Select
            value={closeAccountStatus.reason}
            onValueChange={(value) =>
              setCloseAccountStatus({
                ...closeAccountStatus,
                reason: value as AccountBillingStatus,
              })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.keys(closeBillingStatusColorMap).map((key) => (
                <SelectItem key={key} value={key}>
                  {t(key)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ClosedCallout balance={roundedBalance} />
          {hasBillableItems && (
            <span className="text-warning-500 bg-warning-50 text-xs p-2 rounded block -mt-3">
              {t("close_account_with_pending_items_caution_message")}
            </span>
          )}
          <Button variant="destructive" onClick={handleCloseAccount}>
            {t("close_account")}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const ClosedCallout = ({ balance }: { balance: string }) => {
  const { t } = useTranslation();
  const isNegative = isPositive(balance);
  if (!isNegative) return <></>;
  return (
    <span className="text-red-500 bg-red-50 text-xs -mt-2 p-2 rounded">
      <p>{t("close_account_negative_balance")}</p>
    </span>
  );
};

const BILLING_STEPS = [
  AccountBillingStatus.open,
  AccountBillingStatus.carecomplete_notbilled,
  AccountBillingStatus.billing,
  "closed",
] as const;

function BillingLifecycleStepper({
  account,
  isAccountBillingClosed,
  canUpdateAccount,
  onAdvance,
  onSettleClose,
}: {
  account: AccountRead;
  isAccountBillingClosed: boolean;
  canUpdateAccount: boolean;
  onAdvance: (status: AccountBillingStatus) => void;
  onSettleClose: () => void;
}) {
  const { t } = useTranslation();
  const isActive = account.status === AccountStatus.active;
  const canAdvance = canUpdateAccount && isActive && !isAccountBillingClosed;

  const currentStepIndex = (() => {
    if (isAccountBillingClosed) return 3;
    const idx = (BILLING_STEPS as readonly string[]).indexOf(
      account.billing_status,
    );
    return idx >= 0 ? idx : 0;
  })();

  const stepLabels: Record<string, string> = {
    [AccountBillingStatus.open]: t("open"),
    [AccountBillingStatus.carecomplete_notbilled]: t("carecomplete_notbilled"),
    [AccountBillingStatus.billing]: t("billing"),
    closed: t("closed"),
  };

  const handleStepClick = (index: number) => {
    if (!canAdvance) return;
    if (index <= currentStepIndex) return;

    const step = BILLING_STEPS[index];
    if (step === "closed") {
      onSettleClose();
    } else {
      onAdvance(step);
    }
  };

  return (
    <div className="flex items-center gap-0.5 mt-0.5">
      {BILLING_STEPS.map((step, index) => {
        const isCompleted = index < currentStepIndex;
        const isCurrent = index === currentStepIndex;
        const isNext = index === currentStepIndex + 1 && canAdvance;
        const isClickable = canAdvance && index > currentStepIndex;

        return (
          <div key={step} className="flex items-center">
            {index > 0 && (
              <div
                className={cn(
                  "h-px w-3",
                  index <= currentStepIndex ? "bg-green-400" : "bg-gray-300",
                )}
              />
            )}
            <Button
              variant="ghost"
              type="button"
              disabled={!isClickable}
              onClick={() => handleStepClick(index)}
              title={stepLabels[step]}
              className={cn(
                "h-auto",
                cn(
                  "flex items-center gap-1 group transition-all rounded-full px-1.5 py-0.5 text-xs",
                  isClickable
                    ? "cursor-pointer hover:bg-gray-100"
                    : "cursor-default",
                  isNext && "hover:ring-1 hover:ring-primary-300",
                ),
              )}
            >
              <div
                className={cn(
                  "flex items-center justify-center rounded-full size-5 text-[10px] font-bold transition-all flex-shrink-0",
                  isCompleted && "bg-green-500 text-white",
                  isCurrent && "bg-primary-500 text-white",
                  isNext &&
                    "border-[1.5px] border-dashed border-primary-400 text-primary-600 group-hover:border-solid group-hover:bg-primary-50",
                  !isCompleted &&
                    !isCurrent &&
                    !isNext &&
                    "bg-gray-200 text-gray-400",
                )}
              >
                {isCompleted ? (
                  <CareIcon icon="l-check" className="size-3" />
                ) : isNext ? (
                  <CareIcon icon="l-arrow-right" className="size-3" />
                ) : (
                  index + 1
                )}
              </div>
              {(isCurrent || isNext) && (
                <span
                  className={cn(
                    "whitespace-nowrap",
                    isCurrent && "font-semibold text-gray-900",
                    isNext && "font-medium text-primary-600",
                  )}
                >
                  {stepLabels[step]}
                </span>
              )}
            </Button>
          </div>
        );
      })}
    </div>
  );
}

export default AccountShow;
