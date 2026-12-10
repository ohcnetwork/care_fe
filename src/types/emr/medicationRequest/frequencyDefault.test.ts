import assert from "node:assert/strict";
import { test } from "node:test";

import { frequencyValueToUpdates } from "@/components/Medicine/DosageFrequencyInput";
import { shortFrequencyLabel } from "@/components/Medicine/frequencyOptions";

test("a later dose of a taper gets no default duration from its frequency", () => {
  const empty = { as_needed_boolean: false };
  const first = frequencyValueToUpdates("1-0-1", empty);
  assert.deepEqual(first.timing?.repeat.bounds_duration, {
    value: "1",
    unit: "d",
  });
  const later = frequencyValueToUpdates("1-0-1", empty, false);
  assert.equal(later.timing?.repeat.bounds_duration, undefined);
  assert.equal(later.timing?.repeat.frequency, 2);
});

test("the frequency field shows the short form of a label", () => {
  assert.equal(shortFrequencyLabel("1-0-1 (Twice a day)"), "1-0-1");
  assert.equal(shortFrequencyLabel("BID (1-1-0)"), "1-1-0");
  assert.equal(shortFrequencyLabel("Q6H (Every 6 hours)"), "Q6H");
  assert.equal(shortFrequencyLabel("SOS (As needed)"), "SOS");
  assert.equal(shortFrequencyLabel("1/2-0-1"), "1/2-0-1");
  assert.equal(
    shortFrequencyLabel("Before meals (30 min)"),
    "Before meals (30 min)",
  );
  assert.equal(shortFrequencyLabel("constructor (x)"), "constructor (x)");
});
