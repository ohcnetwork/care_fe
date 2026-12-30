import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import useInventoryStatus from "./useInventoryStatus";

interface Props {
  facilityId: string;
  locationId: string;
}

export function InventorySyncStatus({ facilityId, locationId }: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data, isFetching, isError, refetch } = useInventoryStatus(
    locationId,
    { watch: true },
  );
  const syncedAt = data?.synced_at;

  const refreshStock = useCallback(() => {
    // Acknowledging a transfer does not make the lot available. Refresh CARE
    // stock after a new Odoo snapshot, including already-open lot pickers.
    for (const name of [
      "inventory",
      "inventoryItems",
      "dispensableItems",
      "expiredItems",
    ]) {
      void queryClient.invalidateQueries({
        queryKey: [name, facilityId, locationId],
      });
    }
  }, [queryClient, facilityId, locationId]);

  useEffect(() => {
    if (syncedAt) refreshStock();
  }, [syncedAt, data?.pending, refreshStock]);

  if (!data && !isError) return null;
  const warn = isError || data?.stale || !!data?.failed;
  return (
    <div
      className={cn(
        "mb-3 flex flex-wrap items-center gap-3 rounded-md border px-3 py-2 text-sm",
        warn ? "border-amber-300 bg-amber-50" : "border-gray-200 bg-gray-50",
      )}
    >
      <div
        role="status"
        className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1"
      >
        {isError
          ? t("inventory_status_unavailable")
          : data && (
              <>
                <strong>{t("odoo_managed_store")}</strong>
                <span>
                  {syncedAt
                    ? t("odoo_inventory_synced", {
                        time: new Date(syncedAt).toLocaleString(undefined, {
                          dateStyle: "medium",
                          timeStyle: "medium",
                        }),
                      })
                    : t("odoo_awaiting_snapshot")}
                </span>
                {data.stale && <strong>{t("odoo_inventory_stale")}</strong>}
                {!!data.pending && (
                  <span>
                    {t("odoo_inventory_pending", { total: data.pending })}
                  </span>
                )}
                {!!data.failed && (
                  <strong>
                    {t("odoo_inventory_failed", { total: data.failed })}
                  </strong>
                )}
              </>
            )}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          void refetch();
          refreshStock();
        }}
        disabled={isFetching}
      >
        <RefreshCw className={cn("size-4", isFetching && "animate-spin")} />
        {t("refresh")}
      </Button>
    </div>
  );
}
