import { navigate } from "@/lib/router/navigate";
import {
  completesRequest,
  type DispenseAttempt,
  dispenseAttempt,
  needsPrescription,
  rejectsRequest,
} from "@/pages/Facility/services/inventory/sync/policy";
import useInventoryStatus from "@/pages/Facility/services/inventory/sync/useInventoryStatus";
import { BillMedicationLineItemSchemaType } from "@/pages/Facility/services/pharmacy/billMedications/formSchema";
import { createAndIssueInvoice } from "@/pages/Facility/services/pharmacy/utils/createAndIssueInvoice";
import usePatientDefaultBillingAccount from "@/types/billing/account/hooks/useDefaultBillingAccount";
import {
  ChargeItemBatchResponse,
  extractChargeItemsFromBatchResponse,
} from "@/types/billing/chargeItem/chargeItem";
import { InvoiceCreate } from "@/types/billing/invoice/invoice";
import {
  DispenseOrderBatchResponse,
  DispenseOrderRead,
} from "@/types/emr/dispenseOrder/dispenseOrder";
import {
  MedicationDispenseCreate,
  MedicationDispenseStatus,
} from "@/types/emr/medicationDispense/medicationDispense";
import medicationDispenseApi from "@/types/emr/medicationDispense/medicationDispenseApi";
import { MedicationCategory } from "@/types/emr/medicationRequest/medicationRequest";
import { PrescriptionStatus } from "@/types/emr/prescription/prescription";
import prescriptionApi from "@/types/emr/prescription/prescriptionApi";
import { BatchRequestObject, useBatchRequest } from "@/Utils/request/batch";
import { HTTPError } from "@/Utils/request/types";
import { generateAlternateIdentifier } from "@/Utils/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

interface Options {
  facilityId: string;
  locationId: string;
  patientId: string;
  fallbackEncounterId: string;
}

export default function useBillMedications({
  facilityId,
  locationId,
  patientId,
  fallbackEncounterId,
}: Options) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const sync = useInventoryStatus(locationId);
  const pending = useRef<DispenseAttempt | null>(null);
  useEffect(() => {
    pending.current = null;
  }, [patientId, locationId]);

  const { data: account, refetch: refetchAccount } =
    usePatientDefaultBillingAccount({
      patientId,
      facilityId,
    });

  const dispenseMutation = useBatchRequest({
    onError: (error) => {
      // CARE already displays validation errors returned by individual lines.
      if (
        sync.data &&
        (!(error instanceof HTTPError) ||
          error.status >= 500 ||
          error.status === 408)
      ) {
        toast.error(t("odoo_dispense_uncertain"));
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["prescription", patientId],
      });
      queryClient.invalidateQueries({
        queryKey: ["medication_requests", patientId],
      });
      queryClient.invalidateQueries({
        queryKey: ["accounts", patientId],
      });
      queryClient.invalidateQueries({ queryKey: ["dispenseOrder"] });
      queryClient.invalidateQueries({ queryKey: ["medication_dispense"] });
    },
  });

  const createInvoiceMutation = useMutation({
    mutationFn: (data: Pick<InvoiceCreate, "account" | "charge_items">) =>
      createAndIssueInvoice(facilityId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
    },
  });

  const billMedicationsMutation = useMutation({
    mutationFn: async ({
      items,
      prescriptionsToComplete,
    }: {
      items: BillMedicationLineItemSchemaType[];
      prescriptionsToComplete?: string[];
    }) => {
      if (sync.isPending || sync.isError) {
        toast.error(t("inventory_status_unavailable"));
        return;
      }
      if (
        sync.data &&
        items.some(
          (item) =>
            item.isSelected &&
            (item.medication
              ? rejectsRequest(item.medication) ||
                item.medication.dispense_status === "complete"
              : item.lots.some((lot) =>
                  needsPrescription(
                    sync.data,
                    lot.item.product.product_knowledge,
                  ),
                )),
        )
      ) {
        toast.error(t("odoo_prescription_required"));
        return;
      }
      // Keep the order identity if the server may have committed the batch
      // before the client lost its response. Never retry a dispense automatically.
      const attempt = sync.data
        ? dispenseAttempt(
            pending.current,
            patientId,
            locationId,
            generateAlternateIdentifier,
          )
        : null;
      pending.current = attempt;
      const requests = [
        ...getDispenseCreateRequests({
          linked: !!sync.data,
          items,
          locationId,
          fallbackEncounterId,
          alternateIdentifier:
            attempt?.id ?? generateAlternateIdentifier(patientId),
        }),

        ...(prescriptionsToComplete
          ? getPrescriptionCompletionRequest(prescriptionsToComplete, patientId)
          : []),
      ];

      const response = await dispenseMutation.mutateAsync(requests);
      if (pending.current === attempt) pending.current = null;

      const dispenseOrder = (response as DispenseOrderBatchResponse).results
        .map((item) => item.data?.order)
        .filter((item): item is DispenseOrderRead => !!item)[0];

      const chargeItems = extractChargeItemsFromBatchResponse(
        response as ChargeItemBatchResponse,
      );

      // Get the account ID from the account or refetch it if it's not available.
      const accountId = account?.id ?? (await refetchAccount()).data?.id;

      let invoiceFailed = false;
      let issuedInvoiceId: string | undefined;
      if (chargeItems.length > 0 && accountId) {
        try {
          const invoice = await createInvoiceMutation.mutateAsync({
            account: accountId,
            charge_items: chargeItems.map((item) => item.id),
          });
          issuedInvoiceId = invoice.id;
        } catch {
          // The dispenses are already saved and the mutation reports the error.
          // Continue to their order to retry billing without dispensing again.
          invoiceFailed = true;
        }
      }

      return { dispenseOrder, invoiceFailed, issuedInvoiceId };
    },
    onSuccess: (result) => {
      if (!result) return;
      const { dispenseOrder, invoiceFailed, issuedInvoiceId } = result;
      queryClient.invalidateQueries({ queryKey: ["medication_dispense"] });
      queryClient.invalidateQueries({ queryKey: ["accounts", patientId] });
      queryClient.invalidateQueries({ queryKey: ["invoice"] });

      if (window.location.pathname.startsWith("/session-expired")) return;

      if (!invoiceFailed) {
        toast.success(t("medications_billed_successfully"));
      }
      navigate({
        to: "/facility/$facilityId/locations/$locationId/medication_dispense/order/$dispenseOrderId",
        params: { facilityId, locationId, dispenseOrderId: dispenseOrder.id },
        search: {
          autoAdvanceStatus: "true",
          collectPayment: issuedInvoiceId,
        },
        replace: true,
      });
    },
  });

  return billMedicationsMutation;
}

const getDispenseCreateRequests = ({
  linked,
  items,
  alternateIdentifier,
  locationId,
  fallbackEncounterId,
}: {
  items: BillMedicationLineItemSchemaType[];
  alternateIdentifier: string;
  linked: boolean;
  locationId: string;
  fallbackEncounterId: string;
}) => {
  const whenPrepared = new Date();

  const requests: BatchRequestObject<MedicationDispenseCreate>[] = [];

  for (const item of items) {
    if (!item.isSelected) {
      continue;
    }

    for (const [index, lot] of item.lots.entries()) {
      const body: MedicationDispenseCreate = {
        status: MedicationDispenseStatus.preparation,
        category: item.medication?.category ?? MedicationCategory.outpatient,
        when_prepared: whenPrepared,
        dosage_instruction: item.dosageInstructions ?? [],
        encounter: (item.medication?.encounter ?? fallbackEncounterId)!,
        authorizing_request: item.medication?.id ?? null,
        item: lot.item.id,
        quantity: lot.quantity,
        fully_dispensed: completesRequest(
          linked,
          item.allGiven,
          index,
          item.lots.length,
        ),
        location: locationId,
        substitution: item.substitution
          ? {
              was_substituted: true,
              substitution_type: item.substitution.type,
              reason: item.substitution.reason,
            }
          : undefined,
        create_dispense_order: {
          alternate_identifier: alternateIdentifier,
        },
      };

      requests.push({
        api: medicationDispenseApi.create,
        referenceId: `dispense_${item.reference_id}_lot_${lot.item.id}`,
        body,
      });
    }
  }

  return requests;
};

const getPrescriptionCompletionRequest = (
  ids: string[],
  patientId: string,
): BatchRequestObject[] => {
  if (ids.length === 0) {
    return [];
  }

  return [
    {
      api: prescriptionApi.upsert,
      pathParams: { patientId },
      referenceId: `prescription_completion_upsert`,
      body: {
        datapoints: ids.map((id) => ({
          id,
          status: PrescriptionStatus.completed,
        })),
      },
    },
  ];
};
