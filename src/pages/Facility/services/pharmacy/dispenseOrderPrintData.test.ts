import type { TFunction } from "i18next";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildDispenseOrderPrintContent,
  getPrintableDispenses,
} from "@/pages/Facility/services/pharmacy/dispenseOrderPrintData";
import type { DispenseOrderRead } from "@/types/emr/dispenseOrder/dispenseOrder";
import {
  type MedicationDispenseRead,
  MedicationDispenseStatus,
} from "@/types/emr/medicationDispense/medicationDispense";
import type { PatientRead } from "@/types/emr/patient/patient";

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

const dispense = (name: string, status: MedicationDispenseStatus) =>
  ({
    status,
    quantity: "10",
    when_prepared: new Date("2026-11-23T10:00:00Z"),
    dosage_instruction: [],
    item: { product: { product_knowledge: { name } } },
  }) as unknown as MedicationDispenseRead;

const order = {
  name: "Order",
  location: { name: "Pharmacy" },
} as DispenseOrderRead;

const printedNames = (dispenses: MedicationDispenseRead[]) =>
  buildDispenseOrderPrintContent({
    dispenseOrder: order,
    dispenses: getPrintableDispenses(dispenses),
    patient,
    t,
  }).table.rows.map((row) => row[0]);

test("a printed dispense order leaves out cancelled, voided, stopped and declined items", () => {
  assert.deepEqual(
    printedNames([
      dispense("Kept", MedicationDispenseStatus.completed),
      dispense("Being prepared", MedicationDispenseStatus.preparation),
      dispense("Edited (old copy)", MedicationDispenseStatus.cancelled),
      dispense("Mistake", MedicationDispenseStatus.entered_in_error),
      dispense("Stopped", MedicationDispenseStatus.stopped),
      dispense("Declined", MedicationDispenseStatus.declined),
    ]),
    ["Kept", "Being prepared"],
  );
});

test("a dispense order with no item left prints every item with its status", () => {
  assert.deepEqual(
    printedNames([
      dispense("Edited", MedicationDispenseStatus.cancelled),
      dispense("Declined", MedicationDispenseStatus.declined),
    ]),
    ["Edited (cancelled)", "Declined (declined)"],
  );
});
