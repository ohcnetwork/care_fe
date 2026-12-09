// scripts/validate-env.ts checks REACT_DEFAULT_PAYMENT_METHOD against this map
// in Node (through the Vite config), so keep this file free of imports and
// enums.
export const PaymentReconciliationPaymentMethod = {
  cash: "cash",
  ccca: "ccca",
  cchk: "cchk",
  cdac: "cdac",
  chck: "chck",
  ddpo: "ddpo",
  debc: "debc",
} as const;

// Same name as the map so it reads like the enum it replaces.
// eslint-disable-next-line no-redeclare
export type PaymentReconciliationPaymentMethod =
  (typeof PaymentReconciliationPaymentMethod)[keyof typeof PaymentReconciliationPaymentMethod];
