import BackButton from "@/components/Common/BackButton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { MonetaryDisplay } from "@/components/ui/monetary-display";
import { Spinner } from "@/components/ui/spinner";
import { billMedicationsFormSchema } from "@/pages/Facility/services/pharmacy/billMedications/formSchema";
import { calculateTotalPriceWithQuantity } from "@/types/base/monetaryComponent/monetaryComponent";
import { MAX_DISPENSES_PER_DISPENSE_ORDER } from "@/types/emr/dispenseOrder/dispenseOrder";
import { add } from "@/Utils/decimal";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import { AlertTriangleIcon, ArrowRightIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Control, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

interface Props {
  isBillingMedications: boolean;
  control: Control<z.infer<typeof billMedicationsFormSchema>>;
}

export const BillMedicationsFooter = ({
  isBillingMedications,
  control,
}: Props) => {
  const { t } = useTranslation();

  // Watched here rather than in the form root, so a keystroke re-renders the
  // footer total instead of the whole bill.
  const prescriptions = useWatch({ control, name: "prescriptions" });
  const otherItems = useWatch({ control, name: "otherItems" });
  const items = [
    ...prescriptions.flatMap((prescription) => prescription.items),
    ...otherItems,
  ];

  const selectedItems = items.filter((item) => item.isSelected);

  const grandTotal = add(
    ...selectedItems
      .flatMap((item) => item.lots)
      .map((lot) =>
        calculateTotalPriceWithQuantity(
          lot.item.product.charge_item_definition?.price_components || [],
          lot.quantity || "0",
        ),
      ),
  );

  // Each selected lot becomes a single MedicationDispense, so the dispense
  // count is the total number of lots across selected items.
  const dispensesCount = selectedItems.reduce(
    (acc, item) => acc + item.lots.length,
    0,
  );
  const exceedsLimit = dispensesCount > MAX_DISPENSES_PER_DISPENSE_ORDER;

  // The footer is fixed, so the page keeps a space of the same height below
  // the bill. The height changes with the alert, the screen and the language.
  const footerRef = useRef<HTMLDivElement>(null);
  const [footerHeight, setFooterHeight] = useState(0);
  useEffect(() => {
    const footer = footerRef.current;
    if (!footer) return;
    const observer = new ResizeObserver(() =>
      setFooterHeight(footer.offsetHeight),
    );
    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div className="mt-4" style={{ height: footerHeight }} />
      <div
        ref={footerRef}
        className="flex flex-col gap-3 bg-white px-4 md:px-6 py-4 fixed bottom-0 left-0 right-0 z-10 border-t border-gray-200 shadow-[0_-2px_8px_rgba(0,0,0,0.06)]"
      >
        {exceedsLimit && (
          <Alert variant="destructive">
            <AlertTriangleIcon />
            <AlertTitle>
              {t("bill_medications_dispense_limit_exceeded_title", {
                count: dispensesCount,
                max: MAX_DISPENSES_PER_DISPENSE_ORDER,
              })}
            </AlertTitle>
            <AlertDescription>
              {t("bill_medications_dispense_limit_exceeded_description", {
                max: MAX_DISPENSES_PER_DISPENSE_ORDER,
              })}
            </AlertDescription>
          </Alert>
        )}
        <div className="flex flex-col gap-3 md:flex-row md:justify-between md:items-center md:gap-6">
          <div className="min-w-0 max-w-2xl md:flex-1">
            <div className="flex flex-col gap-0.5">
              <div className="text-gray-700">
                <span>{t("estimated_total")}</span>
              </div>
              <div className="flex flex-wrap gap-x-2 gap-y-1 items-center">
                <span className="text-xl font-semibold text-black tabular-nums">
                  <MonetaryDisplay amount={grandTotal} />
                </span>
                <span className="text-base font-medium text-red-600 italic">
                  ({t("final_amount_is_calculated_after_invoice_generation")})
                </span>
              </div>
            </div>
          </div>
          <div className="flex gap-3 md:gap-6">
            <BackButton
              variant="outline"
              size="lg"
              className="flex-1 md:flex-none"
              disabled={isBillingMedications}
            >
              {t("cancel")}
            </BackButton>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="flex-1 md:flex-none"
              disabled={isBillingMedications || exceedsLimit}
            >
              {isBillingMedications && (
                <Spinner className="size-4 animate-spin" />
              )}
              {isBillingMedications ? t("billing") : t("bill_selected")}
              {!isBillingMedications && <ArrowRightIcon className="size-4" />}
              <ShortcutBadge actionId="enter-action" />
            </Button>
          </div>
        </div>
      </div>
    </>
  );
};
