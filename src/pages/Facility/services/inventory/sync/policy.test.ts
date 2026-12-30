import assert from "node:assert/strict";
import { test } from "node:test";

import {
  completesRequest,
  dispenseAttempt,
  needsAnotherReceiver,
  needsPrescription,
  parseInventoryStatus,
  rejectsRequest,
} from "./policy";

const store = {
  active: true,
  synced_at: "2029-02-04T08:00:00.300500+05:30",
  pending: 1,
  failed: 0,
  stale: false,
  pending_order_ids: ["ward"],
  separate_transfer_staff: true,
  blocked_receipt_order_ids: ["mine"],
  require_prescription: true,
  nonprescription_knowledge_ids: ["approved"],
} as const;

test("an inactive store is native and an unknown policy fails closed", () => {
  assert.equal(parseInventoryStatus({ active: false }), null);
  assert.throws(() => parseInventoryStatus({ active: "false" }));
  assert.throws(() => parseInventoryStatus({ active: true }));
  assert.throws(() =>
    parseInventoryStatus({ ...store, synced_at: "a long time ago" }),
  );
  assert.deepEqual(parseInventoryStatus(store), store);
  assert.equal(
    parseInventoryStatus({ ...store, synced_at: null })?.synced_at,
    null,
  );
});

test("separate transfer staff blocks only a dispatch made by this user", () => {
  const linked = parseInventoryStatus(store);
  assert.equal(needsAnotherReceiver(linked, "mine"), true);
  assert.equal(needsAnotherReceiver(linked, "ward"), false);
  assert.equal(needsAnotherReceiver(null, "mine"), false);
  assert.equal(
    needsAnotherReceiver(
      parseInventoryStatus({ ...store, separate_transfer_staff: false }),
      "mine",
    ),
    false,
  );
});

test("a direct sale allows an approved knowledge ID and consumables", () => {
  const linked = parseInventoryStatus(store);
  const rx = { id: "rx", product_type: "medication" };
  assert.equal(needsPrescription(linked, rx), true);
  assert.equal(needsPrescription(linked, { ...rx, id: "approved" }), false);
  assert.equal(
    needsPrescription(linked, { ...rx, product_type: "consumable" }),
    false,
  );
  assert.equal(needsPrescription(null, rx), false);
  assert.equal(
    needsPrescription(
      parseInventoryStatus({ ...store, require_prescription: false }),
      rx,
    ),
    false,
  );
});

test("clinical restrictions apply even on an existing prescription", () => {
  const active = { status: "active", intent: "order", do_not_perform: false };
  assert.equal(rejectsRequest(active), false);
  for (const change of [
    { status: "stopped" },
    { intent: "plan" },
    { intent: "proposal" },
    { do_not_perform: true },
    { dispense_status: "declined" },
  ]) {
    assert.equal(rejectsRequest({ ...active, ...change }), true);
  }
});

test("the final split lot closes a managed request only when all doses were supplied", () => {
  const lots = (linked: boolean, all: boolean) =>
    [0, 1, 2].map((i) => completesRequest(linked, all, i, 3));
  assert.deepEqual(lots(true, true), [false, false, true]);
  assert.deepEqual(lots(true, false), [false, false, false]);
  assert.deepEqual(lots(false, true), [true, true, true]);
  assert.equal(completesRequest(true, true, 0, 1), true);
});

test("a retry keeps its order identity only in the same patient and store", () => {
  let sequence = 0;
  const generate = (patient: string) => patient + "-" + ++sequence;
  const first = dispenseAttempt(null, "patient", "store", generate);
  assert.equal(dispenseAttempt(first, "patient", "store", generate), first);
  assert.equal(sequence, 1);
  assert.notEqual(
    dispenseAttempt(first, "patient", "ward", generate).id,
    first.id,
  );
  assert.notEqual(
    dispenseAttempt(first, "other", "store", generate).id,
    first.id,
  );
  assert.notEqual(
    dispenseAttempt(null, "patient", "store", generate).id,
    first.id,
  );
});
