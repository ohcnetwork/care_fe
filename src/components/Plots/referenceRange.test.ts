import assert from "node:assert/strict";
import { test } from "node:test";

import type { PlotRange } from "@/types/emr/observation/plotConfig";

import {
  classifyValue,
  interpretationSeverity,
  normalBand,
  resolveReadingReference,
  toBands,
  unitsMatch,
} from "./referenceRange";

const range = (code: string, min?: number, max?: number): PlotRange => ({
  min,
  max,
  interpretation: {
    display: code,
    highlight: code !== "N",
    code: { system: "", code, display: code },
  },
});

// NEWS2 pulse bands, low to high, sharing bounds.
const pulse = toBands([
  range("LL", undefined, 40),
  range("L", 40, 50),
  range("N", 50, 90),
  range("H", 90, 130),
  range("HH", 130),
]);

test("interpretation codes give the severity and direction", () => {
  const read = (code?: string, highlight?: boolean) =>
    interpretationSeverity({
      display: "",
      highlight,
      code: code ? { system: "", code, display: "" } : undefined,
    });

  assert.deepEqual(read("HH"), { severity: "critical", direction: "high" });
  assert.deepEqual(read("ll"), { severity: "critical", direction: "low" });
  assert.deepEqual(read("H"), { severity: "abnormal", direction: "high" });
  assert.deepEqual(read("A"), { severity: "abnormal", direction: undefined });
  assert.deepEqual(read("N", true), { severity: "normal" });
  assert.deepEqual(read(undefined, true), { severity: "abnormal" });
  assert.deepEqual(read(), { severity: "normal" });
});

test("a shared bound belongs to the first band, as in NEWS2", () => {
  const severity = (value: number) => classifyValue(value, pulse)?.severity;
  assert.equal(severity(40), "critical");
  assert.equal(severity(41), "abnormal");
  assert.equal(severity(50), "abnormal");
  assert.equal(severity(51), "normal");
  assert.equal(severity(90), "normal");
  assert.equal(severity(90.5), "abnormal");
  assert.equal(severity(130), "abnormal");
  assert.equal(severity(131), "critical");
  assert.equal(classifyValue(131, pulse)?.direction, "high");
});

test("a value past a lone normal band is out of range", () => {
  const bands = toBands([range("N", 7.35, 7.45)]);
  assert.deepEqual(classifyValue(7.5, bands), {
    severity: "abnormal",
    direction: "high",
  });
  assert.equal(classifyValue(7.2, bands)?.direction, "low");
  assert.equal(classifyValue(7.4, bands)?.severity, "normal");
  assert.equal(classifyValue(7.4, []), undefined);
});

test("bands without a coded direction take it from the normal band", () => {
  const bands = toBands([
    { max: 3.5, interpretation: { display: "Low", highlight: true } },
    { min: 3.5, max: 5, interpretation: { display: "Normal" } },
    { min: "5", interpretation: { display: "High", highlight: true } },
  ] as never);
  assert.deepEqual(
    bands.map((band) => [band.severity, band.direction]),
    [
      ["abnormal", "low"],
      ["normal", undefined],
      ["abnormal", "high"],
    ],
  );
  assert.equal(normalBand(bands)?.max, 5);
});

test("recorded ranges win over configured ones", () => {
  const reference = resolveReadingReference({
    recordedRanges: [
      { min: 60, max: 100, interpretation: { display: "Normal" } },
    ],
    configuredRanges: [range("N", 50, 90)],
  });
  assert.equal(reference.source, "observation");
  assert.equal(reference.bands[0].max, 100);
});

test("configured ranges apply only in the configured unit", () => {
  const celsius = {
    system: "http://unitsofmeasure.org",
    code: "Cel",
    display: "°C",
  };
  const fahrenheit = {
    system: "http://unitsofmeasure.org",
    code: "[degF]",
    display: "°F",
  };
  const configuredRanges = [range("N", 36, 38)];

  const other = resolveReadingReference({
    configuredRanges,
    readingUnit: fahrenheit,
    configuredUnit: celsius,
  });
  assert.deepEqual(other, { bands: [], unitMismatch: true });

  const same = resolveReadingReference({
    configuredRanges,
    readingUnit: { system: "", code: "Cel", display: "" },
    configuredUnit: celsius,
  });
  assert.equal(same.source, "config");

  const none = resolveReadingReference({
    configuredRanges,
    configuredUnit: celsius,
  });
  assert.equal(none.source, "config");

  assert.ok(unitsMatch({ system: "", code: "", display: "°C" }, celsius));
  // UCUM codes are case-sensitive, and codes outrank displays.
  const millilitres = { system: "", code: "mL", display: "mL" };
  assert.ok(
    !unitsMatch({ system: "", code: "ML", display: "mL" }, millilitres),
  );
  assert.ok(!unitsMatch({ system: "", code: "cel", display: "" }, celsius));
  assert.deepEqual(resolveReadingReference({ configuredRanges: [] }), {
    bands: [],
  });
});
