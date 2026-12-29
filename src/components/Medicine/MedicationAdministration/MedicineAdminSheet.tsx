import { useMutation } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { ProductKnowledgeSelect } from "@/pages/Facility/services/inventory/ProductKnowledgeSelect";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { MedicationAdministrationRequest } from "@/types/emr/medicationAdministration/medicationAdministration";
import medicationAdministrationApi from "@/types/emr/medicationAdministration/medicationAdministrationApi";
import {
  MedicationRequestRead,
  displayMedicationName,
} from "@/types/emr/medicationRequest/medicationRequest";
import {
  type AdministrableProductType,
  ProductKnowledgeType,
} from "@/types/inventory/productKnowledge/productKnowledge";
import mutate from "@/Utils/request/mutate";

import { MedicineAdminForm } from "./MedicineAdminForm";
import {
  GroupedMedication,
  UnprescribedProduct,
  createMedicationAdministrationRequest,
  createUnprescribedAdministrationRequest,
  getLatestActiveRequest,
  unprescribedFromCode,
  unprescribedFromProduct,
} from "./utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  medications: MedicationRequestRead[];
  lastAdministeredDates?: Record<string, string>;
  patientId: string;
  encounterId: string;
  productType: AdministrableProductType;
  selectedGroup?: GroupedMedication;
}

interface MedicineListItemProps {
  medicine: MedicationRequestRead;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  administrationRequest?: MedicationAdministrationRequest;
  lastAdministeredDate?: string;
  lastAdministeredBy?: string;
  onAdministrationChange: (request: MedicationAdministrationRequest) => void;
  isValid: (valid: boolean) => void;
  productType: AdministrableProductType;
}

const MedicineListItem = ({
  medicine,
  isSelected,
  onSelect,
  administrationRequest,
  lastAdministeredDate,
  lastAdministeredBy,
  onAdministrationChange,
  isValid,
  productType,
}: MedicineListItemProps) => {
  const { t } = useTranslation();

  return (
    <div className="border-b border-gray-200 py-4">
      <div className="flex items-start justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="font-medium">
              {displayMedicationName(medicine)}
            </span>
            {medicine.dosage_instruction.some((di) => di.as_needed_boolean) && (
              <span className="text-sm text-rose-500">
                {t("as_needed_prn")}
              </span>
            )}
          </div>
          {medicine.note && (
            <p className="text-sm text-gray-500 italic whitespace-pre-wrap break-words">
              {medicine.note}
            </p>
          )}
        </div>
        <div className="mt-1 mr-6">
          <Checkbox
            checked={isSelected}
            onCheckedChange={onSelect}
            aria-label={t("select_for_administration")}
          />
        </div>
      </div>

      <div
        className={`grid gap-4 overflow-hidden transition-all ${
          isSelected ? "grid-rows-[1fr] mt-4" : "grid-rows-[0fr]"
        }`}
      >
        <div className="min-h-0">
          {isSelected && administrationRequest && (
            <MedicineAdminForm
              medication={medicine}
              lastAdministeredDate={lastAdministeredDate}
              lastAdministeredBy={lastAdministeredBy}
              formId={medicine.id}
              administrationRequest={administrationRequest}
              onChange={onAdministrationChange}
              isValid={isValid}
              productType={productType}
            />
          )}
        </div>
      </div>
    </div>
  );
};

interface UnprescribedListItemProps {
  name: string;
  administrationRequest: MedicationAdministrationRequest;
  formId: string;
  onRemove: () => void;
  onAdministrationChange: (request: MedicationAdministrationRequest) => void;
  isValid: (valid: boolean) => void;
  productType: AdministrableProductType;
}

const UnprescribedListItem = ({
  name,
  administrationRequest,
  formId,
  onRemove,
  onAdministrationChange,
  isValid,
  productType,
}: UnprescribedListItemProps) => {
  const { t } = useTranslation();

  return (
    <div className="border-b border-gray-200 py-4">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium">{name}</span>
          <Badge variant="secondary">{t("not_prescribed")}</Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="mr-4 text-gray-500"
          aria-label={t("remove")}
          onClick={onRemove}
        >
          <X className="size-4" />
        </Button>
      </div>
      <div className="mt-4">
        <MedicineAdminForm
          formId={formId}
          productName={name}
          administrationRequest={administrationRequest}
          onChange={onAdministrationChange}
          isValid={isValid}
          productType={productType}
        />
      </div>
    </div>
  );
};

export function MedicineAdminSheet({
  open,
  onOpenChange,
  medications,
  lastAdministeredDates,
  patientId,
  encounterId,
  selectedGroup,
  productType,
}: Props) {
  const { t } = useTranslation();

  const [selectedMedicines, setSelectedMedicines] = useState<Set<string>>(
    new Set(),
  );
  const [administrationRequests, setAdministrationRequests] = useState<
    Record<string, MedicationAdministrationRequest>
  >({});
  const [formValidation, setFormValidation] = useState<Record<string, boolean>>(
    {},
  );
  // Given without a prescription, keyed by product
  const [unprescribedMedicines, setUnprescribedMedicines] = useState<
    Record<string, UnprescribedProduct>
  >({});
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const isMedication = productType === ProductKnowledgeType.medication;
  // Nutritional products are picked from the facility's product knowledge
  const { facilityId } = useCurrentFacilitySilently();
  const canAddUnprescribed = isMedication || !!facilityId;
  const unprescribedKeys = Object.keys(unprescribedMedicines);

  // Pre-select the latest active request when opening with a selectedGroup
  useEffect(() => {
    if (open && selectedGroup) {
      const latestRequest = getLatestActiveRequest(selectedGroup);
      if (latestRequest) {
        setSelectedMedicines(new Set([latestRequest.id]));
        setAdministrationRequests((prev) => ({
          ...prev,
          [latestRequest.id]: createMedicationAdministrationRequest(
            latestRequest,
            encounterId,
          ),
        }));
      }
    }
  }, [open, selectedGroup, encounterId]);

  const { mutate: upsertAdministrations, isPending } = useMutation({
    mutationFn: mutate(medicationAdministrationApi.upsert, {
      pathParams: { patientId },
    }),
    onSuccess: () => {
      toast.success(
        t(
          productType === ProductKnowledgeType.medication
            ? "medication_administration_saved"
            : "nutritional_product_administration_saved",
        ),
      );
      handleClose();
    },
  });

  const handleSelect = useCallback(
    (id: string, checked: boolean) => {
      setSelectedMedicines((prev) => {
        const next = new Set(prev);
        if (checked) {
          next.add(id);
          const medicine = medications.find((m) => m.id === id);
          if (medicine) {
            setAdministrationRequests((prev) => ({
              ...prev,
              [id]: createMedicationAdministrationRequest(
                medicine,
                encounterId,
              ),
            }));
          }
        } else {
          next.delete(id);
          setAdministrationRequests((prev) => {
            const { [id]: _, ...rest } = prev;
            return rest;
          });
        }
        return next;
      });
    },
    [medications, encounterId],
  );

  // A selected order can stop being eligible while the sheet is open (put on
  // hold or ended elsewhere). Its row is gone, so it must not be submitted.
  const administrationIds = useMemo(
    () => [
      ...Array.from(selectedMedicines).filter((id) =>
        medications.some((medication) => medication.id === id),
      ),
      ...Object.keys(unprescribedMedicines),
    ],
    [selectedMedicines, medications, unprescribedMedicines],
  );

  const handleSubmit = (e: React.SyntheticEvent) => {
    e.preventDefault();
    const administrations = administrationIds.map(
      (id) => administrationRequests[id],
    );
    upsertAdministrations({
      datapoints: administrations,
    });
  };

  const handleClose = () => {
    onOpenChange(false);
    setSelectedMedicines(new Set());
    setAdministrationRequests({});
    setUnprescribedMedicines({});
    setIsPickerOpen(false);
  };

  const handleAddUnprescribed = (item: UnprescribedProduct) => {
    const key = item.productId;
    if (unprescribedMedicines[key]) return;
    setUnprescribedMedicines((prev) => ({ ...prev, [key]: item }));
    setAdministrationRequests((prev) => ({
      ...prev,
      [key]: createUnprescribedAdministrationRequest(item, encounterId),
    }));
  };

  const handleRemoveUnprescribed = (key: string) => {
    setUnprescribedMedicines(({ [key]: _, ...rest }) => rest);
    setAdministrationRequests(({ [key]: _, ...rest }) => rest);
    setFormValidation(({ [key]: _, ...rest }) => rest);
  };

  const handleAdministrationChange = useCallback(
    (medicineId: string, request: MedicationAdministrationRequest) => {
      setAdministrationRequests((prev) => ({
        ...prev,
        [medicineId]: request,
      }));
    },
    [],
  );

  const handleFormValidation = useCallback(
    (medicineId: string, isValid: boolean) => {
      setFormValidation((prev) => ({
        ...prev,
        [medicineId]: isValid,
      }));
    },
    [],
  );

  const isAllFormsValid = useMemo(
    () => administrationIds.every((id) => formValidation[id] !== false),
    [administrationIds, formValidation],
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="lg" className="overflow-hidden">
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col"
        >
          <SheetHeader>
            <SheetTitle>
              {productType === ProductKnowledgeType.medication
                ? t("administer_medicines")
                : t("record_intake")}
            </SheetTitle>
          </SheetHeader>

          <SheetBody>
            <div className="space-y-2">
              {medications.map((medicine) => (
                <MedicineListItem
                  key={medicine.id}
                  medicine={medicine}
                  isSelected={selectedMedicines.has(medicine.id)}
                  onSelect={(checked) => handleSelect(medicine.id, checked)}
                  administrationRequest={administrationRequests[medicine.id]}
                  lastAdministeredDate={lastAdministeredDates?.[medicine.id]}
                  onAdministrationChange={(request) =>
                    handleAdministrationChange(medicine.id, request)
                  }
                  isValid={(valid) => handleFormValidation(medicine.id, valid)}
                  productType={productType}
                />
              ))}
              {unprescribedKeys.map((key) => (
                <UnprescribedListItem
                  key={key}
                  name={unprescribedMedicines[key].productName}
                  administrationRequest={administrationRequests[key]}
                  formId={key}
                  onRemove={() => handleRemoveUnprescribed(key)}
                  onAdministrationChange={(request) =>
                    handleAdministrationChange(key, request)
                  }
                  isValid={(valid) => handleFormValidation(key, valid)}
                  productType={productType}
                />
              ))}
            </div>
            {canAddUnprescribed && (
              <div className="pt-4">
                {!isPickerOpen ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsPickerOpen(true)}
                  >
                    <Plus className="size-4" />
                    {isMedication
                      ? t("add_medication")
                      : t("add_nutritional_product")}
                  </Button>
                ) : isMedication ? (
                  <ValueSetSelect
                    system="system-medication"
                    placeholder={t("search_medications")}
                    searchPostFix=" clinical drug"
                    open={isPickerOpen}
                    onOpenChange={setIsPickerOpen}
                    onSelect={(code) =>
                      handleAddUnprescribed(unprescribedFromCode(code))
                    }
                    className="w-full"
                  />
                ) : (
                  <ProductKnowledgeSelect
                    productType={ProductKnowledgeType.nutritional_product}
                    placeholder={t("search_nutritional_product")}
                    onChange={(product) => {
                      if (!product) return;
                      handleAddUnprescribed(unprescribedFromProduct(product));
                      setIsPickerOpen(false);
                    }}
                    disableFavorites
                    defaultOpen
                    className="w-full"
                  />
                )}
              </div>
            )}
          </SheetBody>

          <SheetFooter>
            <Button type="button" variant="outline" onClick={handleClose}>
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              className="bg-primary-700 hover:bg-primary-700/90"
              disabled={
                administrationIds.length === 0 || isPending || !isAllFormsValid
              }
              onClick={(e) => {
                e.preventDefault();
                handleSubmit(e);
              }}
            >
              {isPending
                ? t("saving")
                : `${
                    isMedication
                      ? t("administer_medicines")
                      : t("record_intake")
                  } (${administrationIds.length})`}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
