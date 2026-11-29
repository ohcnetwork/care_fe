import { AnimatedCounter } from "@/components/Common/AnimatedCounter";
import BackButton from "@/components/Common/BackButton";
import Page from "@/components/Common/Page";
import { ScheduleResourceIcon } from "@/components/Schedule/ScheduleResourceIcon";
import { useScheduleResource } from "@/components/Schedule/useScheduleResource";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { NavTabs } from "@/components/ui/nav-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { navigate } from "@/lib/router/navigate";
import { useQueryParams } from "@/lib/router/queryParams";
import { queueBoardSearch } from "@/lib/router/search/queues";
import { ManageQueueFinishedTab } from "@/pages/Facility/queues/ManageQueueFinishedTab";
import { ManageQueueOngoingTab } from "@/pages/Facility/queues/ManageQueueOngoingTab";
import QueueFormSheet from "@/pages/Facility/queues/QueueFormSheet";
import { useQueueServicePoints } from "@/pages/Facility/queues/useQueueServicePoints";
import {
  formatScheduleResourceName,
  SchedulableResourceType,
} from "@/types/scheduling/schedule";
import { TokenStatus } from "@/types/tokens/token/token";
import tokenQueueApi from "@/types/tokens/tokenQueue/tokenQueueApi";
import { formatDateTime } from "@/Utils/date";
import query from "@/Utils/request/query";
import careConfig from "@careConfig";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Edit3, InfoIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getQueueBoardPath, getTokenQueueStatusCount } from "./utils";

interface ManageQueuePageProps {
  facilityId: string;
  resourceId: string;
  resourceType: SchedulableResourceType;
  queueId: string;
  tab: "ongoing" | "completed";
}

export function ManageQueuePage({
  facilityId,
  queueId,
  resourceType,
  resourceId,
  tab,
}: ManageQueuePageProps) {
  const { t } = useTranslation();
  const resource = useScheduleResource();
  const [editOpen, setEditOpen] = useState(false);
  const [servicePointsOpen, setServicePointsOpen] = useState(false);

  const [qParams, setQueryParams] = useQueryParams(queueBoardSearch);
  const { data: queue, isLoading: isQueueLoading } = useQuery({
    queryKey: ["tokenQueue", facilityId, queueId],
    queryFn: query(tokenQueueApi.get, {
      pathParams: { facility_id: facilityId, id: queueId },
    }),
  });

  const { data: tokenData } = useQuery({
    queryKey: ["token-queue-summary", facilityId, queueId],
    queryFn: query(tokenQueueApi.summary, {
      pathParams: { facility_id: facilityId, id: queueId },
    }),
  });

  const onGoingCount = getTokenQueueStatusCount(
    tokenData ?? {},
    TokenStatus.UNFULFILLED,
    TokenStatus.CREATED,
    TokenStatus.IN_PROGRESS,
  );

  const finishedCount = getTokenQueueStatusCount(
    tokenData ?? {},
    TokenStatus.FULFILLED,
    TokenStatus.CANCELLED,
    TokenStatus.ENTERED_IN_ERROR,
  );

  if (isQueueLoading || !queue) {
    return <QueueManagementSkeleton />;
  }

  const shouldAutoRefresh = qParams.autoRefresh ?? careConfig.enableAutoRefresh;

  return (
    <Page
      title={
        resource
          ? t("queue_of_resource", {
              resource: formatScheduleResourceName(resource),
            })
          : queue.name
      }
      hideTitleOnPage
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap justify-between gap-3">
          <div className="flex gap-2 items-center min-w-0 flex-1">
            <BackButton
              // TODO: move queue index page for practitioner to similar pattern path
              size="icon"
              variant="ghost"
            >
              <ChevronLeft />
            </BackButton>
            {resource && (
              <div className="flex items-center gap-2 min-w-0">
                <ScheduleResourceIcon resource={resource} />
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-black truncate">
                      {t("queue_of_resource", {
                        resource: formatScheduleResourceName(resource),
                      })}
                    </span>
                    {queue.is_primary && (
                      <Badge
                        variant={queue.is_primary ? "primary" : "secondary"}
                        className="hidden sm:block text-xs shrink-0"
                      >
                        {t("primary")}
                      </Badge>
                    )}
                  </div>
                  <span className="text-xs font-medium text-gray-500 break-all">
                    {!queue.system_generated && `${queue.name} - `}
                    {formatDateTime(queue.date, "dd MMM yyyy")}
                  </span>
                </div>
              </div>
            )}
          </div>
          <div className="flex gap-5 items-center justify-end shrink-0">
            <div className="hidden sm:flex flex-col-reverse sm:flex-row gap-2 items-center text-black font-medium text-md">
              <Switch
                checked={shouldAutoRefresh}
                onCheckedChange={(checked) =>
                  setQueryParams(
                    {
                      autoRefresh: checked ? "true" : "false",
                    },
                    { replace: true },
                  )
                }
              />
              <div className="flex items-center gap-1">
                <Label className="whitespace-nowrap">{t("auto_refresh")}</Label>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-help">
                        <InfoIcon className="size-4 text-gray-500" />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      {t("auto_refresh_tooltip", {
                        interval:
                          careConfig.appointmentAndQueueRefreshInterval / 1000,
                      })}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t("settings")}
                >
                  <SettingsIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <div className="sm:hidden px-2 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-sm font-medium">
                      {t("auto_refresh")}
                    </Label>
                    <Switch
                      checked={shouldAutoRefresh}
                      onCheckedChange={(checked) =>
                        setQueryParams(
                          {
                            autoRefresh: checked ? "true" : "false",
                          },
                          { replace: true },
                        )
                      }
                    />
                  </div>
                </div>
                <DropdownMenuSeparator className="sm:hidden" />
                <DropdownMenuItem onSelect={() => setServicePointsOpen(true)}>
                  <SettingsIcon className="mr-2 size-4" />
                  {t("manage_service_points")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setEditOpen(true)}>
                  <Edit3 className="mr-2 size-4" />
                  {t("edit_queue_name")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </DropdownMenuContent>
            </DropdownMenu>
            <ManageServicePointsDialog
              open={servicePointsOpen}
              onOpenChange={setServicePointsOpen}
            />
            <QueueFormSheet
              facilityId={facilityId}
              resourceType={resourceType}
              resourceId={resourceId}
              queueId={queueId}
              open={editOpen}
              onOpenChange={setEditOpen}
            />
          </div>
        </div>

        <NavTabs
          tabs={{
            ongoing: {
              label: t("ongoing"),
              labelSuffix: (
                <Badge variant="outline" className="px-2 py-1">
                  <AnimatedCounter count={onGoingCount} />
                </Badge>
              ),
              component: (
                <ManageQueueOngoingTab
                  facilityId={facilityId}
                  queueId={queueId}
                />
              ),
            },
            completed: {
              label: t("finished"),
              labelSuffix: (
                <Badge variant="outline" className="px-2 py-1">
                  <AnimatedCounter count={finishedCount} />
                </Badge>
              ),
              component: (
                <ManageQueueFinishedTab
                  facilityId={facilityId}
                  queueId={queueId}
                />
              ),
            },
          }}
          currentTab={tab}
          onTabChange={(tab) => {
            const searchParams = new URLSearchParams({
              autoRefresh: shouldAutoRefresh.toString(),
            });
            navigate({
              href: `${getQueueBoardPath({
                facilityId,
                resourceType,
                resourceId,
                queueId,
                tab,
              })}?${searchParams.toString()}`,
            });
          }}
          setPageTitle={false}
        />
      </div>
    </Page>
  );
}

function QueueManagementSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      {/* Header Section */}
      <div className="flex justify-between gap-3">
        <div className="flex gap-2 items-center">
          <Skeleton className="size-10 rounded-md" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
        <div className="flex gap-5 items-center">
          <div className="hidden sm:flex items-center gap-2">
            <Skeleton className="h-5 w-10 rounded-full" />
            <Skeleton className="h-4 w-24" />
          </div>
          <Skeleton className="size-10 rounded-md" />
        </div>
      </div>

      {/* Tabs Section */}
      <div className="flex flex-col gap-4">
        <div className="flex gap-4 border-b">
          <Skeleton className="h-10 w-32 mb-[-1px]" />
          <Skeleton className="h-10 w-32 mb-[-1px]" />
        </div>

        {/* Content Area */}
        <div className="space-y-4">
          <Skeleton className="h-12 w-full rounded-lg" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Skeleton className="h-64 w-full rounded-lg" />
            <Skeleton className="h-64 w-full rounded-lg" />
            <Skeleton className="h-64 w-full rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  );
}

function ManageServicePointsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-md">
        <DialogHeader>
          <DialogTitle>{t("assigned_service_points")}</DialogTitle>
        </DialogHeader>
        <ManageServicePointsList />
      </DialogContent>
    </Dialog>
  );
}

function ManageServicePointsList() {
  const { t } = useTranslation();
  const {
    allServicePoints,
    isError,
    assignedServicePointIds,
    toggleServicePoint,
  } = useQueueServicePoints();

  if (isError) {
    return (
      <p className="p-3 text-sm text-muted-foreground">
        {t("error_loading_service_points")}
      </p>
    );
  }

  if (!allServicePoints) {
    return (
      <div className="space-y-2">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="flex items-center space-x-3 p-3">
            <Skeleton className="size-4 rounded" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </div>
    );
  }

  if (allServicePoints.length === 0) {
    return (
      <p className="p-3 text-sm text-muted-foreground">
        {t("no_service_points_found")}
      </p>
    );
  }

  return (
    <div className="max-h-[60vh] overflow-y-auto -mx-2 px-2">
      {allServicePoints.map((subQueue) => {
        const isSelected = assignedServicePointIds.includes(subQueue.id);
        return (
          <Label
            key={subQueue.id}
            className="flex items-center justify-between rounded-sm w-full p-3 hover:bg-gray-100 cursor-pointer"
          >
            <div className="flex items-center space-x-3">
              <Checkbox
                checked={isSelected}
                onCheckedChange={(checked) =>
                  toggleServicePoint(subQueue.id, checked)
                }
              />
              <span className="text-sm font-medium">{subQueue.name}</span>
            </div>
          </Label>
        );
      })}
    </div>
  );
}
