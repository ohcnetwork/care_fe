import { format, formatDistanceToNow } from "date-fns";
import React from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { MedicationAdministrationRead } from "@/types/emr/medicationAdministration/medicationAdministration";

import {
  isTimeInSlot,
  STATUS_COLORS,
  TIME_SLOTS,
  UnprescribedMedicationGroup,
} from "./utils";

type TimeSlot = (typeof TIME_SLOTS)[number] & { date: Date };

interface UnprescribedMedicationRowProps {
  group: UnprescribedMedicationGroup;
  visibleSlots: TimeSlot[];
  onEditAdministration: (admin: MedicationAdministrationRead) => void;
  onAdministerAgain: (group: UnprescribedMedicationGroup) => void;
  canWrite: boolean;
}

/**
 * A chart row for a medicine administered without a prescription. There is no
 * prescribed window, so every slot is open and there is nothing to discontinue;
 * the actions column offers a repeat of the latest dose instead.
 */
export const UnprescribedMedicationRow: React.FC<
  UnprescribedMedicationRowProps
> = ({
  group,
  visibleSlots,
  onEditAdministration,
  onAdministerAgain,
  canWrite,
}) => {
  const { t } = useTranslation();
  const latest = group.latestAdministration;
  const dose = latest.dosage?.dose;
  const route = latest.dosage?.route?.display;

  return (
    <div className="grid grid-cols-subgrid col-span-full border-t border-gray-200">
      <div className="p-4 border-r border-gray-200">
        <div className="flex items-start gap-2">
          <div className="w-5" />
          <div className="flex-1 min-w-0">
            <span className="font-semibold text-gray-900 text-wrap break-all">
              {group.productName}
            </span>
            {dose && (
              <div className="text-sm text-gray-600 mt-0.5">
                {dose.value} {dose.unit?.display}
              </div>
            )}
            <div className="flex flex-wrap gap-1 mt-1">
              <Badge variant="secondary" className="text-xs">
                {t("not_prescribed")}
              </Badge>
              {route && (
                <Badge variant="blue" className="text-xs">
                  {route}
                </Badge>
              )}
            </div>
            <div className="text-xs text-gray-500 mt-1 text-wrap wrap-break-word">
              {t("last_administered")}:{" "}
              {formatDistanceToNow(new Date(latest.occurrence_period_start))}{" "}
              {t("ago")}
            </div>
          </div>
        </div>
      </div>

      {visibleSlots.map((slot, slotIndex) => {
        const slotAdmins = group.administrations.filter((admin) =>
          isTimeInSlot(new Date(admin.occurrence_period_start), slot),
        );
        const nextSlot = visibleSlots[slotIndex + 1];
        const isLastSlotOfDay =
          nextSlot &&
          format(slot.date, "yyyy-MM-dd") !==
            format(nextSlot.date, "yyyy-MM-dd");

        return (
          <div
            key={`${group.productId}-${format(slot.date, "yyyy-MM-dd")}-${slot.start}`}
            className={cn(
              "p-3 border-t border-r border-gray-200",
              slotAdmins.length > 0 && "bg-green-50",
              isLastSlotOfDay && "border-r-4 border-r-gray-200",
            )}
          >
            {slotAdmins.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {slotAdmins.slice(0, 3).map((admin) => (
                  <Button
                    variant="ghost"
                    key={admin.id}
                    type="button"
                    className={cn(
                      "h-auto rounded px-1.5 py-0.5 text-xs font-medium border cursor-pointer hover:opacity-80",
                      STATUS_COLORS[
                        admin.status as keyof typeof STATUS_COLORS
                      ] || STATUS_COLORS.default,
                    )}
                    onClick={() => onEditAdministration(admin)}
                  >
                    {new Date(admin.occurrence_period_start).toLocaleTimeString(
                      "en-US",
                      { hour: "numeric", minute: "2-digit", hour12: true },
                    )}
                  </Button>
                ))}
                {slotAdmins.length > 3 && (
                  <span className="text-xs text-gray-600 px-1.5 py-0.5 bg-gray-100 rounded font-medium">
                    +{slotAdmins.length - 3} {t("more")}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })}

      <div className="p-3 flex items-center justify-center border-t border-gray-200">
        {canWrite && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="text-primary-700 border-primary-500 hover:bg-primary-50"
                aria-label={t("administer_again")}
                onClick={() => onAdministerAgain(group)}
              >
                <CareIcon icon="l-syringe" className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("administer_again")}</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );
};
