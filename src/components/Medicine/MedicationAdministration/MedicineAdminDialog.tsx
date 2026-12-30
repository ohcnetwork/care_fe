import { useMutation } from "@tanstack/react-query";
import React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import mutate from "@/Utils/request/mutate";
import { MedicationAdministrationRequest } from "@/types/emr/medicationAdministration/medicationAdministration";
import medicationAdministrationApi from "@/types/emr/medicationAdministration/medicationAdministrationApi";
import { MedicationRequestRead } from "@/types/emr/medicationRequest/medicationRequest";
import {
  type AdministrableProductType,
  ProductKnowledgeType,
} from "@/types/inventory/productKnowledge/productKnowledge";

import { MedicineAdminForm } from "./MedicineAdminForm";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  medication: MedicationRequestRead;
  lastAdministeredDate?: string;
  lastAdministeredBy?: string;
  administrationRequest: MedicationAdministrationRequest;
  patientId: string;
  otherGroupRequests?: MedicationRequestRead[];
  productType: AdministrableProductType;
  onMedicationChange?: (medication: MedicationRequestRead) => void;
  /**
   * Set when the order can no longer be given, such as one put on hold after
   * the dialog opened. Shown in place of saving.
   */
  blockedReason?: string;
}

export const MedicineAdminDialog = ({
  open,
  onOpenChange,
  medication,
  lastAdministeredDate,
  lastAdministeredBy,
  administrationRequest: initialRequest,
  patientId,
  otherGroupRequests,
  productType,
  onMedicationChange,
  blockedReason,
}: Props) => {
  const { t } = useTranslation();

  const [administrationRequest, setAdministrationRequest] =
    React.useState<MedicationAdministrationRequest>(initialRequest);
  const [isFormValid, setIsFormValid] = React.useState(true);

  const { mutate: upsertAdministration, isPending } = useMutation({
    // A disconnected save must fail in this dialog, never queue for reconnect.
    networkMode: "always",
    mutationFn: mutate(medicationAdministrationApi.upsert, {
      pathParams: { patientId: patientId },
    }),
    onSuccess: () => {
      onOpenChange(false);
      toast.success(
        t(
          productType === ProductKnowledgeType.medication
            ? "medication_administration_saved"
            : "nutritional_product_administration_saved",
        ),
      );
    },
  });

  const getButtonText = () => {
    if (isPending) return t("saving");
    if (administrationRequest.id) return t("update");
    return productType === ProductKnowledgeType.medication
      ? t("administer_medicine")
      : t("record_intake");
  };

  const handleSubmit = () => {
    upsertAdministration({
      datapoints: [administrationRequest],
    });
  };

  return (
    <Dialog open={open} onOpenChange={isPending ? undefined : onOpenChange}>
      <DialogContent
        showCloseButton={!isPending}
        className="max-h-screen overflow-auto max-w-xl"
      >
        <DialogHeader>
          <div className="flex items-center justify-between">
            <DialogTitle className="text-xl">
              {administrationRequest.id
                ? t("edit_administration")
                : t(
                    productType === ProductKnowledgeType.medication
                      ? "administer_medicine"
                      : "record_intake",
                  )}
            </DialogTitle>
          </div>
        </DialogHeader>

        <fieldset className="min-w-0 py-4" disabled={isPending}>
          <MedicineAdminForm
            formId="single"
            medication={medication}
            lastAdministeredDate={lastAdministeredDate}
            lastAdministeredBy={lastAdministeredBy}
            administrationRequest={administrationRequest}
            onChange={setAdministrationRequest}
            onMedicationChange={onMedicationChange}
            isValid={setIsFormValid}
            otherGroupRequests={otherGroupRequests}
            productType={productType}
          />
        </fieldset>

        {blockedReason && (
          <p role="alert" className="text-sm text-destructive">
            {blockedReason}
          </p>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            disabled={isPending}
            onClick={() => onOpenChange(false)}
          >
            {t("cancel")}
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isPending || !isFormValid || !!blockedReason}
          >
            {getButtonText()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
