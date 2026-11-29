import { Checkbox, CheckedState } from "@/components/ui/checkbox";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  ExternalLinkIcon,
  PlusIcon,
  PrinterIcon,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { MonetaryDisplay } from "@/components/ui/monetary-display";
import {
  chargeItemServiceResourceFilter,
  chargeItemStatusFilter,
  createdByFilter,
  dateFilter,
} from "@/components/ui/multi-filter/filterConfigs";
import MultiFilter from "@/components/ui/multi-filter/MultiFilter";
import useMultiFilterState from "@/components/ui/multi-filter/utils/useMultiFilterState";
import { FilterDateRange } from "@/components/ui/multi-filter/utils/Utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import SearchInput from "@/components/Common/SearchInput";
import { TableSkeleton } from "@/components/Common/SkeletonLoading";

import useFilters from "@/hooks/useFilters";
import { useInfiniteList } from "@/hooks/useInfiniteList";
import { chargeItemListSearch } from "@/lib/router/search/billing";

import { HrefLink } from "@/lib/router/HrefLink";
import { navigate } from "@/lib/router/navigate";
import {
  MonetaryComponent,
  MonetaryComponentType,
} from "@/types/base/monetaryComponent/monetaryComponent";
import {
  CHARGE_ITEM_STATUS_COLORS,
  ChargeItemRead,
  ChargeItemServiceResource,
  ChargeItemStatus,
  MRP_CODE,
} from "@/types/billing/chargeItem/chargeItem";
import chargeItemApi from "@/types/billing/chargeItem/chargeItemApi";
import { UserReadMinimal } from "@/types/user/user";
import query from "@/Utils/request/query";
import {
  dateQueryString,
  dateTimeQueryString,
  formatDateTime,
  formatName,
  parseLocalDate,
} from "@/Utils/utils";

import CareIcon from "@/CAREUI/icons/CareIcon";
import { EditInvoiceDialog } from "@/components/Billing/Invoice/EditInvoiceDialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { round } from "@/Utils/decimal";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import AddChargeItemsBillingSheet from "./AddChargeItemsBillingSheet";
import ChangeAccountSheet from "./ChangeAccountSheet";
import ChargeItemActionsMenu from "./ChargeItemActions";
import QuickAddChargeItemsSheet from "./QuickAddChargeItemsSheet";

interface PriceComponentRowProps {
  label: string;
  components: MonetaryComponent[];
  showSelectColumn: boolean;
}

function PriceComponentRow({
  label,
  components,
  showSelectColumn,
}: PriceComponentRowProps) {
  if (!components.length) return null;

  return (
    <>
      {components.map((component, index) => {
        return (
          <TableRow key={`${label}-${index}`} className="text-xs text-gray-500">
            {showSelectColumn && <TableCell></TableCell>}
            <TableCell></TableCell>
            <TableCell>
              {component.code && `${component.code.display} `}({label})
            </TableCell>
            <TableCell></TableCell>
            <TableCell>
              <MonetaryDisplay {...component} />
            </TableCell>
            <TableCell></TableCell>
            <TableCell></TableCell>
            <TableCell></TableCell>
            <TableCell></TableCell>
            <TableCell></TableCell>
            <TableCell></TableCell>
          </TableRow>
        );
      })}
    </>
  );
}

export interface ChargeItemsTableProps {
  facilityId: string;
  accountId: string;
  patientId: string;
  canAddChargeItems?: boolean;
  /**
   * Whether the user may move charge items to another account. Mirrors the
   * backend's `can_create_charge_item_in_facility` check on `change_account`.
   */
  canChangeAccount?: boolean;
}

/** Only billable charge items can be moved to another account. */
const isMovable = (item: ChargeItemRead) =>
  item.status === ChargeItemStatus.billable;

function ChargeItemsTable({
  facilityId,
  accountId,
  patientId,
  canAddChargeItems = true,
  canChangeAccount = false,
}: ChargeItemsTableProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>(
    {},
  );
  const [isAddChargeItemsOpen, setIsAddChargeItemsOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [selectedChargeItem, setSelectedChargeItem] =
    useState<ChargeItemRead | null>(null);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [isChangeAccountOpen, setIsChangeAccountOpen] = useState(false);

  const { qParams, updateQuery } = useFilters({
    schema: chargeItemListSearch,
    limit: 15,
  });

  const { created_date_after, created_date_before } = qParams;

  // MultiFilter configuration
  const filters = [
    chargeItemStatusFilter("status"),
    chargeItemServiceResourceFilter("service_resource"),
    createdByFilter("created_by"),
    dateFilter("created_date", t("created_date")),
  ];

  const onFilterUpdate = (filterQuery: Record<string, unknown>) => {
    const query = { ...filterQuery };
    for (const [key, value] of Object.entries(query)) {
      switch (key) {
        case "service_resource":
          query.service_resource = (value as string[])?.join(",");
          break;
        case "created_by": {
          const createdByValue = value as
            UserReadMinimal | UserReadMinimal[] | undefined;
          const user = Array.isArray(createdByValue)
            ? createdByValue[0]
            : createdByValue;
          query.created_by = user?.id || undefined;
          break;
        }
        case "created_date": {
          const dateRange = value as FilterDateRange | null;
          query.created_date = undefined;
          query.created_date_after = dateRange?.from
            ? dateQueryString(dateRange.from)
            : undefined;
          query.created_date_before = dateRange?.to
            ? dateQueryString(dateRange.to)
            : undefined;
          break;
        }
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
    service_resource: qParams.service_resource
      ? qParams.service_resource.split(",")
      : undefined,
    created_by: [],
    created_date:
      created_date_after || created_date_before
        ? {
            from: parseLocalDate(created_date_after),
            to: parseLocalDate(created_date_before),
          }
        : undefined,
  });

  // Convert date filter values to API query params
  const getDateQueryParams = () => {
    return {
      created_date_after: created_date_after
        ? dateTimeQueryString(created_date_after)
        : undefined,
      created_date_before: created_date_before
        ? dateTimeQueryString(created_date_before, true)
        : undefined,
    };
  };

  const {
    data,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    ref: loadMoreRef,
  } = useInfiniteList({
    queryKey: ["infinite-chargeItems", accountId, qParams],
    ...query.infinite(chargeItemApi.listChargeItem, {
      pathParams: { facilityId },
      pageSize: 20,
      queryParams: {
        account: accountId,
        status: qParams.status,
        service_resource: qParams.service_resource,
        created_by: qParams.created_by,
        ordering: qParams.ordering,
        title: qParams.title,
        ...getDateQueryParams(),
      },
    }),
  });
  const chargeItems = data?.results;

  const handleChargeItemsAdded = () => {
    queryClient.invalidateQueries({
      queryKey: ["infinite-chargeItems", accountId],
    });
    setSelectedItems(new Set());
  };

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

  const movableChargeItems = chargeItems?.filter(isMovable) ?? [];
  const allMovableSelected =
    movableChargeItems.length > 0 &&
    movableChargeItems.every((item) => selectedItems.has(item.id));

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedItems(new Set(movableChargeItems.map((item) => item.id)));
    } else {
      setSelectedItems(new Set());
    }
  };

  const selectedChargeItems =
    chargeItems?.filter((item) => selectedItems.has(item.id)) ?? [];

  useEffect(() => {
    if (!chargeItems?.length) {
      if (selectedItems.size > 0) {
        setSelectedItems(new Set());
      }
      return;
    }

    const validIds = new Set(
      chargeItems.filter(isMovable).map((item) => item.id),
    );
    setSelectedItems((prev) => {
      const next = new Set([...prev].filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [chargeItems, selectedItems.size]);

  const toggleItemExpand = (itemId: string) => {
    setExpandedItems((prev) => ({
      ...prev,
      [itemId]: !prev[itemId],
    }));
  };

  const getComponentsByType = (
    item: ChargeItemRead,
    type: MonetaryComponentType,
  ) => {
    return (
      item.unit_price_components?.filter(
        (c) => c.monetary_component_type === type,
      ) || []
    );
  };

  const getBaseComponent = (item: ChargeItemRead) => {
    return item.unit_price_components?.find(
      (c) => c.monetary_component_type === MonetaryComponentType.base,
    );
  };

  const getLinkedResource = (item: ChargeItemRead) => {
    if (!item.service_resource || !item.service_resource_id) return "";
    switch (item.service_resource) {
      case ChargeItemServiceResource.service_request:
        return `/facility/${facilityId}/service_requests/${item.service_resource_id}`;
      case ChargeItemServiceResource.appointment:
        return `/facility/${facilityId}/patient/${patientId}/appointments/${item.service_resource_id}`;
      case ChargeItemServiceResource.medication_dispense:
        return `/facility/${facilityId}/medication_dispense/redirect/${item.service_resource_id}`;
      default:
        return "";
    }
  };

  return (
    <div>
      <div className="mb-4 space-y-2">
        <div className="w-full min-w-0">
          <MultiFilter
            selectedFilters={selectedFilters}
            onFilterChange={handleFilterChange}
            onOperationChange={handleOperationChange}
            onClearAll={handleClearAll}
            onClearFilter={handleClearFilter}
            className="w-full min-w-0 items-start sm:flex-row sm:flex-wrap sm:items-center"
            triggerButtonClassName="self-start sm:self-center"
            clearAllButtonClassName="self-start sm:self-center"
            selectedBarClassName="md:w-full lg:w-fit"
            selectedValueClassName="w-0 flex-1 md:w-0 md:flex-1 md:max-w-none lg:w-auto lg:flex-none lg:max-w-80 xl:max-w-96"
            facilityId={facilityId}
          />
        </div>
        <div className="flex w-full min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          <div className="flex items-center gap-2 whitespace-nowrap">
            <Label htmlFor="sort-by-title">{t("sort_by_title")}</Label>
            <Switch
              id="sort-by-title"
              checked={qParams.ordering === "title"}
              onCheckedChange={(checked) =>
                updateQuery({ ordering: checked ? "title" : undefined })
              }
            />
          </div>
          <Button
            variant="outline"
            onClick={() =>
              navigate({
                to: "/facility/$facilityId/billing/account/$accountId/charge_items/print",
                params: { facilityId, accountId },
              })
            }
            className="w-full sm:w-auto sm:max-w-full"
          >
            <PrinterIcon className="size-4 mr-2" />
            {t("print_charge_items")}
            <ShortcutBadge actionId="print-button" />
          </Button>
          {canAddChargeItems && (
            <>
              <Button
                variant="outline"
                onClick={() => setIsQuickAddOpen(true)}
                className="w-full bg-linear-to-r from-amber-50 to-orange-50 border-amber-200 hover:border-amber-300 hover:from-amber-100 hover:to-orange-100 sm:w-auto sm:max-w-full"
              >
                <Zap className="size-4 mr-2 text-amber-500" />
                {t("quick_add")}
              </Button>
              <Button
                variant="outline"
                onClick={() => setIsAddChargeItemsOpen(true)}
                className="w-full sm:w-auto sm:max-w-full"
              >
                <PlusIcon className="size-4 mr-2" />
                {t("add_charge_items")}
                <ShortcutBadge actionId="add-charge-item" />
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="mb-4">
        <SearchInput
          id="charge-item-title-search"
          options={[
            {
              key: "title",
              type: "text",
              placeholder: t("search_by_item"),
              value: qParams.title || "",
              display: t("title"),
            },
          ]}
          className="w-full sm:w-80"
          onSearch={(key, value) => updateQuery({ [key]: value })}
        />
      </div>
      {canChangeAccount && selectedItems.size > 0 && !!chargeItems?.length && (
        <div className="mb-4 flex items-center gap-3 rounded-md border bg-primary/5 border-primary/20 p-3">
          <span className="text-sm font-medium">
            {selectedItems.size} {t("items_selected")}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsChangeAccountOpen(true)}
          >
            <ArrowRightLeft className="size-4 mr-2" />
            {t("change_account")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelectedItems(new Set())}
          >
            {t("clear_selection")}
          </Button>
        </div>
      )}
      {isLoading ? (
        <TableSkeleton count={3} />
      ) : !chargeItems?.length ? (
        <EmptyState
          icon={<CareIcon icon="l-receipt" className="text-primary size-6" />}
          title={t("no_charge_items")}
        />
      ) : (
        <div className="rounded-md overflow-x-auto border-2 border-white shadow-md">
          <Table className="shadow-sm w-full bg-white">
            <TableHeader className="bg-gray-100">
              <TableRow className="border-b">
                {canChangeAccount && (
                  <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5 w-10 [&:has([role=checkbox])]:pr-3">
                    <div className="flex items-center justify-center">
                      <Checkbox
                        checked={
                          allMovableSelected
                            ? true
                            : selectedItems.size > 0
                              ? "indeterminate"
                              : false
                        }
                        disabled={!movableChargeItems.length}
                        onCheckedChange={(checked: CheckedState) =>
                          handleSelectAll(checked === true)
                        }
                        aria-label={t("select_all")}
                      />
                    </div>
                  </TableHead>
                )}
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5 w-10"></TableHead>
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5">
                  {t("created_by")}
                </TableHead>
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5">
                  {t("item")}
                </TableHead>
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5">
                  {t("resource")}
                </TableHead>
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5">
                  {t("unit_price")}
                </TableHead>
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5">
                  {t("quantity")}
                </TableHead>
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5">
                  {t("total")}
                </TableHead>
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5">
                  {t("performer")}
                </TableHead>
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5 w-30">
                  {t("status")}
                </TableHead>
                <TableHead className="border-x p-3 text-gray-700 text-sm font-medium leading-5 w-15">
                  {t("actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="bg-white">
              {chargeItems.flatMap((item) => {
                const isExpanded = expandedItems[item.id] || false;
                const linkedResource = getLinkedResource(item);

                const mrpAmount = item.unit_price_components.find(
                  (c) =>
                    c.monetary_component_type ===
                      MonetaryComponentType.informational &&
                    c.code?.code === MRP_CODE,
                )?.amount;
                const mainRow = (
                  <TableRow
                    key={item.id}
                    className={`border-b hover:bg-gray-50 ${selectedItems.has(item.id) ? "bg-primary/5" : ""}`}
                  >
                    {canChangeAccount && (
                      <TableCell className="border-x p-3 text-gray-950 [&:has([role=checkbox])]:pr-3">
                        <div className="flex items-center justify-center">
                          {isMovable(item) ? (
                            <Checkbox
                              checked={selectedItems.has(item.id)}
                              onCheckedChange={(checked: CheckedState) =>
                                handleSelectItem(item.id, checked === true)
                              }
                              aria-label={t("select_item")}
                            />
                          ) : (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="inline-flex">
                                  <Checkbox
                                    checked={false}
                                    disabled
                                    aria-label={t(
                                      "only_billable_charge_items_can_change_account",
                                    )}
                                  />
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>
                                {t(
                                  "only_billable_charge_items_can_change_account",
                                )}
                              </TooltipContent>
                            </Tooltip>
                          )}
                        </div>
                      </TableCell>
                    )}
                    <TableCell className="border-x p-3 text-gray-950">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => toggleItemExpand(item.id)}
                      >
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </Button>
                    </TableCell>
                    <TableCell className="border-x p-3 text-xs">
                      <p className="text-gray-950">
                        {formatName(item.created_by)}
                      </p>
                      <p className="text-gray-500">
                        {formatDateTime(item.created_date)}
                      </p>
                    </TableCell>
                    <TableCell className="bor-medium">
                      {item.title}
                      {item.description && (
                        <p className="text-xs text-gray-500 whitespace-pre-wrap">
                          {item.description}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="border-x p-3 text-gray-950">
                      {linkedResource !== "" ? (
                        <HrefLink
                          href={linkedResource}
                          className="flex items-center gap-0.5 underline text-gray-600"
                        >
                          {t(item.service_resource)}
                          <ExternalLinkIcon className="size-3" />
                        </HrefLink>
                      ) : (
                        <span className="text-gray-500">
                          {t(item.service_resource)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="border-x p-3 text-gray-950">
                      <MonetaryDisplay
                        amount={getBaseComponent(item)?.amount || "0"}
                      />
                    </TableCell>
                    <TableCell className="border-x p-3 text-gray-950">
                      {round(item.quantity)}
                    </TableCell>
                    <TableCell className="border-x p-3 text-gray-950 font-medium">
                      <MonetaryDisplay amount={item.total_price} />
                    </TableCell>
                    <TableCell className="border-x p-3 text-gray-950">
                      {formatName(item.performer_actor)}
                    </TableCell>
                    <TableCell className="border-x p-3 text-gray-950">
                      <div className="flex items-center gap-1">
                        <Badge variant={CHARGE_ITEM_STATUS_COLORS[item.status]}>
                          {t(item.status)}
                        </Badge>
                        {item.paid_invoice && (
                          <Link
                            to="/facility/$facilityId/billing/invoices/$invoiceId"
                            params={{
                              facilityId,
                              invoiceId: item.paid_invoice.id,
                            }}
                            className="flex items-center gap-0.5 underline text-gray-600"
                            title={t("view_invoice")}
                          >
                            {item.paid_invoice.number}
                            <ExternalLinkIcon className="size-3.5" />
                          </Link>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="border-x p-3 text-gray-950">
                      <ChargeItemActionsMenu
                        item={item}
                        facilityId={facilityId}
                        accountId={accountId}
                        onEdit={(item) => {
                          setSelectedChargeItem(item);
                          setIsEditDialogOpen(true);
                        }}
                        onChangeAccount={
                          canChangeAccount && isMovable(item)
                            ? (item) => {
                                setSelectedItems(new Set([item.id]));
                                setIsChangeAccountOpen(true);
                              }
                            : undefined
                        }
                      />
                    </TableCell>
                  </TableRow>
                );

                if (!isExpanded) return [mainRow];

                const detailRows = [
                  <PriceComponentRow
                    key={`${item.id}-discounts`}
                    label={t("discounts")}
                    components={getComponentsByType(
                      item,
                      MonetaryComponentType.discount,
                    )}
                    showSelectColumn={canChangeAccount}
                  />,
                  <PriceComponentRow
                    key={`${item.id}-taxes`}
                    label={t("taxes")}
                    components={getComponentsByType(
                      item,
                      MonetaryComponentType.tax,
                    )}
                    showSelectColumn={canChangeAccount}
                  />,
                ];

                const mrpRow = mrpAmount ? (
                  <TableRow
                    key={`${item.id}-mrp`}
                    className="text-xs text-gray-500"
                  >
                    {canChangeAccount && <TableCell></TableCell>}
                    <TableCell></TableCell>
                    <TableCell>{t("mrp")}</TableCell>
                    <TableCell></TableCell>
                    <TableCell>
                      <MonetaryDisplay amount={mrpAmount} />
                    </TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                  </TableRow>
                ) : null;

                // Add a summary row
                const summaryRow = (
                  <TableRow
                    key={`${item.id}-summary`}
                    className="bg-muted/30 font-medium border-b"
                  >
                    {canChangeAccount && <TableCell></TableCell>}
                    <TableCell></TableCell>
                    <TableCell className="text-gray-950">
                      {t("total")}
                    </TableCell>
                    <TableCell></TableCell>
                    <TableCell className="p-3">
                      <MonetaryDisplay amount={item.total_price} />
                    </TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                  </TableRow>
                );

                // Get the note text if it exists
                const noteText = item.note?.trim() || "";

                // Create note row only if there's text
                const noteRow = noteText ? (
                  <TableRow
                    key={`${item.id}-note`}
                    className="text-xs text-gray-500"
                  >
                    {canChangeAccount && <TableCell></TableCell>}
                    <TableCell></TableCell>
                    <TableCell>{t("note")}</TableCell>
                    <TableCell></TableCell>
                    <TableCell className="p-3 wrap-break-word whitespace-pre-wrap">
                      {noteText}
                    </TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                    <TableCell></TableCell>
                  </TableRow>
                ) : null;

                const emptyRow = (
                  <TableRow key={`${item.id}-empty`} className="bg-muted">
                    <TableCell colSpan={canChangeAccount ? 11 : 10}></TableCell>
                  </TableRow>
                );

                return [
                  mainRow,
                  mrpRow,
                  ...detailRows,
                  summaryRow,
                  noteRow,
                  emptyRow,
                ].filter(Boolean);
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {hasNextPage && (
        <div ref={loadMoreRef} className="flex justify-center py-4">
          {isFetchingNextPage && <TableSkeleton count={3} />}
        </div>
      )}

      <AddChargeItemsBillingSheet
        open={isAddChargeItemsOpen}
        onOpenChange={setIsAddChargeItemsOpen}
        facilityId={facilityId}
        patientId={patientId}
        accountId={accountId}
        onChargeItemsAdded={handleChargeItemsAdded}
      />

      <QuickAddChargeItemsSheet
        open={isQuickAddOpen}
        onOpenChange={setIsQuickAddOpen}
        facilityId={facilityId}
        patientId={patientId}
        accountId={accountId}
        onChargeItemsAdded={handleChargeItemsAdded}
      />

      <EditInvoiceDialog
        open={isEditDialogOpen}
        onOpenChange={(open) => {
          setIsEditDialogOpen(open);
          if (!open) {
            setSelectedChargeItem(null);
          }
        }}
        facilityId={facilityId}
        chargeItems={selectedChargeItem ? [selectedChargeItem] : []}
        onSuccess={() => {
          queryClient.invalidateQueries({
            queryKey: ["infinite-chargeItems", accountId],
          });
        }}
        title={t("edit_charge_item")}
      />

      <ChangeAccountSheet
        open={isChangeAccountOpen}
        onOpenChange={setIsChangeAccountOpen}
        facilityId={facilityId}
        patientId={patientId}
        currentAccountId={accountId}
        chargeItems={selectedChargeItems}
        onSuccess={handleChargeItemsAdded}
      />
    </div>
  );
}

export default ChargeItemsTable;
