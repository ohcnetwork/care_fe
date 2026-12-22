import { format } from "date-fns";
import { useTranslation } from "react-i18next";

import { Label } from "@/components/ui/label";

import { useQueueWaitTimes } from "@/pages/Facility/queues/useQueueWaitTimes";
import {
  getQueueTokenStatus,
  QueueTokenStatus,
  TokenRead,
} from "@/types/tokens/token/token";
import { formatMinutes } from "@/Utils/utils";

interface Props {
  facilityId: string;
  token: TokenRead;
}

/** The expected wait on a token slip. Shows nothing once the token is called. */
export function TokenExpectedWait({ facilityId, token }: Props) {
  const { t } = useTranslation();
  const isWaiting = getQueueTokenStatus(token) === QueueTokenStatus.WAITING;
  const { data } = useQueueWaitTimes({
    facilityId,
    queueId: token.queue.id,
    enabled: isWaiting,
  });
  const waitTime = data?.tokens.find(({ token: id }) => id === token.id);

  if (!isWaiting || !waitTime) return null;

  return (
    <div>
      <Label className="text-sm font-normal text-gray-600">
        {t("expected_wait")}:
      </Label>
      <p className="text-sm font-semibold">
        {waitTime.estimated_wait_minutes === 0
          ? t("next")
          : t("about_duration", {
              duration: formatMinutes(waitTime.estimated_wait_minutes),
            })}
      </p>
      <p className="text-xs text-gray-600">
        {t("position_in_queue", { position: waitTime.position })}
        {" · "}
        {t("around_time", { time: format(waitTime.expected_at, "h:mm a") })}
      </p>
    </div>
  );
}
