import assert from "node:assert/strict";
import { test } from "node:test";

import { interpretationSeverity, mostSevereHighlight } from "./referenceRange";

const highlight = (code: string, display: string) => ({
  highlight: true,
  display,
  code: {
    system:
      "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
    code,
    display,
  },
});

const high = highlight("H", "High");
const criticalLow = highlight(" ll ", "Critical low");
const systolic = { value: { value: "145" }, interpretation: high };
const diastolic = { value: { value: "32" }, interpretation: criticalLow };

test("a panel flags critical low in either component order", () => {
  for (const component of [
    [systolic, diastolic],
    [diastolic, systolic],
  ]) {
    const selected = mostSevereHighlight({ component });
    assert.equal(selected?.display, "Critical low");
    assert.deepEqual(interpretationSeverity(selected), {
      severity: "critical",
      direction: "low",
    });
  }
});

test("a panel includes the observation itself and keeps the first highlight on ties", () => {
  const criticalHigh = highlight("HH", "Critical high");
  assert.equal(mostSevereHighlight({ interpretation: high }), high);
  assert.equal(
    mostSevereHighlight({ interpretation: high, component: [diastolic] }),
    criticalLow,
  );
  assert.equal(
    mostSevereHighlight({
      interpretation: criticalHigh,
      component: [diastolic],
    }),
    criticalHigh,
  );
});

test("unhighlighted critical codes do not flag a panel", () => {
  const unhighlighted = { ...criticalLow, highlight: false };
  const component = [{ ...diastolic, interpretation: unhighlighted }];
  assert.equal(mostSevereHighlight({ component }), undefined);
  assert.equal(
    mostSevereHighlight({ component: [...component, systolic] }),
    high,
  );
});
