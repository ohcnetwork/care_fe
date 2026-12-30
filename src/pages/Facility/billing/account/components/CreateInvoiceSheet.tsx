import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import { CreateInvoicePage } from "@/pages/Facility/billing/account/CreateInvoice";
import { ChargeItemScope } from "@/pages/Facility/billing/account/useInvoiceChargeItems";
import InvoiceShow from "@/pages/Facility/billing/invoice/InvoiceShow";
import { InvoiceRead } from "@/types/billing/invoice/invoice";

interface CreateInvoiceSheetProps {
  facilityId: string;
  accountId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope?: ChargeItemScope;
  trigger?: React.ReactNode;
  onSuccess?: () => void;
  sourceUrl?: string;
  locationId?: string;
  dispenseOrderId?: string;
  skipNavigation?: boolean;
  /** Show the new invoice in the sheet (issue, pay, edit) instead of navigating to it. */
  showInvoiceAfterCreate?: boolean;
}

export function CreateInvoiceSheet({
  facilityId,
  accountId,
  open,
  onOpenChange,
  scope,
  trigger,
  onSuccess,
  sourceUrl,
  locationId,
  dispenseOrderId,
  skipNavigation = false,
  showInvoiceAfterCreate = false,
}: CreateInvoiceSheetProps) {
  const { t } = useTranslation();
  const [createdInvoice, setCreatedInvoice] = useState<InvoiceRead | null>(
    null,
  );
  const [collectPayment, setCollectPayment] = useState(false);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent size="xl" className="overflow-hidden">
        <SheetHeader>
          <SheetTitle>
            {createdInvoice ? t("invoice") : t("create_invoice")}
          </SheetTitle>
          <SheetDescription>
            {createdInvoice
              ? createdInvoice.number
              : t("create_invoice_description")}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          {createdInvoice ? (
            <InvoiceShow
              embedded
              facilityId={facilityId}
              invoiceId={createdInvoice.id}
              initialPaymentOpen={collectPayment}
            />
          ) : (
            <CreateInvoicePage
              facilityId={facilityId}
              accountId={accountId}
              scope={scope}
              onSuccess={onSuccess}
              onCancel={() => onOpenChange(false)}
              showHeader={false}
              sourceUrl={sourceUrl}
              locationId={locationId}
              dispenseOrderId={dispenseOrderId}
              skipNavigation={skipNavigation}
              onInvoiceCreated={
                showInvoiceAfterCreate
                  ? (invoice, options) => {
                      setCollectPayment(options?.collectPayment ?? false);
                      setCreatedInvoice(invoice);
                    }
                  : undefined
              }
            />
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
