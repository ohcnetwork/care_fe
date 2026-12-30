import { createDateFormatter } from "@/Utils/createDateFormatter";
import {
  AccountBase,
  AccountBillingStatus,
  AccountRead,
  AccountStatus,
} from "@/types/billing/account/Account";
import {
  ChargeItemRead,
  ChargeItemServiceResource,
} from "@/types/billing/chargeItem/chargeItem";

export const isAccountActiveAndBillable = (
  account: AccountRead | AccountBase,
) => {
  return (
    account.status === AccountStatus.active && !isAccountBillingClosed(account)
  );
};

export const isAccountBillingClosed = (account: AccountRead | AccountBase) => {
  return [
    AccountBillingStatus.closed_baddebt,
    AccountBillingStatus.closed_voided,
    AccountBillingStatus.closed_completed,
    AccountBillingStatus.closed_combined,
  ].includes(account.billing_status);
};

/** The page of the item's service request, appointment or dispense, or "" if it has none. */
export const getChargeItemResourceUrl = (
  item: ChargeItemRead,
  facilityId: string,
  patientId: string,
) => {
  if (!item.service_resource || !item.service_resource_id) return "";
  switch (item.service_resource) {
    case ChargeItemServiceResource.service_request:
      return `/facility/${facilityId}/service_requests/${item.service_resource_id}`;
    case ChargeItemServiceResource.appointment:
      return `/facility/${facilityId}/patient/${patientId}/appointments/${item.service_resource_id}`;
    case ChargeItemServiceResource.medication_dispense:
      return `/facility/${facilityId}/medication_dispense/redirect/${item.service_resource_id}`;
    default:
      return "";
  }
};

export function createAccountDateFormatter() {
  const format = createDateFormatter("en-IN", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return (date?: string) => (date ? format(new Date(date)) : "-");
}
