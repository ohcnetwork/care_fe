import { InventorySyncStatus } from "@/pages/Facility/services/inventory/sync/InventorySyncStatus";
import useInventoryStatus from "@/pages/Facility/services/inventory/sync/useInventoryStatus";
import {
  createFileRoute,
  Navigate,
  Outlet,
  useParams,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import Loading from "@/components/Common/Loading";
import { usePathname } from "@/lib/router/location";

import useCurrentLocation from "@/pages/Facility/locations/utils/useCurrentLocation";

// Why a page isn't available at the location: [title, description]
const UNAVAILABLE = {
  external: ["external_supply_unavailable", "external_supply_store_only"],
  inventory: ["inventory_unavailable", "inventory_needs_usage"],
} as const;

// Inventory and Pharmacy pages, for locations that use inventory
const INVENTORY_PAGES = [
  "inventory",
  "medication_requests",
  "medication_dispense",
  "medication_return",
];

// To Receive and the stock requests and deliveries it opens stay open, so
// transfers already on their way to the location can still be received, but
// not the forms that raise or edit them
function needsInventory(path: string) {
  const [page, kind, type, ...rest] = path.split("/").filter(Boolean);
  if (!INVENTORY_PAGES.includes(page)) return false;
  const isReceiving =
    page === "inventory" && kind === "internal" && type === "receive";
  return !isReceiving || rest.includes("new") || rest.includes("edit");
}

export const Route = createFileRoute(
  "/_app/facility/$facilityId/locations/$locationId",
)({
  component: RouteComponent,
  staticData: { workspace: "location" },
});

function RouteComponent() {
  const { facilityId, locationId } = useParams({
    from: "/_app/facility/$facilityId/locations/$locationId",
  });
  const pathname = usePathname();
  const { t } = useTranslation();
  const { location, isLoading } = useCurrentLocation();
  const basePath = `/facility/${facilityId}/locations/${locationId}`;
  // The path below the location of the page on screen (not of one still
  // loading), decoded and in lower case, the way the router matches it
  const path = (
    pathname.replace(new RegExp(`^${basePath}`, "i"), "") || "/"
  ).toLowerCase();

  // External supply is only for Store locations, and Inventory and Pharmacy
  // only for locations that use inventory. A location that failed to load
  // blocks nothing, so its pages show their own errors
  const isExternal = path.startsWith("/inventory/external");
  const needsLocation = isExternal || needsInventory(path);
  const usage = location?.inventory_usage ?? "none";
  const sync = useInventoryStatus(locationId, {
    enabled: isExternal && usage === "store",
  });
  const managedExternal = isExternal && usage === "store" && !!sync.data;
  const blocked = !location
    ? null
    : isExternal && usage !== "store"
      ? "external"
      : needsInventory(path) && usage === "none"
        ? "inventory"
        : null;

  useEffect(() => {
    if (managedExternal) {
      toast.info(t("odoo_managed_store"), { id: "odoo_managed_store" });
      return;
    }
    if (!blocked) return;
    const [title, description] = UNAVAILABLE[blocked];
    toast.info(t(title), { id: title, description: t(description) });
  }, [blocked, managedExternal, t]);

  if (needsLocation && isLoading) return <Loading />;
  if (isExternal && usage === "store") {
    if (sync.isPending) return <Loading />;
    if (sync.isError)
      return (
        <InventorySyncStatus facilityId={facilityId} locationId={locationId} />
      );
    if (managedExternal)
      return (
        <Navigate
          to="/facility/$facilityId/locations/$locationId/inventory/summary"
          params={{ facilityId, locationId }}
          replace
        />
      );
  }

  // Switching location keeps the page, so this is often a location without
  // it; land on the location's overview instead
  if (blocked) {
    return (
      <Navigate
        to="/facility/$facilityId/locations/$locationId/overview"
        params={{ facilityId, locationId }}
        replace
      />
    );
  }

  return (
    <div>
      {usage === "store" &&
        (path.startsWith("/inventory/") || needsInventory(path)) &&
        !/\/print\/?$/.test(path) && (
          <InventorySyncStatus
            facilityId={facilityId}
            locationId={locationId}
          />
        )}
      <Outlet />
    </div>
  );
}
