import {
  needsPrescription,
  rejectsRequest,
} from "@/pages/Facility/services/inventory/sync/policy";
import useInventoryStatus from "@/pages/Facility/services/inventory/sync/useInventoryStatus";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { PencilIcon, ReplaceIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  SubstitutionFormValues,
  SubstitutionSheet,
} from "@/components/Medication/SubstitutionSheet";
import { DosageInstructionList } from "@/components/Medicine/DosageInstructionList";
import { FormattedDosage } from "@/components/Medicine/FormattedDosage";
import { formatDuration, formatFrequency } from "@/components/Medicine/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { DispenseLotSelector } from "@/pages/Facility/services/inventory/DispenseLotSelector";
import { LotSelection } from "@/pages/Facility/services/pharmacy/billMedications/formSchema";

import { ChargeItemRead } from "@/types/billing/chargeItem/chargeItem";
import chargeItemApi from "@/types/billing/chargeItem/chargeItemApi";
import {
  getSubstitutionReasonDisplay,
  getSubstitutionTypeDisplay,
  MedicationDispenseCreate,
  MedicationDispenseRead,
  MedicationDispenseStatus,
} from "@/types/emr/medicationDispense/medicationDispense";
import medicationDispenseApi from "@/types/emr/medicationDispense/medicationDispenseApi";
import { displayMedicationName } from "@/types/emr/medicationRequest/medicationRequest";

import {
  add,
  isEqual,
  isLessThanOrEqual,
  isPositive,
  roundWhole,
} from "@/Utils/decimal";
import { useBatchRequest } from "@/Utils/request/batch";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { formatDateTime, formatName } from "@/Utils/utils";

interface Props {
  facilityId: string;
  locationId: string;
  dispense: MedicationDispenseRead;
  /**
   * When set, the replacement dispense's charge item is appended to this draft
   * invoice. When unset, it stays unbilled.
   */
  draftInvoiceId?: string;
}

/**
 * Overlay to edit the lot / quantity / substitution of an existing
 * medication dispense.
 *
 * Editing never mutates the original dispense in place — when there are
 * changes, the original dispense is marked as `cancelled` (restoring its
 * stock) and a replacement dispense is created under the same dispense
 * order (carrying the same authorizing request) in a single batch request.
 * The replacement's charge item is then appended to the draft invoice, if any.
 * When there are no changes, nothing is submitted.
 */
export function EditDispenseSheet({
  facilityId,
  locationId,
  dispense,
  draftInvoiceId,
}: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const { mutateAsync: attachChargeItemsToInvoice } = useMutation({
    mutationFn: mutate(chargeItemApi.addChargeItemsToInvoice, {
      pathParams: { facilityId, invoiceId: draftInvoiceId ?? "" },
    }),
  });

  const medication = dispense.authorizing_request;
  const dispensedPk = dispense.item.product.product_knowledge;

  // Substitution currently recorded on the dispense — the dispensed product
  // is the substitute.
  const initialSubstitution: SubstitutionFormValues | null = dispense
    .substitution?.was_substituted
    ? {
        substitutedProductKnowledge: dispensedPk,
        type: dispense.substitution.substitution_type,
        reason: dispense.substitution.reason,
      }
    : null;

  const [open, setOpen] = useState(false);
  const [lot, setLot] = useState<LotSelection | null>(null);
  const [substitution, setSubstitution] =
    useState<SubstitutionFormValues | null>(initialSubstitution);

  // Product whose lots can be dispensed: the substitute when set, else the
  // originally prescribed product (falling back to the dispensed product
  // when the request has no linked product).
  const basePk =
    medication?.requested_product ??
    (initialSubstitution ? undefined : dispensedPk);
  const effectivePk =
    substitution?.substitutedProductKnowledge ?? basePk ?? dispensedPk;

  const sync = useInventoryStatus(locationId, { enabled: open });
  const needsOrder =
    !!sync.data &&
    (medication
      ? rejectsRequest(medication)
      : needsPrescription(sync.data, effectivePk));

  const initialLot = (): LotSelection => ({
    item: dispense.item,
    quantity: roundWhole(dispense.quantity),
    autoSelected: false,
  });

  const applySubstitution = (value: SubstitutionFormValues | null) => {
    setSubstitution(value);
    const nextPk = value?.substitutedProductKnowledge ?? basePk ?? dispensedPk;
    if (nextPk.id === dispensedPk.id) {
      // Switching back to the dispensed product restores the original lot.
      setLot(initialLot());
    } else {
      // Substituting to a different product: clear the current lot so the
      // auto-select effect picks an eligible lot for the new product.
      setLot(null);
    }
  };

  // The list endpoint's read shape doesn't carry the encounter for dispenses
  // without an authorizing request; recover it from the retrieve shape.
  const encounterFromRequest = dispense.authorizing_request?.encounter;
  const { data: retrievedDispense } = useQuery({
    queryKey: ["medication_dispense_retrieve", dispense.id],
    queryFn: query(medicationDispenseApi.get, {
      pathParams: { id: dispense.id },
    }),
    enabled: open && !encounterFromRequest,
  });
  const encounterId = encounterFromRequest ?? retrievedDispense?.encounter.id;

  const { mutate: saveEdit, isPending: isSaving } = useBatchRequest({
    onSuccess: async (response) => {
      // Settle only the replacement's charge item — the cancelled original's
      // charge item is excluded by matching on its reference id.
      const replacement = response.results.find(
        (result) => result.reference_id === `replace_${dispense.id}`,
      );
      const chargeItem = (
        replacement?.data as { charge_item?: ChargeItemRead } | undefined
      )?.charge_item;
      if (chargeItem && draftInvoiceId) {
        await attachChargeItemsToInvoice({ charge_items: [chargeItem.id] });
      }

      queryClient.invalidateQueries({ queryKey: ["medication_dispense"] });
      queryClient.invalidateQueries({ queryKey: ["dispenseOrder"] });
      queryClient.invalidateQueries({ queryKey: ["invoice"] });
      toast.success(t("dispense_updated_successfully"));
      setOpen(false);
    },
  });

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen) {
      setLot(initialLot());
      setSubstitution(initialSubstitution);
    }
  };

  const substitutionChanged =
    (substitution?.substitutedProductKnowledge.id ?? null) !==
      (initialSubstitution?.substitutedProductKnowledge.id ?? null) ||
    substitution?.type !== initialSubstitution?.type ||
    substitution?.reason !== initialSubstitution?.reason;

  const isSameLot = lot?.item.id === dispense.item.id;
  const hasChanges =
    !!lot &&
    (substitutionChanged ||
      !isSameLot ||
      !isEqual(lot.quantity || "0", dispense.quantity));

  // Only native CARE restores canceled stock in this transaction. Linked
  // stores wait for Odoo to release the hold and refresh the free quantity.
  const maxQuantity = lot
    ? isSameLot && sync.data === null && !sync.isError
      ? add(lot.item.net_content, dispense.quantity).toString()
      : lot.item.net_content
    : "0";

  const isQuantityValid =
    !!lot &&
    isPositive(lot.quantity || "0") &&
    isLessThanOrEqual(lot.quantity, maxQuantity);

  const handleSave = () => {
    if (!lot) return;

    if (!hasChanges) {
      setOpen(false);
      return;
    }

    if (
      !encounterId ||
      needsOrder ||
      sync.isError ||
      sync.isPending ||
      !isQuantityValid
    )
      return;

    const createBody: MedicationDispenseCreate = {
      status: dispense.status,
      category: dispense.category,
      when_prepared: new Date(),
      note: dispense.note,
      dosage_instruction: dispense.dosage_instruction ?? [],
      substitution: substitution
        ? {
            was_substituted: true,
            substitution_type: substitution.type,
            reason: substitution.reason,
          }
        : undefined,
      encounter: encounterId,
      location: locationId,
      // The replacement carries the same authorizing request as the original.
      authorizing_request: medication?.id ?? null,
      item: lot.item.id,
      quantity: lot.quantity,
      // A correction of a partial fill must not close the remaining request.
      fully_dispensed:
        !sync.data || !medication || medication.dispense_status === "complete",
      order: dispense.order.id,
    };

    saveEdit([
      {
        api: medicationDispenseApi.update,
        pathParams: { id: dispense.id },
        referenceId: `cancel_${dispense.id}`,
        body: { status: MedicationDispenseStatus.cancelled },
      },
      {
        api: medicationDispenseApi.create,
        referenceId: `replace_${dispense.id}`,
        body: createBody,
      },
    ]);
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t("edit_dispense")}>
              <PencilIcon className="size-4" />
            </Button>
          </SheetTrigger>
        </TooltipTrigger>
        <TooltipContent>{t("edit_dispense")}</TooltipContent>
      </Tooltip>
      <SheetContent size="md">
        <SheetHeader>
          <SheetTitle>{t("edit_dispense")}</SheetTitle>
          <SheetDescription>{t("edit_dispense_description")}</SheetDescription>
        </SheetHeader>

        <SheetBody>
          <ExistingDispenseDetails dispense={dispense} />

          {medication && (
            <div className="flex flex-col gap-2">
              <SubstitutionSheet
                original={{
                  productKnowledge: medication.requested_product ?? null,
                  medicationName: displayMedicationName(medication),
                }}
                initialValue={substitution}
                onSave={applySubstitution}
                onClear={() => applySubstitution(null)}
                trigger={
                  <Button
                    variant="outline"
                    disabled={isSaving}
                    className="w-fit"
                  >
                    <ReplaceIcon />
                    {t("substitute")}
                  </Button>
                }
              />

              {substitution && (
                <div className="flex flex-col gap-1 rounded-md border border-orange-200 bg-orange-50 p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <Badge variant="orange">{t("substituted")}</Badge>
                    <span className="font-semibold text-gray-900 wrap-anywhere">
                      {substitution.substitutedProductKnowledge.name}
                    </span>
                  </div>
                  <span className="text-xs text-gray-600">
                    {getSubstitutionTypeDisplay(t, substitution.type)}
                    <span className="mx-1.5 text-gray-400">·</span>
                    {getSubstitutionReasonDisplay(t, substitution.reason)}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <div className="flex flex-col gap-2 w-full">
              <Label>{t("select_lot")}</Label>
              <DispenseLotSelector
                facilityId={facilityId}
                locationId={locationId}
                productKnowledgeId={effectivePk.id}
                value={lot ?? undefined}
                selected={lot ? [lot] : []}
                onChange={(items) => {
                  // Single-lot behaviour: keep the newly toggled lot (if any),
                  // carrying over the entered quantity.
                  const next =
                    items.find((i) => i.item.id !== lot?.item.id) ?? items[0];
                  setLot(
                    next
                      ? { ...next, quantity: lot?.quantity ?? next.quantity }
                      : null,
                  );
                }}
                disabled={isSaving}
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="edit-dispense-quantity">{t("quantity")}</Label>
              <Input
                id="edit-dispense-quantity"
                type="number"
                min={0}
                max={maxQuantity}
                value={lot?.quantity ?? ""}
                onChange={(e) =>
                  lot &&
                  setLot({
                    ...lot,
                    quantity: e.target.value ? roundWhole(e.target.value) : "",
                  })
                }
                className="w-28"
                placeholder="0"
                disabled={isSaving || !lot}
              />
              {lot && !isQuantityValid && (
                <span className="text-sm text-red-600">
                  {isPositive(lot.quantity || "0")
                    ? t("insufficient_stock")
                    : t("quantity_must_be_greater_than_zero")}
                </span>
              )}
            </div>
          </div>
        </SheetBody>

        {needsOrder && (
          <p role="alert" className="px-4 text-sm text-red-700">
            {t("odoo_prescription_required")}
          </p>
        )}
        <SheetFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={isSaving}
          >
            {t("cancel")}
          </Button>
          <Button
            onClick={handleSave}
            disabled={
              isSaving ||
              !lot ||
              sync.isError ||
              sync.isPending ||
              needsOrder ||
              !isQuantityValid ||
              (hasChanges && !encounterId)
            }
          >
            {t("save_changes")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Read-only summary of the dispense being edited: the dispensed medicine
 * (with substitution context when it differs from what was prescribed),
 * current lot & quantity, prescriber details, and the dosage instructions.
 */
function ExistingDispenseDetails({
  dispense,
}: {
  dispense: MedicationDispenseRead;
}) {
  const { t } = useTranslation();

  const medication = dispense.authorizing_request;
  const batchNumber = dispense.item.product.batch?.lot_number;
  const expiryDate = dispense.item.product.expiration_date;
  const baseUnit =
    dispense.item.product.product_knowledge.base_unit?.display || t("units");
  const instructions = dispense.dosage_instruction?.length
    ? dispense.dosage_instruction
    : (medication?.dosage_instruction ?? []);
  const substitution = dispense.substitution?.was_substituted
    ? dispense.substitution
    : undefined;

  const dispensedName = dispense.item.product.product_knowledge.name;
  const prescribedName = medication ? displayMedicationName(medication) : "";
  // Only surface the prescribed medicine when it differs from what is being
  // dispensed — otherwise showing the same name twice adds nothing.
  const isDifferentFromPrescribed =
    !!prescribedName && prescribedName !== dispensedName;

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm">
      {/* Dispensed medicine (with substitution context) + lot & quantity */}
      <div className="flex flex-col gap-0.5">
        {isDifferentFromPrescribed && (
          <span className="text-xs italic text-gray-500 line-through">
            {prescribedName}
          </span>
        )}
        <span className="flex items-center gap-2 font-semibold text-gray-900">
          <span className="wrap-anywhere">{dispensedName}</span>
          {(isDifferentFromPrescribed || substitution) && (
            <Badge variant="orange">{t("substituted")}</Badge>
          )}
        </span>
        {substitution && (
          <span className="text-xs text-gray-600">
            {getSubstitutionTypeDisplay(t, substitution.substitution_type)}
            <span className="mx-1.5 text-gray-400">·</span>
            {getSubstitutionReasonDisplay(t, substitution.reason)}
          </span>
        )}
        <span className="text-xs text-gray-600">
          {batchNumber && (
            <>
              {t("batch")}:{" "}
              <span className="font-medium text-gray-900">{batchNumber}</span>
              <span className="mx-1.5 text-gray-400">·</span>
            </>
          )}
          {expiryDate && (
            <>
              {t("expiry_abbreviated")}:{" "}
              <span className="font-medium text-gray-900">
                {format(new Date(expiryDate), "dd/MM/yyyy")}
              </span>
              <span className="mx-1.5 text-gray-400">·</span>
            </>
          )}
          {t("quantity")}:{" "}
          <span className="font-medium text-gray-900">
            {roundWhole(dispense.quantity)} {baseUnit}
          </span>
        </span>
      </div>

      {/* Prescriber details — the medicine name is already shown above */}
      {medication && (
        <div className="flex flex-col gap-0.5 border-t border-gray-200 pt-2">
          <span className="text-xs text-gray-600">
            {t("prescribed_by")}:{" "}
            <span className="font-medium text-gray-900">
              {formatName(medication.requester ?? medication.created_by)}
            </span>
            <span className="mx-1.5 text-gray-400">·</span>
            {formatDateTime(medication.authored_on)}
          </span>
          {medication.note && (
            <span className="text-xs text-gray-600">
              {t("note")}: {medication.note}
            </span>
          )}
        </div>
      )}

      {/* Dosage instructions */}
      {instructions.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-gray-200 pt-2">
          <span className="text-xs font-medium text-gray-500">
            {t("instructions")}
          </span>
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
      )}

      {/* Dispense note */}
      {dispense.note && (
        <div className="flex flex-col gap-0.5 border-t border-gray-200 pt-2">
          <span className="text-xs font-medium text-gray-500">{t("note")}</span>
          <span className="text-gray-900">{dispense.note}</span>
        </div>
      )}
    </div>
  );
}
