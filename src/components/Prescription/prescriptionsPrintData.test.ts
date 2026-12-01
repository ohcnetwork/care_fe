import assert from "node:assert/strict";
import { test } from "node:test";

import { printablePrescriptions } from "@/components/Prescription/prescriptionsPrintData";

import type { MedicationRequestStatus } from "@/types/emr/medicationRequest/medicationRequest";
import type { PrescriptionRead } from "@/types/emr/prescription/prescription";

const prescription = (
  id: string,
  statuses: MedicationRequestStatus[],
): PrescriptionRead =>
  ({
    id,
    medications: statuses.map((status) => ({ id: `${id}-${status}`, status })),
  }) as PrescriptionRead;

test("a printed prescription lists only the medications still in effect", () => {
  const [printed] = printablePrescriptions([
    prescription("p1", [
      "active",
      "on_hold",
      "entered_in_error",
      "ended",
      "cancelled",
      "completed",
    ]),
  ]);

  assert.deepEqual(
    printed.medications.map((medication) => medication.status),
    ["active", "on_hold"],
  );
});

test("a prescription with no medication in effect is not printed", () => {
  const printed = printablePrescriptions([
    prescription("p1", ["cancelled", "entered_in_error"]),
    prescription("p2", ["active"]),
    { id: "p3" } as PrescriptionRead,
  ]);

  assert.deepEqual(
    printed.map((p) => p.id),
    ["p2"],
  );
});
