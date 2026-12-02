import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { ArrowUpRightSquare, PlusIcon, TabletsIcon } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";

import Pagination from "@/components/Common/Pagination";
import { CardListSkeleton } from "@/components/Common/SkeletonLoading";
import { DispenseButton } from "@/components/Consumable/DispenseButton";

import query from "@/Utils/request/query";
import { formatName } from "@/Utils/utils";
import { DispenseItemsTableCard } from "@/pages/Facility/services/pharmacy/components/DispenseGroupCard";
import {
  DISPENSE_ORDER_STATUS_STYLES,
  DispenseOrderRead,
} from "@/types/emr/dispenseOrder/dispenseOrder";
import { MedicationDispenseRead } from "@/types/emr/medicationDispense/medicationDispense";
import medicationDispenseApi from "@/types/emr/medicationDispense/medicationDispenseApi";

const ORDERS_PER_PAGE = 5;

interface DispenseOrderGroup {
  order: DispenseOrderRead;
  dispenses: MedicationDispenseRead[];
}

interface EncounterDispenseHistoryProps {
  patientId: string;
  encounterId: string;
  facilityId?: string;
  canAccess?: boolean;
  canWrite?: boolean;
}

/**
 * The medicines dispensed in an encounter, newest first, grouped by their
 * dispense order.
 */
export default function EncounterDispenseHistory({
  patientId,
  encounterId,
  facilityId,
  canAccess = true,
  canWrite = false,
}: EncounterDispenseHistoryProps) {
  const { t } = useTranslation();
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [isDispenseOpen, setIsDispenseOpen] = React.useState(false);

  // An encounter has few dispenses: load them all, then group and search here.
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["medication_dispense", "encounter", patientId, encounterId],
    queryFn: query.paginated(medicationDispenseApi.list, {
      queryParams: { encounter: encounterId, patient: patientId },
    }),
    enabled: canAccess,
  });

  const searchQuery = search.trim().toLowerCase();

  // The dispenses arrive newest first, so the orders keep that sequence.
  const groups = React.useMemo(() => {
    const byOrder = new Map<string, DispenseOrderGroup>();
    for (const dispense of data?.results ?? []) {
      if (
        !dispense.item.product.product_knowledge.name
          .toLowerCase()
          .includes(searchQuery)
      ) {
        continue;
      }
      const group = byOrder.get(dispense.order.id);
      if (group) {
        group.dispenses.push(dispense);
      } else {
        byOrder.set(dispense.order.id, {
          order: dispense.order,
          dispenses: [dispense],
        });
      }
    }
    return [...byOrder.values()];
  }, [data, searchQuery]);

  const hasDispenses = (data?.results.length ?? 0) > 0;
  // The list can get shorter (a refetch): stay on a page that exists.
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(groups.length / ORDERS_PER_PAGE)),
  );
  const visibleGroups = groups.slice(
    (currentPage - 1) * ORDERS_PER_PAGE,
    currentPage * ORDERS_PER_PAGE,
  );

  return (
    <div className="flex flex-col gap-3 p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="w-full sm:w-64">
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={t("search_medications")}
            disabled={!hasDispenses}
          />
        </div>
        {canWrite && !!facilityId && (
          <Button onClick={() => setIsDispenseOpen(true)}>
            <PlusIcon className="size-4" />
            {t("dispense")}
          </Button>
        )}
      </div>

      {isLoading ? (
        <CardListSkeleton count={3} />
      ) : isError ? (
        // A failed load must not read as "nothing dispensed".
        <EmptyState
          icon={<TabletsIcon className="text-primary size-6" />}
          title={t("could_not_load_dispense_history")}
          action={
            <Button variant="outline" onClick={() => refetch()}>
              {t("try_again")}
            </Button>
          }
        />
      ) : !hasDispenses ? (
        <EmptyState
          icon={<TabletsIcon className="text-primary size-6" />}
          title={t("no_dispense_history")}
          description={t("no_dispense_history_description")}
        />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<TabletsIcon className="text-primary size-6" />}
          title={t("no_matches_found")}
          description={t("no_medications_match_query", { searchQuery: search })}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {visibleGroups.map(({ order, dispenses }) => (
            <div
              key={order.id}
              className="overflow-hidden rounded-md border border-gray-200 bg-white"
            >
              <div className="relative flex flex-wrap items-center justify-between gap-2 pt-4 pr-2 pb-3 pl-4">
                <div className="absolute top-5 left-0 h-4 w-1 rounded-r-md bg-indigo-500" />
                <div className="flex flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-gray-950">
                      {order.location.name}
                    </span>
                    <Badge variant={DISPENSE_ORDER_STATUS_STYLES[order.status]}>
                      {t(`dispense_order_status__${order.status}`)}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <span className="text-sm font-medium text-gray-700">
                      {format(order.created_date, "dd/MM/yyyy · hh:mm a")} (
                      {t("items_count", { count: dispenses.length })})
                    </span>
                    {/* The order inside a dispense may come without its author. */}
                    {order.created_by && (
                      <>
                        <hr className="h-5 w-px bg-gray-300" />
                        <span className="text-sm">
                          <span className="font-medium text-gray-950">
                            {t("created_by")}:{" "}
                          </span>
                          <span className="text-gray-700">
                            {formatName(order.created_by)}
                          </span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
                {!!facilityId && (
                  <Button variant="outline" size="sm" asChild>
                    <Link
                      to="/facility/$facilityId/locations/$locationId/medication_dispense/order/$dispenseOrderId"
                      params={{
                        facilityId,
                        locationId: order.location.id,
                        dispenseOrderId: order.id,
                      }}
                    >
                      <ArrowUpRightSquare className="size-4" />
                      {t("view_order")}
                    </Link>
                  </Button>
                )}
              </div>
              <div className="overflow-x-auto px-2 pb-2">
                <DispenseItemsTableCard dispenses={dispenses} readOnly />
              </div>
            </div>
          ))}
        </div>
      )}

      {groups.length > ORDERS_PER_PAGE && (
        <Pagination
          data={{ totalCount: groups.length }}
          cPage={currentPage}
          defaultPerPage={ORDERS_PER_PAGE}
          onChange={setPage}
        />
      )}

      {canWrite && !!facilityId && (
        <DispenseButton
          open={isDispenseOpen}
          setOpen={setIsDispenseOpen}
          facilityId={facilityId}
        />
      )}
    </div>
  );
}
