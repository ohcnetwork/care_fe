import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { MonetaryDisplay } from "@/components/ui/monetary-display";

import { AccountRead } from "@/types/billing/account/Account";
import { isPositive, roundWhole } from "@/Utils/decimal";

/** The amount due, billable charges and payments of an open account, on
 * one line that wraps when narrow. */
export function AdmissionAccountSummary({ account }: { account: AccountRead }) {
  const { t } = useTranslation();
  const facts = [
    {
      label: t("amount_due"),
      amount: account.total_balance,
      // Sub-unit leftovers don't count as due, as in the rest of the form.
      isDue: isPositive(roundWhole(account.total_balance)),
    },
    { label: t("billable"), amount: account.total_billable_charge_items },
    { label: t("total_paid"), amount: account.total_paid },
  ];

  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {facts.map(({ label, amount, isDue }) => (
        <div key={label} className="flex items-baseline gap-1.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd
            className={cn(
              "font-medium tabular-nums",
              isDue ? "text-destructive" : "text-foreground",
            )}
          >
            <MonetaryDisplay amount={amount} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
