/**
 * Payments in each state the detail page shows differently, answered by the
 * spec as `PaymentReconciliationRead`. The keys are the states' names; each
 * payment's ID is a UUID, as the API's are.
 */

export const FACILITY_ID = "5f7a1c42-8d0e-4b6a-9c3f-1e2d3c4b5a69";
const ACCOUNT_ID = "a3c9e1f0-6b2d-4e8a-9f71-0c5d4e3b2a18";
const OTHER_ACCOUNT_ID = "c81d4e2f-3a5b-4c6d-8e9f-7a1b2c3d4e5f";
const INVOICE_ID = "9b2e7d41-0c3a-4f5e-8d6b-2a1c0e9f8d7c";

const asha = {
  id: "u-asha",
  username: "asha.rao",
  first_name: "Asha",
  last_name: "Rao",
  prefix: null,
  suffix: null,
};
const vikram = {
  id: "u-vikram",
  username: "vikram.nair",
  first_name: "Vikram",
  last_name: "Nair",
  prefix: null,
  suffix: null,
};

const patient = {
  id: "p-lakshmi",
  name: "Lakshmi Narayanan",
  gender: "female",
  date_of_birth: "1984-03-02",
  year_of_birth: 1984,
};

const account = {
  id: ACCOUNT_ID,
  name: "OP account December 2026",
  status: "active",
  billing_status: "open",
  patient,
  total_net: "6200.00",
  total_gross: "6200.00",
  total_paid: "1500.00",
  total_balance: "4700.00",
  created_date: "2026-12-01T09:00:00Z",
  tags: [],
};

const invoice = {
  id: INVOICE_ID,
  number: "INV-2026-00417",
  status: "balanced",
  issue_date: "2026-12-14T09:05:00+05:30",
  total_net: "1500.00",
  total_gross: "1500.00",
  locked: false,
  created_date: "2026-12-14T03:30:00Z",
  modified_date: "2026-12-14T05:13:00Z",
  account,
  is_refund: false,
};

/** An active debit card payment that settled its invoice. */
const balanced = {
  id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a01",
  reconciliation_type: "payment",
  status: "active",
  kind: "deposit",
  issuer_type: "patient",
  outcome: "complete",
  payment_datetime: "2026-12-14T10:42:00+05:30",
  method: "debc",
  reference_number: "TXN-88213409",
  amount: "1500.00",
  target_invoice: invoice,
  account,
  is_credit_note: false,
  location: { id: "loc-2", name: "Billing counter 2" },
  created_by: asha,
  updated_by: asha,
  created_date: "2026-12-14T05:13:05.104Z",
  modified_date: "2026-12-14T05:13:05.231Z",
};

export const paymentStates = {
  balanced,
  issued: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a02",
    target_invoice: {
      ...invoice,
      status: "issued",
      total_net: "4200.00",
      total_gross: "4200.00",
    },
  },
  cancelled: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a03",
    status: "cancelled",
    updated_by: vikram,
    modified_date: "2026-12-15T06:20:00Z",
  },
  entered_in_error: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a04",
    status: "entered_in_error",
    updated_by: vikram,
    modified_date: "2026-12-15T06:25:00Z",
  },
  advance: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a05",
    reconciliation_type: "advance",
    method: "ddpo",
    reference_number: "NEFT-20261214-0031",
    amount: "5000.00",
    target_invoice: null,
  },
  cash: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a06",
    method: "cash",
    reference_number: "",
    tendered_amount: "2000.00",
    returned_amount: "500.00",
  },
  credit_note: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a07",
    is_credit_note: true,
    method: "cash",
    reference_number: "",
    amount: "800.00",
    tendered_amount: "800.00",
    returned_amount: "0.00",
    target_invoice: {
      ...invoice,
      number: "INV-2026-00418",
      total_net: "800.00",
      total_gross: "800.00",
      is_refund: true,
    },
  },
  note: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a08",
    authorization: "AUTH-552190",
    disposition: "Approved",
    note: "Paid at the counter. The patient will bring the insurance papers on the next visit.",
  },
  transfer: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a09",
    reconciliation_type: "adjustment",
    is_credit_note: true,
    method: "cash",
    reference_number: "",
    amount: "1000.00",
    tendered_amount: "1000.00",
    returned_amount: "0",
    target_invoice: null,
    note: `Transferred to account ${OTHER_ACCOUNT_ID}`,
  },
  /** The receiving side of a transfer, as TransferPaymentSheet creates it. */
  incoming_transfer: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a10",
    reconciliation_type: "adjustment",
    is_credit_note: false,
    method: "cash",
    reference_number: "",
    amount: "11111.00",
    tendered_amount: "11111.00",
    returned_amount: "0",
    target_invoice: null,
    note: `Transferred from account ${OTHER_ACCOUNT_ID}`,
  },
  /** Vikram saved it within the minute Asha recorded it. */
  edited: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a11",
    updated_by: vikram,
    modified_date: "2026-12-14T05:13:40Z",
  },
  /** An account that has no patient. */
  no_patient: {
    ...balanced,
    id: "1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a12",
    account: { ...account, patient: null },
  },
};

export type PaymentState = keyof typeof paymentStates;

/** Asha records the payments; Vikram voids them. */
export const users = { asha, vikram };

export const ids = {
  account: ACCOUNT_ID,
  otherAccount: OTHER_ACCOUNT_ID,
  invoice: INVOICE_ID,
};

export const paymentUrl = (state: PaymentState) =>
  `/facility/${FACILITY_ID}/billing/payments/${paymentStates[state].id}`;
