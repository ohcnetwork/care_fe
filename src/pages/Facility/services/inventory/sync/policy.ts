import { z } from "zod";

// A missing adapter is a native CARE deployment. Never interpret a malformed
// response, permissions failure or interrupted request as an unmanaged store.
const linkedStore = z.object({
  active: z.literal(true),
  synced_at: z.iso.datetime({ offset: true }).nullable(),
  stale: z.boolean(),
  pending: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  pending_order_ids: z.array(z.string()),
  separate_transfer_staff: z.boolean(),
  blocked_receipt_order_ids: z.array(z.string()),
  require_prescription: z.boolean(),
  nonprescription_knowledge_ids: z.array(z.string()),
});

export type LinkedStore = z.infer<typeof linkedStore>;

export function parseInventoryStatus(data: unknown): LinkedStore | null {
  if (z.object({ active: z.literal(false) }).safeParse(data).success)
    return null;
  return linkedStore.parse(data);
}

export function needsPrescription(
  store: LinkedStore | null | undefined,
  product: { product_type: string; id: string },
) {
  return (
    !!store?.require_prescription &&
    product.product_type === "medication" &&
    !store.nonprescription_knowledge_ids.includes(product.id)
  );
}

export function needsAnotherReceiver(
  store: LinkedStore | null | undefined,
  orderId: string,
) {
  return (
    !!store?.separate_transfer_staff &&
    store.blocked_receipt_order_ids.includes(orderId)
  );
}

export function completesRequest(
  linked: boolean,
  allGiven: boolean,
  index: number,
  total: number,
) {
  return allGiven && (!linked || index === total - 1);
}

export function rejectsRequest(request: {
  status: string;
  intent: string;
  do_not_perform: boolean;
  dispense_status?: string;
}) {
  return (
    request.status !== "active" ||
    request.do_not_perform ||
    ["proposal", "plan"].includes(request.intent) ||
    request.dispense_status === "declined"
  );
}

export interface DispenseAttempt {
  patientId: string;
  locationId: string;
  id: string;
}

export function dispenseAttempt(
  previous: DispenseAttempt | null,
  patientId: string,
  locationId: string,
  generate: (prefix: string) => string,
): DispenseAttempt {
  if (previous?.patientId === patientId && previous.locationId === locationId) {
    return previous;
  }
  return { patientId, locationId, id: generate(patientId) };
}
