import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  computeTotalDoseQuantity,
  formatTimingBounds,
  getDosageInstructionWindows,
  initialDurationView,
  MedicationRequestDosageInstruction,
  nextPeriodStart,
  nextRangeStart,
  nextRangeUnit,
  orderRange,
  rangeDraftError,
  TimingBounds,
  timingBoundsToRepeat,
} from "./medicationRequest";

const dose = (bounds?: TimingBounds): MedicationRequestDosageInstruction => ({
  as_needed_boolean: false,
  dose_and_rate: {
    type: "ordered",
    dose_quantity: {
      value: "1",
      unit: { code: "{tbl}", display: "tablets", system: "" },
    },
  },
  timing: {
    repeat: {
      frequency: 1,
      period: "1",
      period_unit: "d",
      ...timingBoundsToRepeat(bounds),
    },
  },
});

const period = (start: string, end: string): TimingBounds => ({
  type: "period",
  value: { start: `${start}T00:00:00.000Z`, end: `${end}T23:59:59.999Z` },
});

const day = (date: Date) => date.toDateString();

describe("a range is days of the order", () => {
  // Written on 9 Dec 2026, mid-morning: day 1.
  const authored_on = new Date(2026, 11, 9, 10, 30).toISOString();

  test("Day 1–3 then Day 4–6 run on those days", () => {
    const [first, second] = getDosageInstructionWindows({
      authored_on,
      dosage_instruction: [dose(orderRange(1, 3)), dose(orderRange(4, 6))],
    });
    assert.equal(day(first.start), "Wed Dec 09 2026");
    assert.equal(day(first.end!), "Sat Dec 12 2026"); // end of 11 Dec
    assert.equal(day(second.start), "Sat Dec 12 2026");
    assert.equal(day(second.end!), "Tue Dec 15 2026"); // end of 14 Dec
  });

  test("day ranges start at local midnight across a DST change", () => {
    // In zones with DST, a day here is 23 or 25 hours long.
    const [first, second] = getDosageInstructionWindows({
      authored_on: new Date(2026, 2, 7, 15).toISOString(),
      dosage_instruction: [dose(orderRange(1, 3)), dose(orderRange(4, 6))],
    });
    for (const date of [first.start, first.end!, second.start, second.end!]) {
      assert.equal(date.getHours(), 0);
    }
    assert.equal(day(second.start), "Tue Mar 10 2026");
  });

  test("a gap between ranges stays a gap", () => {
    const [, second] = getDosageInstructionWindows({
      authored_on,
      dosage_instruction: [dose(orderRange(1, 3)), dose(orderRange(6, 8))],
    });
    assert.equal(day(second.start), "Mon Dec 14 2026");
  });

  test("it reads Day 4–6 and supplies 3 days of doses", () => {
    assert.equal(formatTimingBounds(orderRange(4, 6)), "Day 4–6");
    assert.equal(
      computeTotalDoseQuantity(dose(orderRange(4, 6)))?.toString(),
      "3",
    );
  });
});

describe("the next dose continues the one before", () => {
  test("a day range opens on the range, from the next day", () => {
    assert.equal(initialDurationView(undefined, orderRange(1, 3)), "range");
    assert.equal(nextRangeStart(orderRange(1, 3)), "4");
  });

  test("fixed dates open on dates, from the day after", () => {
    const previous = period("2026-12-12", "2026-12-16");
    assert.equal(initialDurationView(undefined, previous), "period");
    assert.equal(day(nextPeriodStart(previous)!), "Thu Dec 17 2026");
  });

  test("otherwise the list; a dose's own bound wins", () => {
    const days: TimingBounds = {
      type: "duration",
      value: { value: "5", unit: "d" },
    };
    assert.equal(initialDurationView(undefined, days), "list");
    assert.equal(initialDurationView(undefined, undefined), "list");
    assert.equal(initialDurationView(days, orderRange(1, 3)), "list");
    assert.equal(nextRangeStart(days), "");
  });
});

describe("a range can count hours, weeks or months", () => {
  const authored_on = new Date(2026, 11, 9, 10, 30).toISOString();

  test("Week 1–2 reads so and supplies 14 days of doses", () => {
    const weeks = orderRange(1, 2, "wk");
    assert.equal(formatTimingBounds(weeks), "Week 1–2");
    assert.equal(computeTotalDoseQuantity(dose(weeks))?.toString(), "14");
    assert.equal(nextRangeStart(weeks), "3");
    assert.equal(nextRangeUnit(weeks), "wk");
  });

  test("Hour 1–6 counts from when the order was written", () => {
    const [window] = getDosageInstructionWindows({
      authored_on,
      dosage_instruction: [dose(orderRange(1, 6, "h"))],
    });
    assert.equal(window.start.toISOString(), authored_on);
    assert.equal(window.end!.getTime() - window.start.getTime(), 6 * 3_600_000);
  });
});

test("a range being typed says what's wrong with it", () => {
  assert.equal(rangeDraftError("6", "", "h"), undefined);
  assert.equal(rangeDraftError("6", "8", "h"), undefined);
  assert.deepEqual(rangeDraftError("6", "4", "h"), {
    field: "high",
    key: "range_end_before_start",
    values: { unit: "hour", low: "6" },
  });
  assert.equal(rangeDraftError("0", "3", "d")?.field, "low");
});

test("fixed dates read as a short range, the year only when not this year", () => {
  const year = new Date().getFullYear();
  assert.equal(
    formatTimingBounds(period(`${year}-12-09`, `${year}-12-11`)),
    "9–11 Dec",
  );
  assert.equal(
    formatTimingBounds(period(`${year}-12-28`, `${year + 1}-01-02`)),
    `28 Dec ${year} – 2 Jan ${year + 1}`,
  );
});
