import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { normalizePlotConfig, plotGroupCodes } from "./plotConfig";

const loinc = (code: string, display: string) => ({
  system: "http://loinc.org",
  code,
  display,
});

test("first-format charts become one line series per code", () => {
  const [tab] = normalizePlotConfig([
    {
      id: "primary-parameters",
      name: "Primary Parameters",
      groups: [
        {
          title: "Blood Pressure",
          codes: [loinc("8480-6", "Systolic"), loinc("8462-4", "Diastolic")],
        },
      ],
    },
  ]);

  const [group] = tab.groups;
  assert.equal(group.id, "blood-pressure");
  assert.equal(group.type, "line");
  assert.deepEqual(
    group.series.map((series) => [series.id, series.label, series.ranges]),
    [
      ["http://loinc.org|8480-6", "Systolic", []],
      ["http://loinc.org|8462-4", "Diastolic", []],
    ],
  );
});

test("alias codes form one series and string bounds become numbers", () => {
  const [tab] = normalizePlotConfig([
    {
      id: "vitals",
      name: "Vitals",
      groups: [
        {
          id: "spo2",
          title: "SpO2",
          unit: { system: "http://unitsofmeasure.org", code: "%" },
          series: [
            {
              label: "SpO2",
              codes: [loinc("2708-6", "SpO2"), loinc("59408-5", "SpO2 (PO)")],
              ranges: [
                { min: "95", max: 100, interpretation: { display: "Normal" } },
              ],
            },
          ],
        },
      ],
    },
  ]);

  const [group] = tab.groups;
  assert.equal(group.series.length, 1);
  assert.deepEqual(
    plotGroupCodes(group).map((code) => code.code),
    ["2708-6", "59408-5"],
  );
  assert.deepEqual(group.series[0].ranges, [
    { min: 95, max: 100, interpretation: { display: "Normal" } },
  ]);
  assert.equal(group.unit?.display, "");
});

test("invalid charts are left out and the others kept", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const [tab] = normalizePlotConfig([
    {
      id: "vitals",
      name: "Vitals",
      groups: [
        { title: "Pulse", codes: [loinc("8867-4", "Pulse")] },
        { title: "Broken", series: [{ codes: [] }] },
        { codes: [loinc("8310-5", "Temperature")] },
      ],
    },
    { name: "No id", groups: [] },
  ]);

  assert.deepEqual(
    tab.groups.map((group) => group.title),
    ["Pulse"],
  );
  assert.equal(warn.mock.callCount(), 3);
});

test("placeholder codes are dropped and repeated chart ids made unique", () => {
  const [tab] = normalizePlotConfig([
    {
      id: "ventilation",
      name: "Respiratory Support",
      groups: [
        { title: "SpO2", codes: [{ code: "", display: "SpO2 -- TODO" }] },
        { title: "SpO2", codes: [loinc("2708-6", "SpO2")] },
      ],
    },
  ]);

  assert.deepEqual(
    tab.groups.map((group) => [group.id, group.series.length]),
    [
      ["spo2", 0],
      ["spo2-2", 1],
    ],
  );
});

test("a configuration that is not a list is rejected", () => {
  assert.throws(() => normalizePlotConfig({ groups: [] }));
});

test("the shipped plots configuration is valid", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const raw = JSON.parse(readFileSync("public/config/plots.json", "utf8"));
  const config = normalizePlotConfig(raw);

  assert.equal(warn.mock.callCount(), 0);
  assert.deepEqual(
    config.map((tab) => tab.groups.length),
    raw.map((tab: { groups: unknown[] }) => tab.groups.length),
  );
  const primary = config.find((tab) => tab.id === "primary-parameters")!;
  const spo2 = primary.groups.find((group) => group.id === "spo2")!;
  assert.equal(spo2.series.length, 1);
  assert.equal(spo2.series[0].codes.length, 3);
  const bp = primary.groups.find((group) => group.id === "blood-pressure")!;
  assert.equal(bp.type, "range");
  assert.deepEqual(
    bp.series.map((series) => series.role),
    ["high", "low"],
  );
});

test("a range with its bounds reversed makes its chart invalid", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const [tab] = normalizePlotConfig([
    {
      id: "vitals",
      name: "Vitals",
      groups: [
        {
          title: "Pulse",
          series: [
            {
              codes: [loinc("8867-4", "Pulse")],
              ranges: [
                { min: 100, max: 90, interpretation: { display: "Normal" } },
              ],
            },
          ],
        },
      ],
    },
  ]);
  assert.equal(tab.groups.length, 0);
  assert.equal(warn.mock.callCount(), 1);
});
