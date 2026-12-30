import { useTranslation } from "react-i18next";

import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import InvoiceShow from "@/pages/Facility/billing/invoice/InvoiceShow";

interface InvoiceSheetProps {
  facilityId: string;
  invoiceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function InvoiceSheet({
  facilityId,
  invoiceId,
  open,
  onOpenChange,
}: InvoiceSheetProps) {
  const { t } = useTranslation();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="xl" className="overflow-hidden">
        <SheetHeader>
          <SheetTitle>{t("invoice")}</SheetTitle>
          <SheetDescription className="sr-only">
            {t("invoice")}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          <InvoiceShow embedded facilityId={facilityId} invoiceId={invoiceId} />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
