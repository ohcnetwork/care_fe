import useInventoryStatus from "@/pages/Facility/services/inventory/sync/useInventoryStatus";
import {
  Bed,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  FlaskConical,
  House,
  Package,
  Pill,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { NavMain } from "@/components/ui/sidebar/nav-main";

import useCurrentLocation from "@/pages/Facility/locations/utils/useCurrentLocation";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";

export function LocationNav() {
  const { t } = useTranslation();

  const { facilityId } = useCurrentFacility();
  const { locationId, location } = useCurrentLocation();
  const usesInventory = (location?.inventory_usage ?? "none") !== "none";
  const isStore = location?.inventory_usage === "store";

  const sync = useInventoryStatus(locationId, { enabled: isStore });
  const baseUrl = `/facility/${facilityId}/locations/${locationId}`;

  return (
    <NavMain
      links={[
        {
          id: "location.overview",
          name: t("overview"),
          url: `${baseUrl}/overview`,
          icon: <House />,
        },
        {
          id: "location.beds",
          section: t("patient_care"),
          name: t("beds"),
          url: `${baseUrl}/beds`,
          icon: <Bed />,
        },
        {
          id: "location.service_requests",
          name: t("service_requests"),
          url: `${baseUrl}/service_requests`,
          icon: <FlaskConical />,
        },
        {
          id: "location.pharmacy",
          section: t("services"),
          name: t("pharmacy"),
          url: `${baseUrl}/pharmacy`,
          icon: <Pill />,
          visibility: usesInventory,
          children: [
            {
              id: "location.pharmacy.prescription_queue",
              name: t("prescription_queue"),
              url: `${baseUrl}/medication_requests`,
            },
            {
              id: "location.pharmacy.dispense",
              name: "℞ " + t("dispense"),
              url: `${baseUrl}/medication_dispense`,
            },
            {
              id: "location.pharmacy.medication_return",
              name: t("medication_return"),
              url: `${baseUrl}/medication_return`,
            },
          ],
        },
        {
          id: "location.inventory",
          name: t("inventory"),
          url: `${baseUrl}/inventory/summary`,
          icon: <Package />,
          visibility: usesInventory,
          children: [
            {
              id: "location.inventory.items",
              name: t("items"),
              url: `${baseUrl}/inventory/summary`,
            },
            {
              id: "location.inventory.to_receive",
              header: t("internal_transfers"),
              name: t("to_receive"),
              url: `${baseUrl}/inventory/internal/receive/`,
            },
            {
              id: "location.inventory.to_dispatch",
              name: t("to_dispatch"),
              url: `${baseUrl}/inventory/internal/dispatch/`,
            },
            ...(isStore && sync.data === null && !sync.isError
              ? [
                  {
                    id: "location.inventory.purchase_orders",
                    header: t("external_supply"),
                    name: t("purchase_orders"),
                    url: `${baseUrl}/inventory/external/orders/outgoing`,
                  },
                  {
                    id: "location.inventory.purchase_deliveries",
                    name: t("purchase_deliveries"),
                    url: `${baseUrl}/inventory/external/deliveries/incoming`,
                  },
                ]
              : []),
          ],
        },
        {
          id: "location.schedule",
          section: t("scheduling"),
          name: t("schedule"),
          url: `${baseUrl}/schedule`,
          icon: <CalendarClock />,
        },
        {
          id: "location.appointments",
          name: t("appointments"),
          url: `${baseUrl}/appointments`,
          icon: <CalendarDays />,
        },
        {
          id: "location.queues",
          name: t("queues"),
          url: `${baseUrl}/queues`,
          icon: <Users />,
        },
        {
          id: "location.responses",
          section: t("forms"),
          name: t("responses"),
          url: `${baseUrl}/responses`,
          icon: <ClipboardList />,
        },
      ]}
    />
  );
}
