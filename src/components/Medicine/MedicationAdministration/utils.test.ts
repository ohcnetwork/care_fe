import assert from "node:assert/strict";
import { test } from "node:test";

import { groupMedicationsByProduct } from "@/components/Medicine/MedicationAdministration/utils";

import type {
  MedicationAdministrationRead,
  MedicationAdministrationStatus,
} from "@/types/emr/medicationAdministration/medicationAdministration";
import type { MedicationRequestRead } from "@/types/emr/medicationRequest/medicationRequest";

const hoursAgo = (hours: number) =>
  new Date(Date.UTC(2026, 10, 23, 12) - hours * 3_600_000).toISOString();

const order = {
  id: "order",
  status: "active",
  medication: { code: "amoxicillin", display: "Amoxicillin" },
  dosage_instruction: [],
} as unknown as MedicationRequestRead;

const dose = (status: MedicationAdministrationStatus, hours: number) =>
  ({
    request: order.id,
    status,
    occurrence_period_start: hoursAgo(hours),
  }) as MedicationAdministrationRead;

const lastAdministered = (doses: MedicationAdministrationRead[]) =>
  groupMedicationsByProduct([order], doses)[0].lastAdministeredTime;

test("last administered is the newest completed or in-progress dose", () => {
  assert.equal(
    lastAdministered([dose("completed", 12), dose("completed", 7)]),
    hoursAgo(7),
  );
  assert.equal(
    lastAdministered([dose("completed", 7), dose("in_progress", 1)]),
    hoursAgo(1),
  );
});

test("a later refused, voided or cancelled dose does not replace it", () => {
  for (const status of ["not_done", "entered_in_error", "cancelled"] as const) {
    assert.equal(
      lastAdministered([dose("completed", 7), dose(status, 1)]),
      hoursAgo(7),
      status,
    );
  }
});

test("a medicine with only voided doses has no last administered time", () => {
  assert.equal(lastAdministered([dose("entered_in_error", 4)]), undefined);
  assert.equal(lastAdministered([]), undefined);
});
