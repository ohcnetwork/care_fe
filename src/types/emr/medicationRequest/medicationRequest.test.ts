import assert from "node:assert/strict";
import { test } from "node:test";

import { computeMedicationDispenseQuantity } from "@/components/Medicine/utils";

import {
  computeTotalDoseQuantity,
  dateOnlyToIso,
  getMedicationActiveWindow,
  isAdministrationOutsideSchedule,
  type MedicationRequestDosageInstruction,
  type TimingRange,
  validateTimingBounds,
} from "./medicationRequest";

function dailyTablet(range: TimingRange): MedicationRequestDosageInstruction {
  return {
    as_needed_boolean: false,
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
        bounds_range: range,
      },
    },
  };
}

for (const [unit, low, high, tablets] of [
  ["d", "1", "1", "1"],
  ["wk", "1", "1", "7"],
  ["mo", "1", "1", "30"],
  ["d", "4", "7", "4"],
  ["wk", "2", "3", "14"],
  ["mo", "2", "3", "60"],
] as const) {
  test(`dispensing one daily tablet counts both ends of ${low}–${high} ${unit}`, () => {
    const range = { low: { value: low, unit }, high: { value: high, unit } };
    assert.equal(validateTimingBounds({ type: "range", value: range }), null);
    assert.equal(
      computeMedicationDispenseQuantity([dailyTablet(range)]),
      tablets,
    );
  });
}

test("a mixed-unit range from day 5 through week 2 still covers days 5–14", () => {
  const instruction = dailyTablet({
    low: { value: "5", unit: "d" },
    high: { value: "2", unit: "wk" },
  });
  assert.equal(computeMedicationDispenseQuantity([instruction]), "10");
});

test("an hourly order for hours 1–4 has exactly four doses", () => {
  const instruction = dailyTablet({
    low: { value: "1", unit: "h" },
    high: { value: "4", unit: "h" },
  });
  assert.ok(instruction.timing);
  const { repeat } = instruction.timing;
  repeat.period_unit = "h";
  assert.equal(computeMedicationDispenseQuantity([instruction]), "4");
  delete repeat.bounds_range;
  repeat.bounds_duration = { value: "4", unit: "h" };
  assert.equal(computeMedicationDispenseQuantity([instruction]), "4");
  delete repeat.bounds_duration;
  repeat.bounds_period = {
    start: "2026-06-01T08:00:00Z",
    end: "2026-06-01T12:00:00Z",
  };
  assert.equal(computeMedicationDispenseQuantity([instruction]), "4");
  repeat.bounds_period.end = "2026-06-01T12:00:00.001Z";
  assert.equal(computeMedicationDispenseQuantity([instruction]), "5");
});

test("three doses per two hours count four doses in exactly 160 minutes", () => {
  const instruction = dailyTablet({
    low: { value: "1", unit: "d" },
    high: { value: "1", unit: "d" },
  });
  const bounds_period = {
    start: "2026-06-01T08:00:00Z",
    end: "2026-06-01T10:40:00Z",
  };
  instruction.timing = {
    repeat: { frequency: 3, period: "2", period_unit: "h", bounds_period },
  };
  assert.equal(computeMedicationDispenseQuantity([instruction]), "4");
  bounds_period.end = "2026-06-01T10:40:00.001Z";
  assert.equal(computeMedicationDispenseQuantity([instruction]), "5");
});

test("fractional doses use the full week before rounding for dispensing", () => {
  const instruction = dailyTablet({
    low: { value: "2", unit: "wk" },
    high: { value: "2", unit: "wk" },
  });
  instruction.text = "1/2-0-0";
  assert.equal(computeTotalDoseQuantity(instruction)?.toString(), "3.5");
  assert.equal(computeMedicationDispenseQuantity([instruction]), "4");
});

function course(
  start: string,
  end: string,
): MedicationRequestDosageInstruction {
  return {
    as_needed_boolean: false,
    timing: {
      repeat: {
        frequency: 1,
        period: "1",
        period_unit: "d",
        bounds_period: {
          start: dateOnlyToIso(start),
          end: dateOnlyToIso(end, true),
        },
      },
    },
  };
}

const order = {
  status: "active" as const,
  authored_on: "2026-05-30T09:00:00",
  modified_date: "2026-05-30T09:00:00",
  dosage_instruction: [
    course("2026-06-01", "2026-06-03"),
    course("2026-06-08", "2026-06-10"),
  ],
};

test("the chart spans both courses but an administration in the gap is flagged", () => {
  assert.deepEqual(getMedicationActiveWindow(order), {
    start: new Date("2026-06-01T00:00:00"),
    end: new Date("2026-06-10T23:59:59.999"),
  });
  const outside = (time: string) =>
    isAdministrationOutsideSchedule(order, time);
  assert.equal(outside("2026-05-31T12:00:00"), true);
  assert.equal(outside("2026-06-03T23:59:59.999"), false);
  assert.equal(outside("2026-06-06T12:00:00"), true);
  assert.equal(outside("2026-06-08T00:00:00"), false);
  assert.equal(outside("2026-06-11T00:00:00"), true);
  assert.equal(outside(""), false);
});

test("stopping a prescription early limits both current and later instructions", () => {
  const stopped = {
    ...order,
    status: "ended" as const,
    modified_date: "2026-06-02T10:00:00",
  };
  assert.equal(
    isAdministrationOutsideSchedule(stopped, stopped.modified_date),
    false,
  );
  assert.equal(
    isAdministrationOutsideSchedule(stopped, "2026-06-02T10:01:00"),
    true,
  );
  assert.equal(
    isAdministrationOutsideSchedule(stopped, "2026-06-09T10:00:00"),
    true,
  );
});

test("open-ended orders start when authored and fixed-date PRN courses keep their bounds", () => {
  for (const dosage_instruction of [[], [{ as_needed_boolean: true }]]) {
    const open = { ...order, dosage_instruction };
    assert.equal(
      isAdministrationOutsideSchedule(open, "2026-05-30T08:59:00"),
      true,
    );
    assert.equal(
      isAdministrationOutsideSchedule(open, "2026-06-06T12:00:00"),
      false,
    );
  }
  const prn = {
    ...order,
    dosage_instruction: order.dosage_instruction.map((di) => ({
      ...di,
      as_needed_boolean: true,
    })),
  };
  assert.equal(
    isAdministrationOutsideSchedule(prn, "2026-06-06T12:00:00"),
    true,
  );
});
