import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { buildEncounterUrl } from "@/pages/Encounters/utils/utils";
import { createAndIssueInvoice } from "@/pages/Facility/services/pharmacy/utils/createAndIssueInvoice";
import usePatientDefaultBillingAccount from "@/types/billing/account/hooks/useDefaultBillingAccount";
import { ChargeItemRead } from "@/types/billing/chargeItem/chargeItem";
import { InvoiceCreate } from "@/types/billing/invoice/invoice";

import DispenseDrawer from "./DispenseDrawer";

import { navigate } from "@/lib/router/navigate";

export const DispenseButton = ({
  open,
  setOpen,
  facilityId,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  facilityId: string;
}) => {
  const { t } = useTranslation();
  const { selectedEncounter } = useEncounter();
  const queryClient = useQueryClient();

  const { data: account, refetch: refetchAccount } =
    usePatientDefaultBillingAccount({
      patientId: selectedEncounter?.patient.id,
      facilityId,
    });

  const { mutate: issueInvoice, isPending: isIssuingInvoice } = useMutation({
    mutationFn: (data: Pick<InvoiceCreate, "account" | "charge_items">) =>
      createAndIssueInvoice(facilityId, data),
    onSuccess: (invoice) => {
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      toast.success(t("invoice_issued_successfully"));
      setOpen(false);
      if (!selectedEncounter) return;
      const sourceUrl = buildEncounterUrl(
        selectedEncounter.patient.id,
        `/encounter/${selectedEncounter.id}/updates`,
        facilityId,
      );
      navigate({
        href: `/facility/${facilityId}/billing/invoices/${invoice.id}?sourceUrl=${sourceUrl}`,
      });
    },
  });

  /** Invoices the charge items to the patient's open account. Without one,
   *  the automatic invoice after a dispense is skipped quietly; the manual
   *  action says why nothing happened. */
  const invoice = async (chargeItems: ChargeItemRead[], manual = false) => {
    const accountId = account?.id ?? (await refetchAccount()).data?.id;
    if (!accountId) {
      if (manual) toast.error(t("dispense_no_billing_account"));
      return;
    }
    issueInvoice({
      account: accountId,
      charge_items: chargeItems.map((item) => item.id),
    });
  };

  if (!selectedEncounter) return null;

  return (
    <DispenseDrawer
      open={open}
      onOpenChange={setOpen}
      patientId={selectedEncounter.patient.id}
      encounterId={selectedEncounter.id}
      onDispenseComplete={(chargeItems) => {
        setOpen(false);
        invoice(chargeItems);
      }}
      onCreateInvoice={(chargeItems) => invoice(chargeItems, true)}
      isCreatingInvoice={isIssuingInvoice}
    />
  );
};
