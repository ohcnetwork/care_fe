import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Trans, useTranslation } from "react-i18next";

import CareIcon from "@/CAREUI/icons/CareIcon";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getInventoryBasePath } from "@/pages/Facility/services/inventory/externalSupply/utils/inventoryUtils";

import Page from "@/components/Common/Page";

import useFilters from "@/hooks/useFilters";

import { navigate } from "@/lib/router/navigate";
import { useQueryParams } from "@/lib/router/queryParams";
import {
  dispatchDeliveryListSearch,
  dispatchOrderListSearch,
} from "@/lib/router/search/inventory";
import query from "@/Utils/request/query";
import { dateQueryString, dateTimeQueryString } from "@/Utils/utils";

import {
  dateFilter,
  inventoryPriorityFilter,
} from "@/components/ui/multi-filter/filterConfigs";
import MultiFilter from "@/components/ui/multi-filter/MultiFilter";
import useMultiFilterState from "@/components/ui/multi-filter/utils/useMultiFilterState";
import {
  FilterDateRange,
  longDateRangeOptions,
} from "@/components/ui/multi-filter/utils/Utils";
import { NavTabs } from "@/components/ui/nav-tabs";
import { HrefLink } from "@/lib/router/HrefLink";
import useCurrentLocation from "@/pages/Facility/locations/utils/useCurrentLocation";
import DeliveryOrderTable from "@/pages/Facility/services/inventory/externalSupply/components/DeliveryOrderTable";
import RequestOrderTable from "@/pages/Facility/services/inventory/externalSupply/components/RequestOrderTable";
import deliveryOrderApi from "@/types/inventory/deliveryOrder/deliveryOrderApi";
import requestOrderApi from "@/types/inventory/requestOrder/requestOrderApi";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";

interface Props {
  facilityId: string;
  locationId: string;
  internal: boolean;
  tab: string;
}

export function ToDispatch({ facilityId, locationId, internal, tab }: Props) {
  const { t } = useTranslation();
  const currentTab = tab === "deliveries" ? "deliveries" : "orders";
  const { location } = useCurrentLocation();

  return (
    <Page
      title={t("to_dispatch")}
      hideTitleOnPage
      shortCutContext="facility:inventory"
    >
      <div className="space-y-2">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">
              {t("to_dispatch")}
            </h1>
            <p className="text-sm text-gray-500">
              <Trans
                i18nKey="to_dispatch_description"
                values={{
                  location: location?.name,
                }}
                components={{
                  strong: <strong className="font-semibold" />,
                }}
              />
            </p>
          </div>
        </div>
        <NavTabs
          className="w-full mt-2"
          tabContentClassName="mt-2"
          tabs={{
            orders: {
              label: t("requests_to_dispatch"),
              component: (
                <IncomingOrdersTab
                  facilityId={facilityId}
                  locationId={locationId}
                  internal={internal}
                />
              ),
            },
            deliveries: {
              label: t("outgoing_deliveries"),
              component: (
                <OutgoingDeliveriesTab
                  facilityId={facilityId}
                  locationId={locationId}
                  internal={internal}
                />
              ),
            },
          }}
          currentTab={currentTab}
          onTabChange={(value) => {
            navigate({
              href: getInventoryBasePath(
                facilityId,
                locationId,
                internal,
                value === "orders",
                false,
              ),
            });
          }}
        />
      </div>
    </Page>
  );
}

function IncomingOrdersTab({
  facilityId,
  locationId,
  internal,
}: {
  facilityId: string;
  locationId: string;
  internal: boolean;
}) {
  const { t } = useTranslation();

  const EFFECTIVE_STATUSES = [
    { value: "pending", label: "pending" },
    { value: "completed", label: "completed" },
  ];
  const defaultStatus = EFFECTIVE_STATUSES[0].value;

  const [qParams] = useQueryParams(dispatchOrderListSearch);
  const { updateQuery, Pagination, resultsPerPage } = useFilters({
    schema: dispatchOrderListSearch,
    limit: 14,
    defaultQueryParams: { status: defaultStatus },
  });
  const currentStatus = qParams.status || defaultStatus;

  const filterConfigs = useMemo(
    () => [
      inventoryPriorityFilter(),
      dateFilter("date", t("date"), longDateRangeOptions),
    ],
    [t],
  );

  const onFilterUpdate = (query: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(query)) {
      switch (key) {
        case "date":
          {
            const dateRange = value as FilterDateRange;
            query = {
              ...query,
              date: undefined,
              date_after: dateRange?.from
                ? dateQueryString(dateRange?.from as Date)
                : undefined,
              date_before: dateRange?.to
                ? dateQueryString(dateRange?.to as Date)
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
  } = useMultiFilterState(filterConfigs, onFilterUpdate, {
    ...qParams,
    date:
      qParams.date_after || qParams.date_before
        ? {
            from: qParams.date_after ? new Date(qParams.date_after) : undefined,
            to: qParams.date_before ? new Date(qParams.date_before) : undefined,
          }
        : undefined,
  });

  const { data: response, isLoading } = useQuery({
    queryKey: ["requestOrders", locationId, internal, qParams],
    queryFn: query.debounced(requestOrderApi.listRequestOrder, {
      pathParams: { facilityId: facilityId },
      queryParams: {
        origin: locationId,
        limit: resultsPerPage,
        offset: ((qParams.page || 1) - 1) * resultsPerPage,
        status: currentStatus,
        origin_isnull: !internal,
        priority: qParams.priority,
        date_after: qParams.date_after
          ? dateTimeQueryString(new Date(qParams.date_after))
          : undefined,
        date_before: qParams.date_before
          ? dateTimeQueryString(new Date(qParams.date_before), true)
          : undefined,
      },
    }),
  });

  const orders = response?.results || [];

  return (
    <div className="space-y-4">
      <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
        <Tabs value={currentStatus}>
          <TabsList>
            {EFFECTIVE_STATUSES.map((status) => (
              <TabsTrigger
                key={status.value}
                value={status.value}
                onClick={() => updateQuery({ status: status.value })}
              >
                {t(status.label)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <MultiFilter
          selectedFilters={selectedFilters}
          onFilterChange={handleFilterChange}
          onOperationChange={handleOperationChange}
          onClearAll={handleClearAll}
          onClearFilter={handleClearFilter}
          placeholder={t("filters")}
          className="w-full min-w-0 items-start sm:w-auto sm:flex-row sm:flex-wrap sm:items-center"
          triggerButtonClassName="self-start sm:self-center"
          clearAllButtonClassName="self-start"
          facilityId={facilityId}
        />
      </div>
      <RequestOrderTable
        requests={orders}
        isLoading={isLoading}
        facilityId={facilityId}
        locationId={locationId}
        internal={internal}
        isRequester={false}
      />
      <div className="mt-4">
        <Pagination totalCount={response?.count || 0} />
      </div>
    </div>
  );
}

function OutgoingDeliveriesTab({
  facilityId,
  locationId,
  internal,
}: {
  facilityId: string;
  locationId: string;
  internal: boolean;
}) {
  const { t } = useTranslation();

  const EFFECTIVE_STATUSES = [
    { value: "draft,pending", label: "created" },
    { value: "completed,abandoned,entered_in_error", label: "completed" },
  ];
  const defaultStatus = EFFECTIVE_STATUSES[0].value;

  const [qParams] = useQueryParams(dispatchDeliveryListSearch);
  const { updateQuery, Pagination, resultsPerPage } = useFilters({
    schema: dispatchDeliveryListSearch,
    limit: 14,
    defaultQueryParams: { status: defaultStatus },
  });
  const currentStatus = qParams.status || defaultStatus;

  const filterConfigs = useMemo(
    () => [dateFilter("date", t("date"), longDateRangeOptions)],
    [t],
  );

  const onFilterUpdate = (query: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(query)) {
      switch (key) {
        case "date":
          {
            const dateRange = value as FilterDateRange;
            query = {
              ...query,
              date: undefined,
              created_date_after: dateRange?.from
                ? dateQueryString(dateRange?.from as Date)
                : undefined,
              created_date_before: dateRange?.to
                ? dateQueryString(dateRange?.to as Date)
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
  } = useMultiFilterState(filterConfigs, onFilterUpdate, {
    ...qParams,
    date:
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
  });

  const { data: response, isLoading } = useQuery({
    queryKey: ["deliveryOrders", locationId, internal, qParams],
    queryFn: query.debounced(deliveryOrderApi.listDeliveryOrder, {
      pathParams: { facilityId: facilityId },
      queryParams: {
        origin: locationId,
        limit: resultsPerPage,
        offset: ((qParams.page || 1) - 1) * resultsPerPage,
        status: currentStatus,
        origin_isnull: !internal,
        priority: qParams.priority,
        created_date_after: qParams.created_date_after
          ? dateTimeQueryString(new Date(qParams.created_date_after))
          : undefined,
        created_date_before: qParams.created_date_before
          ? dateTimeQueryString(new Date(qParams.created_date_before), true)
          : undefined,
      },
    }),
  });

  const orders = response?.results || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-start gap-4 justify-between sm:flex-row">
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
          <Tabs value={currentStatus}>
            <TabsList>
              {EFFECTIVE_STATUSES.map((status) => (
                <TabsTrigger
                  key={status.value}
                  value={status.value}
                  onClick={() => updateQuery({ status: status.value })}
                >
                  {t(status.label)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <MultiFilter
            selectedFilters={selectedFilters}
            onFilterChange={handleFilterChange}
            onOperationChange={handleOperationChange}
            onClearAll={handleClearAll}
            onClearFilter={handleClearFilter}
            placeholder={t("filters")}
            className="w-full min-w-0 items-start sm:w-auto sm:flex-row sm:flex-wrap sm:items-center"
            triggerButtonClassName="self-start sm:self-center"
            facilityId={facilityId}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="primary" asChild>
            <HrefLink
              href={getInventoryBasePath(
                facilityId,
                locationId,
                internal,
                false,
                false,
                "new",
              )}
            >
              <CareIcon icon="l-plus" />
              {t("create_delivery")}
              <ShortcutBadge actionId="create-order" />
            </HrefLink>
          </Button>
        </div>
      </div>
      <DeliveryOrderTable
        deliveries={orders}
        isLoading={isLoading}
        facilityId={facilityId}
        locationId={locationId}
        internal={internal}
        isRequester={false}
      />
      <div className="mt-4">
        <Pagination totalCount={response?.count || 0} />
      </div>
    </div>
  );
}
