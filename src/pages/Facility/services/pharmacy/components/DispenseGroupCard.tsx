import { DosageInstructionList } from "@/components/Medicine/DosageInstructionList";
import { FormattedDosage } from "@/components/Medicine/FormattedDosage";
import { formatDuration, formatFrequency } from "@/components/Medicine/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { DispenseInfoPopover } from "@/pages/Facility/services/pharmacy/components/DispenseInfoPopover";
import { EditDispenseSheet } from "@/pages/Facility/services/pharmacy/components/EditDispenseSheet";
import { ChargeItemRead } from "@/types/billing/chargeItem/chargeItem";
import { InvoiceStatus } from "@/types/billing/invoice/invoice";
import {
  MEDICATION_DISPENSE_CANCELLED_STATUSES,
  MEDICATION_DISPENSE_STATUS_COLORS,
  MedicationDispenseRead,
  MedicationDispenseStatus,
} from "@/types/emr/medicationDispense/medicationDispense";
import medicationDispenseApi from "@/types/emr/medicationDispense/medicationDispenseApi";
import { roundWhole } from "@/Utils/decimal";
import mutate from "@/Utils/request/mutate";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { BadgeInfo } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Fragment } from "react/jsx-runtime";
import { toast } from "sonner";

const EDITABLE_STATUSES: MedicationDispenseStatus[] = [
  MedicationDispenseStatus.preparation,
  MedicationDispenseStatus.in_progress,
  MedicationDispenseStatus.on_hold,
  MedicationDispenseStatus.completed,
];

function getStatusOptions(
  chargeItem?: ChargeItemRead,
): MedicationDispenseStatus[] {
  const options: MedicationDispenseStatus[] = [
    MedicationDispenseStatus.preparation,
    MedicationDispenseStatus.in_progress,
    MedicationDispenseStatus.on_hold,
    MedicationDispenseStatus.completed,
  ];
  if (
    !chargeItem ||
    !chargeItem.paid_invoice ||
    chargeItem.paid_invoice.status === InvoiceStatus.draft
  ) {
    options.push(...MEDICATION_DISPENSE_CANCELLED_STATUSES);
  }
  return options;
}

/**
 * Whether a dispense can be edited (replaced). Mirrors the restrictions for
 * cancelling a dispense: the status must be editable and cancellation must
 * not be blocked by a non-draft invoice.
 */
function canEditDispense(dispense: MedicationDispenseRead): boolean {
  return (
    EDITABLE_STATUSES.includes(dispense.status) &&
    getStatusOptions(dispense.charge_item).includes(
      MedicationDispenseStatus.cancelled,
    )
  );
}

/** Context needed to render the per-row edit action. */
interface DispenseEditContext {
  facilityId: string;
  locationId: string;
  /**
   * Draft invoice the replacement dispense's charge item is appended to. When
   * unset, it stays unbilled.
   */
  draftInvoiceId?: string;
}

function DispenseItemsTable({
  dispenses,
  edit,
  orderClosed,
  readOnly,
}: {
  dispenses: MedicationDispenseRead[];
  edit?: DispenseEditContext;
  orderClosed?: boolean;
  readOnly?: boolean;
}) {
  const { t } = useTranslation();

  return (
    <div className="contents">
      <div className="col-start-1 bg-gray-100 py-1 px-3 flex items-center">
        <span className="text-sm font-medium text-gray-700">
          {t("medicine")}
        </span>
      </div>
      <div className="col-start-2 bg-gray-100 py-1 px-3 flex items-center">
        <span className="text-sm font-medium text-gray-700">
          {t("instructions")}
        </span>
      </div>
      <div className="col-start-3 bg-gray-100 py-1 px-3 flex items-center">
        <span className="text-sm font-medium text-gray-700">
          {t("quantity")}
        </span>
      </div>
      <div className="col-start-4 bg-gray-100 py-1 px-3 flex items-center">
        <span className="text-sm font-medium text-gray-700">{t("status")}</span>
      </div>
      {edit && (
        <div className="col-start-5 bg-gray-100 py-1 px-3 flex items-center">
          <span className="text-sm font-medium text-gray-700">
            {t("actions")}
          </span>
        </div>
      )}

      {dispenses.map((dispense) => {
        const instructions = dispense.dosage_instruction ?? [];
        const batchNumber = dispense.item.product.batch?.lot_number;
        const expiryDate = dispense.item.product.expiration_date;

        const isCancelled = MEDICATION_DISPENSE_CANCELLED_STATUSES.includes(
          dispense.status,
        );

        return (
          <Fragment key={dispense.id}>
            {/* Medicine */}
            <div
              className={cn(
                "bg-white flex flex-col justify-center py-2 px-3 col-start-1",
                isCancelled && "text-red-500 line-through decoration-1",
              )}
            >
              <div className="flex items-center gap-1.5">
                <span className="text-gray-900 font-semibold wrap-anywhere">
                  {dispense.item.product.product_knowledge.name}
                </span>
                <DispenseInfoPopover
                  dispense={dispense}
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      className="size-6 text-gray-500 no-underline"
                      title={t("dispense_details")}
                    >
                      <BadgeInfo className="size-4" />
                    </Button>
                  }
                />
              </div>
              <div className="flex gap-2">
                <span
                  className={cn(
                    "text-sm text-gray-700",
                    !batchNumber && "hidden",
                  )}
                >
                  <span>{t("batch")}: </span>
                  <span className="font-medium text-gray-900">
                    {batchNumber}
                  </span>
                </span>
                <span
                  className={cn(
                    "text-sm text-gray-700",
                    !expiryDate && "hidden",
                  )}
                >
                  <span>{t("expiry_abbreviated")}: </span>
                  {expiryDate && (
                    <span className="font-medium text-gray-900">
                      {format(new Date(expiryDate), "dd/MM/yyyy")}
                    </span>
                  )}
                </span>
              </div>
            </div>

            {/* Instructions */}
            <div className="bg-white flex flex-col justify-center py-2 px-3 col-start-2">
              <DosageInstructionList
                instructions={instructions}
                gap="sm"
                itemClassName="text-sm font-medium text-gray-950 flex items-center gap-1 capitalize"
                renderItem={(di) => {
                  const rest = [formatFrequency(di), formatDuration(di)]
                    .filter(Boolean)
                    .join(" × ");
                  return (
                    <>
                      <FormattedDosage instruction={di} fallback="-" />
                      {rest && <span> × {rest}</span>}
                    </>
                  );
                }}
              />
            </div>

            {/* Quantity */}
            <div className="bg-white flex flex-col justify-center py-2 px-3 col-start-3">
              <span className="text-gray-900 font-medium">
                {dispense.quantity ? roundWhole(dispense.quantity) : "-"}
              </span>
            </div>

            {/* Status */}
            <div
              className={cn(
                "bg-white flex flex-col justify-center py-2 px-3 col-start-4",
                !readOnly && "xl:min-w-48",
              )}
            >
              {readOnly ? (
                <Badge
                  variant={MEDICATION_DISPENSE_STATUS_COLORS[dispense.status]}
                  className="self-start"
                >
                  {t(dispense.status)}
                </Badge>
              ) : (
                <DispenseStatusSelect
                  dispense={dispense}
                  disabled={orderClosed}
                />
              )}
            </div>

            {/* Actions */}
            {edit && (
              <div className="bg-white flex items-center justify-center py-2 px-3 col-start-5">
                {canEditDispense(dispense) && (
                  <EditDispenseSheet
                    facilityId={edit.facilityId}
                    locationId={edit.locationId}
                    draftInvoiceId={edit.draftInvoiceId}
                    dispense={dispense}
                  />
                )}
              </div>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

const DispenseStatusSelect = ({
  dispense,
  disabled,
}: {
  dispense: MedicationDispenseRead;
  disabled?: boolean;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const { mutate: updateDispense } = useMutation({
    mutationFn: mutate(medicationDispenseApi.update, {
      pathParams: { id: dispense.id },
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["medication_dispense"] });
      toast.success(t("dispense_status_updated"));
    },
  });

  return (
    <Select
      disabled={disabled || !EDITABLE_STATUSES.includes(dispense.status)}
      value={dispense.status.toString()}
      onValueChange={(value) =>
        updateDispense({
          id: dispense.id,
          status: value as MedicationDispenseStatus,
        })
      }
    >
      <SelectTrigger>
        <SelectValue placeholder={t("select_status")} />
      </SelectTrigger>
      <SelectContent>
        {getStatusOptions(dispense.charge_item).map((status) => (
          <SelectItem key={status} value={status.toString()}>
            <Badge variant={MEDICATION_DISPENSE_STATUS_COLORS[status]}>
              {t(status)}
            </Badge>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};
/**
 * Renders a dispense items table inside the shared grid container.
 * Use when displaying a flat list of dispenses (e.g. grouped by invoice)
 * without prescription/other-item header context.
 */
export function DispenseItemsTableCard({
  dispenses,
  edit,
  isFetching,
  orderClosed,
  readOnly,
}: {
  dispenses: MedicationDispenseRead[];
  edit?: DispenseEditContext;
  isFetching?: boolean;
  orderClosed?: boolean;
  /** Shows the status as a badge, with no control to change it. */
  readOnly?: boolean;
}) {
  return (
    <div
      className={cn(
        "bg-gray-200 border border-gray-200 rounded-md overflow-hidden grid gap-px",
        edit
          ? "grid-cols-[1fr_1fr_auto_minmax(10rem,auto)_auto]"
          : readOnly
            ? "grid-cols-[1fr_1fr_auto_auto]"
            : "grid-cols-[1fr_1fr_auto_minmax(10rem,auto)]",
        isFetching && "animate-pulse opacity-20 pointer-events-none",
      )}
    >
      <DispenseItemsTable
        dispenses={dispenses}
        edit={edit}
        orderClosed={orderClosed}
        readOnly={readOnly}
      />
    </div>
  );
}
