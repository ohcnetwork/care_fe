import { EmptyState } from "@/components/Common/EmptyState";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Monitor, Unlink } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import Pagination from "@/components/Common/Pagination";
import { TableSkeleton } from "@/components/Common/SkeletonLoading";

import { RESULTS_PER_PAGE_LIMIT } from "@/common/constants";

import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";
import AssociateDeviceSheet from "@/pages/Encounters/AssociateDeviceSheet";
import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import deviceApi from "@/types/device/deviceApi";

export const EncounterDevicesTab = () => {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const {
    selectedEncounterId: encounterId,
    patientId,
    facilityId,
    canWriteSelectedEncounter,
  } = useEncounter();

  const limit = RESULTS_PER_PAGE_LIMIT;

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["devices", facilityId, patientId, page, limit],
    queryFn: query(deviceApi.list, {
      pathParams: { facility_id: facilityId },
      queryParams: {
        current_encounter: encounterId,
        offset: (page - 1) * limit,
        limit,
      },
    }),
    enabled: !!facilityId,
  });

  const { mutate: disassociateDevice, isPending: isDisassociating } =
    useMutation({
      mutationFn: (deviceId: string) =>
        mutate(deviceApi.associateEncounter, {
          pathParams: { facilityId, deviceId },
        })({ encounter: null }),
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: ["devices", facilityId, patientId],
        });
      },
    });

  return (
    <div className="space-y-6">
      {isLoading ? (
        <TableSkeleton count={6} />
      ) : (
        <div className="space-y-6">
          <Card className="overflow-hidden [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0">
            <CardContent className="p-0">
              {isError && !data ? (
                <ClinicalListError isFetching={isFetching} onRetry={refetch} />
              ) : data?.results?.length ? (
                <Table className="w-full overflow-x-auto whitespace-nowrap">
                  <TableHeader className="bg-gray-50">
                    <TableRow>
                      <TableHead className="w-1/2">{t("name")}</TableHead>
                      <TableHead className="w-1/3">{t("type")}</TableHead>
                      <TableHead className="w-1/4">{t("actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.results.map((device) => {
                      return (
                        <TableRow
                          key={device.id}
                          className="hover:bg-gray-50/50"
                        >
                          <TableCell className="font-medium">
                            <Link
                              to="/facility/$facilityId/settings/devices/$id"
                              params={{
                                facilityId: facilityId!,
                                id: device.id,
                              }}
                              className="group flex items-start gap-1"
                            >
                              <div>
                                <div className="flex items-center gap-1 text-gray-900 group-hover:text-primary-600 group-hover:underline">
                                  <span>{device.registered_name}</span>
                                  <ExternalLink className="size-3 opacity-70 group-hover:opacity-100" />
                                </div>
                                {device.user_friendly_name && (
                                  <div className="text-sm text-gray-500">
                                    {device.user_friendly_name}
                                  </div>
                                )}
                              </div>
                            </Link>
                          </TableCell>
                          <TableCell>
                            <span>{device.care_type || "-"}</span>
                          </TableCell>
                          <TableCell>
                            {canWriteSelectedEncounter && (
                              <div className="flex items-center">
                                <TooltipProvider>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="text-destructive hover:text-destructive/90 px-2"
                                        onClick={() =>
                                          disassociateDevice(device.id)
                                        }
                                        disabled={isDisassociating}
                                      >
                                        <Unlink className="size-4 mr-1" />
                                        {t("disassociate")}
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      {t("disassociate_device_from_encounter")}
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState
                  icon={<Monitor aria-hidden="true" />}
                  title={t("no_devices_available")}
                  description={t("no_devices_available_description")}
                />
              )}
            </CardContent>
          </Card>

          <div className="flex justify-center">
            {!!(data && data.count > limit) && (
              <Pagination
                data={{ totalCount: data.count }}
                onChange={(page) => setPage(page)}
                defaultPerPage={limit}
                cPage={page}
              />
            )}

            {facilityId && canWriteSelectedEncounter && (
              <AssociateDeviceSheet
                facilityId={facilityId}
                encounterId={encounterId}
              >
                <Button variant="white">
                  <CareIcon icon="l-link-add" className="size-4 mr-1" />
                  {t("associate_device_to_encounter")}
                </Button>
              </AssociateDeviceSheet>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
