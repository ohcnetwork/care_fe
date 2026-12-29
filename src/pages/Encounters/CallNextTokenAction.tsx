import careConfig from "@careConfig";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { ChevronDown, Megaphone } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { getPermissions } from "@/common/Permissions";
import { usePermissions } from "@/context/PermissionContext";
import { cn } from "@/lib/utils";
import {
  tokenEncounterMutationKey,
  useOpenTokenEncounter,
} from "@/pages/Facility/queues/useOpenTokenEncounter";
import { preferredServicePointCategoryAtom } from "@/pages/Facility/queues/usePreferredServicePointCategory";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import {
  AppointmentFinalStatuses,
  AppointmentRead,
} from "@/types/scheduling/schedule";
import {
  renderTokenNumber,
  TokenActiveStatuses,
  TokenStatus,
} from "@/types/tokens/token/token";
import tokenApi from "@/types/tokens/token/tokenApi";
import {
  TokenSubQueueRead,
  TokenSubQueueStatus,
} from "@/types/tokens/tokenSubQueue/tokenSubQueue";
import tokenSubQueueApi from "@/types/tokens/tokenSubQueue/tokenSubQueueApi";
import { callBatchRequest } from "@/Utils/request/batch";
import mutate from "@/Utils/request/mutate";
import query, { callApi } from "@/Utils/request/query";
import { QueryParams } from "@/Utils/request/types";
import { dateQueryString } from "@/Utils/utils";

/**
 * Once the appointment's token is done, serves the next patient at its service
 * point and opens their encounter (created from the schedule when it can). A
 * token already called to that service point goes first, else the oldest
 * waiting token (of the category the queue board set for the service point).
 * A token without a service point picks one.
 *
 * With `recall`, it shows instead while the token is in service or awaiting
 * recall (the encounter is still open). A token in service moves to awaiting
 * recall in the same atomic request that serves the next patient.
 */
export function CallNextTokenAction({
  appointment,
  asMenuItem = false,
  recall = false,
}: {
  appointment: AppointmentRead;
  asMenuItem?: boolean;
  recall?: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // The chart also opens outside a facility (organization routes): no action.
  const { facility } = useCurrentFacilitySilently();
  const { hasPermission } = usePermissions();
  const { canWriteToken } = getPermissions(
    hasPermission,
    facility?.permissions ?? [],
  );
  const preferredCategories = useAtomValue(preferredServicePointCategoryAtom);
  const { openTokenEncounter, isPending: isOpening } = useOpenTokenEncounter(
    appointment.facility.id,
  );
  // `isPending` reaches the next render a tick late; without this a fast
  // double click would serve two patients. Once settled, `isOpening` keeps
  // the action disabled while the next encounter opens.
  const callingRef = useRef(false);

  const { token } = appointment;
  const facilityId = appointment.facility.id;
  const queueId = token?.queue.id ?? "";
  // Without `recall`, the token is done: served, or out of the queue
  // (cancelled, entered in error) with its appointment closed.
  const enabled =
    !!token &&
    canWriteToken &&
    (recall
      ? [TokenStatus.IN_PROGRESS, TokenStatus.UNFULFILLED].includes(
          token.status,
        )
      : token.status === TokenStatus.FULFILLED ||
        (!TokenActiveStatuses.includes(token.status) &&
          AppointmentFinalStatuses.includes(appointment.status))) &&
    token.queue.date === dateQueryString(new Date());
  const recallsToken = recall && token?.status === TokenStatus.IN_PROGRESS;

  const { data: subQueues } = useQuery({
    queryKey: [
      "servicePoints",
      facilityId,
      appointment.resource_type,
      appointment.resource.id,
    ],
    queryFn: query(tokenSubQueueApi.list, {
      pathParams: { facility_id: facilityId },
      queryParams: {
        resource_type: appointment.resource_type,
        resource_id: appointment.resource.id,
        status: TokenSubQueueStatus.ACTIVE,
        limit: 100,
      },
    }),
    enabled: enabled && !token?.sub_queue,
  });
  const servicePoints = token?.sub_queue
    ? [token.sub_queue]
    : (subQueues?.results ?? []);
  const servicePoint =
    servicePoints.length === 1 ? servicePoints[0] : undefined;

  const listNextTokens = (queryParams: QueryParams, signal?: AbortSignal) =>
    callApi(tokenApi.list, {
      pathParams: { facility_id: facilityId, queue_id: queueId },
      queryParams: { status: TokenStatus.CREATED, limit: 1, ...queryParams },
      signal,
    });
  const waitingParams = (subQueueId?: string) => ({
    sub_queue_is_null: true,
    category: subQueueId && preferredCategories[subQueueId],
  });

  const { data: waitingCount } = useQuery({
    queryKey: [
      "tokens",
      queueId,
      "waiting",
      servicePoint?.id,
      servicePoint && preferredCategories[servicePoint.id],
    ],
    queryFn: async ({ signal }) => {
      // Any service point can be picked: count every token yet to be served.
      if (!servicePoint) return (await listNextTokens({}, signal)).count;
      const [called, waiting] = await Promise.all([
        listNextTokens({ sub_queue: servicePoint.id }, signal),
        listNextTokens(waitingParams(servicePoint.id), signal),
      ]);
      return called.count + waiting.count;
    },
    enabled: enabled && servicePoints.length > 0,
    refetchInterval: careConfig.appointmentAndQueueRefreshInterval,
  });

  const { mutate: serveNext, isPending } = useMutation({
    mutationKey: tokenEncounterMutationKey,
    mutationFn: async (servicePoint: TokenSubQueueRead) => {
      const next =
        (await listNextTokens({ sub_queue: servicePoint.id })).results[0] ??
        (await listNextTokens(waitingParams(servicePoint.id))).results[0];
      if (!next) return null;
      const serveNext = {
        status: TokenStatus.IN_PROGRESS,
        note: next.note,
        sub_queue: servicePoint.id,
      };
      if (!recall) {
        return mutate(tokenApi.update, {
          pathParams: {
            facility_id: facilityId,
            queue_id: queueId,
            id: next.id,
          },
        })(serveNext);
      }
      // Both tokens move, or neither does.
      await callBatchRequest([
        ...(recallsToken && token
          ? [
              {
                api: tokenApi.update,
                referenceId: "recall-token",
                pathParams: {
                  facility_id: facilityId,
                  queue_id: queueId,
                  id: token.id,
                },
                body: {
                  status: TokenStatus.UNFULFILLED,
                  note: token.note,
                  sub_queue: null,
                },
              },
            ]
          : []),
        {
          api: tokenApi.update,
          referenceId: "serve-next-token",
          pathParams: {
            facility_id: facilityId,
            queue_id: queueId,
            id: next.id,
          },
          body: serveNext,
        },
      ]);
      return next;
    },
    onSuccess: (next, servicePoint) => {
      queryClient.invalidateQueries({ queryKey: ["tokens", queueId] });
      if (!next) {
        toast.info(t("no_patient_is_waiting"));
        return;
      }
      toast.success(
        t("now_serving_token_at", {
          token: renderTokenNumber(next),
          name: servicePoint.name,
        }),
      );
      openTokenEncounter({ queueId, tokenId: next.id });
    },
    onSettled: () => {
      callingRef.current = false;
    },
  });

  const callNext = (servicePoint: TokenSubQueueRead) => {
    if (callingRef.current) return;
    callingRef.current = true;
    serveNext(servicePoint);
  };

  if (!enabled || !servicePoints.length) {
    return null;
  }

  const disabled = isPending || isOpening || waitingCount === 0;
  const count = waitingCount !== undefined && (
    <span
      className={
        asMenuItem
          ? "ml-auto shrink-0 text-xs whitespace-nowrap text-gray-500"
          : "text-xs font-normal opacity-80"
      }
    >
      {t("count_waiting", { count: waitingCount })}
    </span>
  );
  const servicePointItems = (
    <>
      <DropdownMenuLabel>{t("service_points")}</DropdownMenuLabel>
      {servicePoints.map((servicePoint) => (
        <DropdownMenuItem
          key={servicePoint.id}
          onSelect={() => callNext(servicePoint)}
        >
          {servicePoint.name}
        </DropdownMenuItem>
      ))}
    </>
  );

  if (asMenuItem) {
    const itemClassName = cn(
      "min-h-11 gap-2 px-3 py-2",
      recallsToken && "items-start",
    );
    const itemContent = (
      <>
        <Megaphone
          className={cn(recallsToken && "mt-0.5")}
          aria-hidden="true"
        />
        {recallsToken ? (
          <div className="min-w-0">
            <div className="font-medium">{t("call_next_patient")}</div>
            <div className="text-xs text-gray-500">
              {t("call_next_patient_recall_description")}
            </div>
          </div>
        ) : (
          t("call_next_patient")
        )}
        {count}
      </>
    );
    return servicePoint ? (
      <DropdownMenuItem
        className={itemClassName}
        onSelect={() => callNext(servicePoint)}
        disabled={disabled}
      >
        {itemContent}
      </DropdownMenuItem>
    ) : (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger className={itemClassName} disabled={disabled}>
          {itemContent}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>{servicePointItems}</DropdownMenuSubContent>
      </DropdownMenuSub>
    );
  }

  const button = (
    <Button
      type="button"
      variant="primary"
      size="sm"
      className="h-auto min-h-8 max-w-full whitespace-normal shadow-none"
      disabled={disabled}
      onClick={servicePoint ? () => callNext(servicePoint) : undefined}
    >
      <Megaphone aria-hidden="true" />
      {t("call_next_patient")}
      {count}
      {!servicePoint && <ChevronDown aria-hidden="true" />}
    </Button>
  );

  return servicePoint ? (
    button
  ) : (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">{servicePointItems}</DropdownMenuContent>
    </DropdownMenu>
  );
}
