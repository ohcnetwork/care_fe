import { useQuery } from "@tanstack/react-query";

import useAuthUser from "@/hooks/useAuthUser";
import { callApi } from "@/Utils/request/query";
import { HTTPError, HttpMethod } from "@/Utils/request/types";
import { API } from "@/Utils/request/utils";
import { parseInventoryStatus } from "./policy";

const statusApi = API<unknown>(
  HttpMethod.GET,
  "/api/care_odoo_community/inventory/status/",
);

export const inventoryStatusKey = (locationId: string) =>
  ["inventorySyncStatus", locationId] as const;

export default function useInventoryStatus(
  locationId: string,
  { enabled = true, watch = false } = {},
) {
  const user = useAuthUser();
  return useQuery({
    queryKey: [...inventoryStatusKey(locationId), user.id],
    enabled: enabled && !!locationId,
    queryFn: async ({ signal }) => {
      try {
        const data = await callApi(statusApi, {
          queryParams: { location_id: locationId },
          silent: true,
          signal,
        });
        return parseInventoryStatus(data);
      } catch (error) {
        if (error instanceof HTTPError && error.status === 404) return null;
        throw error;
      }
    },
    retry: false,
    retryOnMount: false,
    staleTime: 15_000,
    refetchInterval: (query) => {
      if (!watch || query.state.status === "error" || !query.state.data)
        return false;
      return query.state.data.pending ? 5000 : 30_000;
    },
  });
}
