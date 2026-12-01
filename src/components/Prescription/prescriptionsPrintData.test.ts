import type { TFunction } from "i18next";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildPrescriptionsPrintContent,
  getPrintablePrescriptions,
} from "@/components/Prescription/prescriptionsPrintData";

import type { MedicationRequestStatus } from "@/types/emr/medicationRequest/medicationRequest";
import type { PatientRead } from "@/types/emr/patient/patient";
import type { PrescriptionRead } from "@/types/emr/prescription/prescription";

const t = ((key: string) => key) as TFunction;

const patient = {
  id: "patient",
  name: "Test Patient",
  gender: "male",
  year_of_birth: 1990,
  phone_number: "+919876543210",
  instance_identifiers: [],
  facility_identifiers: [],
} as unknown as PatientRead;

const prescription = (
  id: string,
  statuses: MedicationRequestStatus[],
  status = "active",
): PrescriptionRead =>
  ({
    id,
    status,
    created_date: "2026-11-23T10:00:00Z",
    prescribed_by: { first_name: "Test", last_name: "Doctor" },
    encounter: { period: {}, patient },
    medications: statuses.map((medicationStatus) => ({
      id: `${id}-${medicationStatus}`,
      status: medicationStatus,
      medication: { display: `Drug ${medicationStatus}` },
      dosage_instruction: [{}],
    })),
  }) as unknown as PrescriptionRead;

test("a printed prescription leaves out cancelled and entered-in-error medications", () => {
  const [printed] = getPrintablePrescriptions([
    prescription("p1", [
      "active",
      "on_hold",
      "ended",
      "completed",
      "cancelled",
      "entered_in_error",
    ]),
  ]);

  assert.deepEqual(
    printed.medications.map((medication) => medication.status),
    ["active", "on_hold", "ended", "completed"],
  );
});

test("a voided prescription, or one with no medication left, is not printed", () => {
  const printed = getPrintablePrescriptions([
    prescription("p1", ["cancelled", "entered_in_error"]),
    prescription("p2", ["active"]),
    prescription("p3", ["active"], "cancelled"),
    prescription("p4", ["active"], "entered_in_error"),
    { id: "p5", status: "active" } as PrescriptionRead,
  ]);

  assert.deepEqual(
    printed.map((p) => p.id),
    ["p2"],
  );
});

test("a medication that is not active is printed with its status", () => {
  const content = buildPrescriptionsPrintContent({
    prescriptions: [prescription("p1", ["active", "on_hold", "ended"])],
    patient,
    qrCodePath: null,
    t,
  });

  assert.deepEqual(
    content.prescriptions[0].medications.map((medication) => medication.name),
    [
      "Drug active",
      "Drug on_hold (medication_status__on_hold)",
      "Drug ended (medication_status__ended)",
    ],
  );
});
