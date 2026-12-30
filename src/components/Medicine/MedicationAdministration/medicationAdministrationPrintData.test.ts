import assert from "node:assert/strict";
import { test } from "node:test";

import type { TFunction } from "i18next";

import { buildOtherCode } from "@/types/base/code/code";
import type { EncounterRead } from "@/types/emr/encounter/encounter";
import type { MedicationAdministrationRead } from "@/types/emr/medicationAdministration/medicationAdministration";
import type { MedicationRequestRead } from "@/types/emr/medicationRequest/medicationRequest";
import { ProductKnowledgeType } from "@/types/inventory/productKnowledge/productKnowledge";

import { buildMedicationAdministrationPrintContent } from "./medicationAdministrationPrintData";
import { groupMedicationsByProduct } from "./utils";

const mg = (value: string) => ({
  value,
  unit: { code: "mg", display: "mg", system: "http://unitsofmeasure.org" },
});

function order(id: string, value: string, prn = false) {
  return {
    id,
    medication: { code: "A", display: "Medicine A" },
    authored_on: "2026-04-01T07:00:00",
    status: prn ? "ended" : "active",
    dosage_instruction: [
      {
        as_needed_boolean: prn,
        text: prn ? undefined : "Daily",
        dose_and_rate: { type: "ordered", dose_quantity: mg(value) },
      },
    ],
  } as MedicationRequestRead;
}

function given(time: string, value: string) {
  return {
    occurrence_period_start: `2026-04-01T${time}:00`,
    dosage: { dose: mg(value) },
  } as MedicationAdministrationRead;
}

function chart(requests: MedicationRequestRead[]) {
  return buildMedicationAdministrationPrintContent({
    encounter: { patient: { year_of_birth: 1980 } } as EncounterRead,
    groupedMedications: groupMedicationsByProduct(requests),
    dateRanges: [[new Date(2026, 3, 1)]],
    adminIndex: {
      old: { "2026-04-01": { morning: [given("07:30", "0.004")] } },
      current: {
        "2026-04-01": { morning: [given("10:00", "10"), given("08:00", "9")] },
      },
    },
    timeSlots: [{ label: "morning", start: 6, end: 12 }],
    isMedication: true,
    productType: ProductKnowledgeType.medication,
    t: ((key: string) => key) as TFunction,
  }).sections;
}

test("a stopped PRN order and its scheduled replacement print under their own instructions in either order", () => {
  const old = order("old", "0.004", true);
  const current = order("current", "10");
  for (const requests of [
    [old, current],
    [current, old],
  ]) {
    const sections = chart(requests);
    assert.deepEqual(
      sections.map((s) => s.prn),
      [false, true],
    );
    const [scheduled, prn] = sections.map((s) => s.ranges[0].rows[0]);
    assert.deepEqual(scheduled.summaries, ["10 mg · Daily"]);
    assert.deepEqual(scheduled.times, [["08:00", "10:00"]]);
    assert.deepEqual(scheduled.amounts, [["9 mg", "10 mg"]]);
    assert.equal(prn.orders, "ended");
    assert.deepEqual(prn.summaries, ["0.004 mg · as_needed"]);
    assert.deepEqual(prn.times, [["07:30"]]);
    assert.deepEqual(prn.amounts, [["0.004 mg"]]);
  }
});

test("scheduled orders for the same medicine do not share a dose row", () => {
  const [section] = chart([order("old", "5"), order("current", "10")]);
  const rows = section.ranges[0].rows;
  assert.deepEqual(
    rows.map((r) => [r.summaries, r.counts]),
    [
      [["5 mg · Daily"], [1]],
      [["10 mg · Daily"], [2]],
    ],
  );
});

test("one order with scheduled and optional doses prints each instruction and counts each administration once", () => {
  const mixed = order("current", "10");
  mixed.dosage_instruction.push(
    ...order("extra", "0.004", true).dosage_instruction,
  );
  const sections = chart([mixed]);
  assert.equal(sections.length, 1);
  const [row] = sections[0].ranges[0].rows;
  assert.deepEqual(row.summaries, ["10 mg · Daily", "0.004 mg · as_needed"]);
  assert.deepEqual(row.counts, [2]);
});

test("different free-text medicines keep their own names and routes", () => {
  const old = order("old", "0.004", true);
  old.medication = buildOtherCode("Drug A");
  old.dosage_instruction[0].route = buildOtherCode("Oral");
  const current = order("current", "10");
  current.medication = buildOtherCode("Drug B");
  current.dosage_instruction[0].route = buildOtherCode("IV");
  const [regular, prn] = chart([old, current]);
  const scheduled = regular.ranges[0].rows[0];
  assert.equal(scheduled.name, "Drug B");
  assert.deepEqual(scheduled.summaries, ["10 mg · IV · Daily"]);
  assert.equal(prn.ranges[0].rows[0].name, "Drug A");
  assert.equal(groupMedicationsByProduct([old, current]).length, 2);
});
