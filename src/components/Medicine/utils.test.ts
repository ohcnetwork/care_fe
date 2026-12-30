import Decimal from "decimal.js";
import assert from "node:assert/strict";
import { test } from "node:test";

import type { MedicationRequestDosageInstruction } from "@/types/emr/medicationRequest/medicationRequest";

import {
  computeMedicationDispenseQuantity,
  formatDosage,
  formatDoseForInput,
  formatDoseQuantity,
  formatTotalUnits,
  isNonUnitDose,
} from "./utils";

const mg = (value: string) => ({
  value,
  unit: { code: "mg", display: "mg", system: "http://unitsofmeasure.org" },
});

const prescribed = (value: string): MedicationRequestDosageInstruction => ({
  as_needed_boolean: false,
  dose_and_rate: { type: "ordered", dose_quantity: mg(value) },
});

const range: MedicationRequestDosageInstruction = {
  as_needed_boolean: false,
  dose_and_rate: {
    type: "ordered",
    dose_range: { low: mg("0.004"), high: mg("1.001") },
  },
};

test("prescribed and recorded doses keep up to six decimal places", () => {
  const values = ["0.004", "0.125", "1.001", "0.000001"];
  const expected = ["0.004 mg", "0.125 mg", "1.001 mg", "0.000001 mg"];
  assert.deepEqual(
    values.map((value) => formatDosage(prescribed(value))),
    expected,
  );
  assert.deepEqual(
    values.map((value) => formatDoseQuantity(mg(value))),
    expected,
  );
});

test("dose ranges retain both endpoints and always highlight", () => {
  assert.equal(formatDosage(range), "0.004 mg -> 1.001 mg");
  assert.equal(isNonUnitDose(range), true);
});

test("the medication request form keeps precise doses and pads whole numbers", () => {
  assert.equal(
    formatDoseForInput(prescribed("0.004").dose_and_rate),
    "0.004 mg",
  );
  assert.equal(formatDoseForInput(range.dose_and_rate), "0.004 → 1.001 mg");
  assert.equal(
    formatDoseForInput({
      type: "ordered",
      dose_range: { low: mg("2"), high: mg("4") },
    }),
    "2.00 → 4.00 mg",
  );
});

test("highlighting compares the exact dose with one unit", () => {
  assert.equal(isNonUnitDose(prescribed("1.001")), true);
  assert.equal(isNonUnitDose(prescribed("0.999999")), true);
  assert.equal(isNonUnitDose(prescribed("1.000000")), false);
  assert.equal(isNonUnitDose(), false);
});

test("whole, fractional and missing doses retain their usual display", () => {
  assert.equal(formatDosage(prescribed("1.000000")), "1 mg");
  assert.equal(formatDoseQuantity(mg("0.5")), "0.50 mg");
  assert.equal(formatDosage(), "");
  assert.equal(formatDoseQuantity(), "");
});

test("pharmacy previews show the prescribed dose for as-needed medication", () => {
  assert.equal(
    formatTotalUnits(
      [{ ...prescribed("0.004"), as_needed_boolean: true }],
      "units",
    ),
    "0.004 mg (PRN)",
  );
});

test("pharmacy previews add scheduled doses without currency rounding or floating-point drift", () => {
  const daily: MedicationRequestDosageInstruction = {
    ...prescribed("0.004"),
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: { value: "1", unit: "d" },
      },
    },
  };
  assert.equal(formatTotalUnits([daily], "units"), "0.004 mg");
  assert.equal(
    formatTotalUnits([prescribed("0.1"), prescribed("0.2"), daily], "units"),
    "0.304 mg",
  );
});

test("a mixed-unit range names each unit even when the API only supplies a code", () => {
  const low = mg("0.004");
  low.unit.display = "";
  const high = mg("8");
  high.unit.code = "ug";
  high.unit.display = "µg";
  const dose = { type: "ordered" as const, dose_range: { low, high } };
  assert.equal(formatDoseForInput(dose), "0.004 mg → 8.00 µg");
  assert.equal(
    formatDosage({ as_needed_boolean: false, dose_and_rate: dose }),
    "0.004 mg -> 8 µg",
  );
});

test("the pharmacy preview keeps totals in incompatible units separate", () => {
  const micrograms = prescribed("8");
  micrograms.dose_and_rate!.dose_quantity!.unit = {
    system: "http://unitsofmeasure.org",
    code: "ug",
    display: "µg",
  };
  assert.equal(
    formatTotalUnits([prescribed("0.004"), micrograms], "units"),
    "0.004 mg + 8 µg",
  );
});

test("repeating a third of a tablet for three days displays one tablet", () => {
  const third: MedicationRequestDosageInstruction = {
    ...prescribed("1"),
    text: "1/3-0-0",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: { value: "3", unit: "d" },
      },
    },
  };
  third.dose_and_rate!.dose_quantity!.unit = {
    system: "http://unitsofmeasure.org",
    code: "{tbl}",
    display: "tablets",
  };
  assert.equal(formatTotalUnits([third], "units"), "1 tablets");
});

test("pharmacy displays the full inclusive course, including the last millisecond", () => {
  const daily: MedicationRequestDosageInstruction = {
    ...prescribed("1"),
    text: "1-0-0",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_period: {
          start: "2026-04-01T00:00:00.000Z",
          end: "2026-04-07T23:59:59.999Z",
        },
      },
    },
  };
  assert.equal(formatTotalUnits([daily], "units"), "7 mg");
});

test("partial doses are added before display rounding", () => {
  const third: MedicationRequestDosageInstruction = {
    ...prescribed("1"),
    text: "1/3-0-0",
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: { value: "1", unit: "d" },
      },
    },
  };
  assert.equal(formatTotalUnits([third, third, third], "units"), "1 mg");
});

test("the suggested tablet count and preview agree for a three-day course of thirds", () => {
  const course: MedicationRequestDosageInstruction = {
    ...prescribed("1"),
    text: "1/3-0-2",
    timing: {
      repeat: {
        frequency: 2,
        period: "1",
        period_unit: "d",
        bounds_period: {
          start: "2026-04-01T00:00:00.000Z",
          end: "2026-04-03T23:59:59.999Z",
        },
      },
    },
  };
  course.dose_and_rate!.dose_quantity!.unit = {
    code: "{tbl}",
    display: "tablets",
    system: "http://unitsofmeasure.org",
  };
  assert.equal(formatTotalUnits([course], "units"), "7 tablets");
  assert.equal(computeMedicationDispenseQuantity([course]), "7");
  course.dose_and_rate!.dose_quantity!.value = "1.000001";
  assert.equal(computeMedicationDispenseQuantity([course]), "8");
});

function countedCourse(days: number): MedicationRequestDosageInstruction {
  return {
    as_needed_boolean: false,
    text: "1/3-0-0",
    dose_and_rate: {
      type: "ordered",
      dose_quantity: {
        value: "1",
        unit: {
          code: "{tbl}",
          display: "tablets",
          system: "http://unitsofmeasure.org",
        },
      },
    },
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_duration: { value: String(days), unit: "d" },
      },
    },
  };
}
test("separate courses of thirds do not add a tablet at rounding", () => {
  const courses = [2, 5, 2].map(countedCourse);
  assert.equal(formatTotalUnits(courses, "units"), "3 tablets");
  assert.equal(computeMedicationDispenseQuantity(courses), "3");
});

test("seven doses a day requires seven tablets over one complete day", () => {
  const course = countedCourse(1);
  delete course.text;
  course.timing = {
    repeat: {
      frequency: 7,
      period: "1",
      period_unit: "d",
      bounds_period: {
        start: "2026-04-01T00:00:00.000Z",
        end: "2026-04-01T23:59:59.999Z",
      },
    },
  };
  assert.equal(computeMedicationDispenseQuantity([course]), "7");
});

test("pharmacy rounding of course totals is independent of the accounting rounding mode", (t) => {
  const previous = Decimal.rounding;
  t.after(() => {
    Decimal.set({ rounding: previous });
  });
  const courses = [2, 5, 2].map(countedCourse);
  for (const rounding of [Decimal.ROUND_UP, Decimal.ROUND_CEIL]) {
    Decimal.set({ rounding });
    assert.equal(computeMedicationDispenseQuantity(courses), "3");
    assert.equal(formatTotalUnits(courses, "units"), "3 tablets");
  }
});
