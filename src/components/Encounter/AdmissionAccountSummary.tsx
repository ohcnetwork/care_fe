import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { MonetaryDisplay } from "@/components/ui/monetary-display";

import { AccountRead } from "@/types/billing/account/Account";
import { isPositive, roundWhole } from "@/Utils/decimal";

/** The amount due, billable charges and payments of an open account. */
export function AdmissionAccountSummary({ account }: { account: AccountRead }) {
  const { t } = useTranslation();
  const amountDue = roundWhole(account.total_balance);

  return (
    <dl className="mt-2 grid grid-cols-3 divide-x divide-gray-200 rounded-md border border-gray-200 bg-gray-50">
      <div className="min-w-0 p-2">
        <dt className="text-xs text-gray-500">{t("amount_due")}</dt>
        <dd
          className={cn(
            "font-semibold [overflow-wrap:anywhere]",
            isPositive(amountDue) ? "text-red-600" : "text-gray-950",
          )}
        >
          <MonetaryDisplay amount={amountDue} />
        </dd>
      </div>
      <div className="min-w-0 p-2">
        <dt className="text-xs text-gray-500">{t("billable")}</dt>
        <dd className="font-semibold text-gray-950 [overflow-wrap:anywhere]">
          <MonetaryDisplay amount={account.total_billable_charge_items} />
        </dd>
      </div>
      <div className="min-w-0 p-2">
        <dt className="text-xs text-gray-500">{t("total_paid")}</dt>
        <dd className="font-semibold text-gray-950 [overflow-wrap:anywhere]">
          <MonetaryDisplay amount={account.total_paid} />
        </dd>
      </div>
    </dl>
  );
}
