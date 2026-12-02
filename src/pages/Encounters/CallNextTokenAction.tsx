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
import { useOpenTokenEncounter } from "@/pages/Facility/queues/useOpenTokenEncounter";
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
import mutate from "@/Utils/request/mutate";
import query, { callApi } from "@/Utils/request/query";
import { QueryParams } from "@/Utils/request/types";
import { dateQueryString } from "@/Utils/utils";

/**
 * Once the appointment's token is done, serves the next patient at its service
 * point and opens their encounter (created from the schedule when it can). A token already called to that service
 * point goes first, else the oldest waiting token (of the category the queue
 * board set for the service point). A token without a service point picks one.
 */
export function CallNextTokenAction({
  appointment,
  asMenuItem = false,
}: {
  appointment: AppointmentRead;
  asMenuItem?: boolean;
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
  // double click would serve two patients. It holds the appointment served
  // from, as the action can stay mounted on the next patient's encounter.
  const callingRef = useRef<string>(undefined);

  const { token } = appointment;
  const facilityId = appointment.facility.id;
  const queueId = token?.queue.id ?? "";
  // The token is done: served, or out of the queue (cancelled, entered in
  // error) with its appointment closed.
  const enabled =
    !!token &&
    canWriteToken &&
    (token.status === TokenStatus.FULFILLED ||
      (!TokenActiveStatuses.includes(token.status) &&
        AppointmentFinalStatuses.includes(appointment.status))) &&
    token.queue.date === dateQueryString(new Date());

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
    mutationFn: async (servicePoint: TokenSubQueueRead) => {
      const next =
        (await listNextTokens({ sub_queue: servicePoint.id })).results[0] ??
        (await listNextTokens(waitingParams(servicePoint.id))).results[0];
      if (!next) return null;
      return mutate(tokenApi.update, {
        pathParams: { facility_id: facilityId, queue_id: queueId, id: next.id },
      })({
        status: TokenStatus.IN_PROGRESS,
        note: next.note,
        sub_queue: servicePoint.id,
      });
    },
    onSuccess: (next, servicePoint) => {
      queryClient.invalidateQueries({ queryKey: ["tokens", queueId] });
      if (!next) {
        callingRef.current = undefined;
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
    onError: () => {
      callingRef.current = undefined;
    },
  });

  const callNext = (servicePoint: TokenSubQueueRead) => {
    if (callingRef.current === appointment.id) return;
    callingRef.current = appointment.id;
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
          ? "ml-auto text-xs text-gray-500"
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
    return servicePoint ? (
      <DropdownMenuItem
        className="min-h-11 gap-2 px-3 py-2"
        onSelect={() => callNext(servicePoint)}
        disabled={disabled}
      >
        <Megaphone aria-hidden="true" />
        {t("call_next_patient")}
        {count}
      </DropdownMenuItem>
    ) : (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger
          className="min-h-11 gap-2 px-3 py-2"
          disabled={disabled}
        >
          <Megaphone aria-hidden="true" />
          {t("call_next_patient")}
          {count}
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
