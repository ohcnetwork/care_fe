import { format, formatDistanceToNow } from "date-fns";
import React from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { MedicationAdministrationRead } from "@/types/emr/medicationAdministration/medicationAdministration";
import {
  type AdministrableProductType,
  ProductKnowledgeType,
} from "@/types/inventory/productKnowledge/productKnowledge";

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
  currentDate: Date;
  onEditAdministration: (admin: MedicationAdministrationRead) => void;
  onAdministerAgain: (group: UnprescribedMedicationGroup) => void;
  canWrite: boolean;
  productType: AdministrableProductType;
}

/**
 * A chart row for a medicine administered without a prescription. There is no
 * prescribed window, so every slot is open, and there is nothing to discontinue,
 * so the actions column is empty. Administer repeats the latest dose given.
 */
export const UnprescribedMedicationRow: React.FC<
  UnprescribedMedicationRowProps
> = ({
  group,
  visibleSlots,
  currentDate,
  onEditAdministration,
  onAdministerAgain,
  canWrite,
  productType,
}) => {
  const { t } = useTranslation();
  const isMedication = productType === ProductKnowledgeType.medication;
  // Only a dose that was given is summarised; the slots show every record.
  const dosage = group.lastAdministeredTime
    ? group.latestAdministration.dosage
    : undefined;
  const route = dosage?.route?.display;

  return (
    <div className="grid grid-cols-subgrid col-span-full border-t border-border">
      <div className="p-4 border-r border-border">
        <div className="flex items-start gap-2">
          <div className="w-5" />
          <div className="flex-1 min-w-0">
            <span className="font-semibold text-wrap wrap-anywhere">
              {group.productName}
            </span>
            {dosage?.dose && (
              <div className="text-sm text-muted-foreground mt-0.5 text-wrap wrap-break-word">
                {dosage.dose.value} {dosage.dose.unit?.display}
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
            {group.lastAdministeredTime && (
              <div className="text-xs text-muted-foreground mt-1 text-wrap wrap-break-word">
                {t("last_administered")}:{" "}
                {formatDistanceToNow(new Date(group.lastAdministeredTime))}{" "}
                {t("ago")}
              </div>
            )}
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
              "p-3 border-t border-r border-border",
              slotAdmins.length > 0 && "bg-green-50",
              isLastSlotOfDay && "border-r-4 border-r-border",
            )}
          >
            {slotAdmins.length > 0 && (
              <div className="flex flex-wrap gap-1 mb-2">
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
                  <span className="text-xs text-muted-foreground px-1.5 py-0.5 bg-muted-background rounded font-medium">
                    +{slotAdmins.length - 3} {t("more")}
                  </span>
                )}
              </div>
            )}
            {canWrite && isTimeInSlot(currentDate, slot) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => onAdministerAgain(group)}
              >
                <CareIcon
                  icon={isMedication ? "l-syringe" : "l-utensils"}
                  className="size-4"
                />
                {isMedication ? t("administer") : t("record_intake")}
              </Button>
            )}
          </div>
        );
      })}

      <div className="border-t border-border" />
    </div>
  );
};
