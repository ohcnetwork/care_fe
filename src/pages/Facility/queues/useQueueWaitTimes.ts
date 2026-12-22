import careConfig from "@careConfig";
import { useQuery } from "@tanstack/react-query";

import tokenQueueApi from "@/types/tokens/tokenQueue/tokenQueueApi";
import query from "@/Utils/request/query";

export function useQueueWaitTimes({
  facilityId,
  queueId,
  autoRefresh = true,
  enabled = true,
}: {
  facilityId: string;
  queueId: string;
  autoRefresh?: boolean;
  enabled?: boolean;
}) {
  return useQuery({
    // Starts with the key of the queue's summary, so that each change of a
    // token, which invalidates the summary, also gets the new waits.
    queryKey: ["token-queue-summary", facilityId, queueId, "wait-times"],
    queryFn: query(tokenQueueApi.waitTimes, {
      pathParams: { facility_id: facilityId, id: queueId },
      silent: true,
    }),
    refetchInterval: autoRefresh
      ? careConfig.appointmentAndQueueRefreshInterval
      : false,
    enabled,
  });
}
