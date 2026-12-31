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
import { omitEmptyDose } from "./utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Absent when editing an administration recorded without a prescription. */
  medication?: MedicationRequestRead;
  /** Name of what is given when there is no prescription */
  productName?: string;
  lastAdministeredDate?: string;
  lastAdministeredBy?: string;
  administrationRequest: MedicationAdministrationRequest;
  patientId: string;
  otherGroupRequests?: MedicationRequestRead[];
  productType: AdministrableProductType;
  onMedicationChange?: (medication: MedicationRequestRead) => void;
  /** When false, the dialog only shows the administration and cannot save */
  canWrite?: boolean;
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
  productName,
  lastAdministeredDate,
  lastAdministeredBy,
  administrationRequest: initialRequest,
  patientId,
  otherGroupRequests,
  productType,
  onMedicationChange,
  canWrite = true,
  blockedReason,
}: Props) => {
  const { t } = useTranslation();

  const [administrationRequest, setAdministrationRequest] =
    React.useState<MedicationAdministrationRequest>(initialRequest);
  const [isFormValid, setIsFormValid] = React.useState(true);

  // Update state when initialRequest changes
  React.useEffect(() => {
    setAdministrationRequest(initialRequest);
  }, [initialRequest]);

  const { mutate: upsertAdministration, isPending } = useMutation({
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
      datapoints: [omitEmptyDose(administrationRequest)],
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-screen overflow-auto max-w-xl">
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

        <div className="py-4">
          <MedicineAdminForm
            key={medication?.id}
            formId="single"
            medication={medication}
            productName={productName}
            lastAdministeredDate={lastAdministeredDate}
            lastAdministeredBy={lastAdministeredBy}
            administrationRequest={administrationRequest}
            onChange={setAdministrationRequest}
            onMedicationChange={onMedicationChange}
            isValid={setIsFormValid}
            otherGroupRequests={otherGroupRequests}
            productType={productType}
          />
        </div>

        {blockedReason && (
          <p role="alert" className="text-sm text-destructive">
            {blockedReason}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {canWrite ? t("cancel") : t("close")}
          </Button>
          {canWrite && (
            <Button
              onClick={handleSubmit}
              disabled={isPending || !isFormValid || !!blockedReason}
            >
              {getButtonText()}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
