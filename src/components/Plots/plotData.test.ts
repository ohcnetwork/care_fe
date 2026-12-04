import assert from "node:assert/strict";
import { test } from "node:test";

import type { ObservationListRead } from "@/types/emr/observation/observation";
import { normalizePlotConfig } from "@/types/emr/observation/plotConfig";

import {
  autoPlotWindow,
  buildPlotSeries,
  defaultPlotWindow,
  drawableReadings,
  plotWindowStart,
  rangePairs,
  shouldLoadMore,
} from "./plotData";

const HOUR = 60 * 60 * 1000;
const loinc = (code: string, display = code) => ({
  system: "http://loinc.org",
  code,
  display,
});

const observation = (
  overrides: Partial<ObservationListRead>,
): ObservationListRead =>
  ({
    id: crypto.randomUUID(),
    status: "final",
    effective_datetime: "2026-12-01T10:00:00Z",
    value: {},
    ...overrides,
  }) as ObservationListRead;

const [{ groups }] = normalizePlotConfig([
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
            codes: [loinc("2708-6"), loinc("59408-5")],
            ranges: [
              {
                max: 91,
                interpretation: {
                  display: "Critically low",
                  code: { code: "LL" },
                },
              },
              {
                min: 91,
                max: 95,
                interpretation: { display: "Low", code: { code: "L" } },
              },
              {
                min: 95,
                max: 100,
                interpretation: { display: "Normal", code: { code: "N" } },
              },
            ],
          },
        ],
      },
      {
        id: "blood-pressure",
        title: "Blood Pressure",
        type: "range",
        series: [
          { role: "high", codes: [loinc("8480-6")] },
          { role: "low", codes: [loinc("8462-4")] },
        ],
      },
    ],
  },
]);
const [spo2, bloodPressure] = groups;

test("inpatient and observation stays chart the encounter; other visits pick a window", () => {
  assert.equal(defaultPlotWindow("imp"), "encounter");
  assert.equal(defaultPlotWindow("obsenc"), "encounter");
  assert.equal(defaultPlotWindow("amb"), undefined);
  assert.equal(defaultPlotWindow("emer"), undefined);
  assert.equal(defaultPlotWindow(undefined), undefined);
});

test("a picked window is the smallest that holds the latest reading", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const at = (hoursAgo: number) =>
    observation({
      effective_datetime: new Date(now - hoursAgo * HOUR).toISOString(),
    });
  assert.equal(autoPlotWindow([at(30), at(200)], now), "72h");
  assert.equal(autoPlotWindow([at(100), at(400)], now), "7d");
  assert.equal(autoPlotWindow([at(24 * 60)], now), "all");
  assert.equal(autoPlotWindow([], now), "72h");
});

test("windows start a fixed time before now, or not at all", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  assert.equal(plotWindowStart("24h", now), now - 24 * HOUR);
  assert.equal(plotWindowStart("7d", now), now - 7 * 24 * HOUR);
  assert.equal(plotWindowStart("encounter", now), undefined);
  assert.equal(plotWindowStart("all", now), undefined);
});

test("loading stops once a whole page is from before the window", () => {
  const start = Date.parse("2026-12-02T00:00:00Z");
  const old = observation({ effective_datetime: "2026-12-01T00:00:00Z" });
  const recent = observation({ effective_datetime: "2026-12-02T06:00:00Z" });
  assert.equal(shouldLoadMore([old, recent], start), true);
  assert.equal(shouldLoadMore([old, old], start), false);
  assert.equal(shouldLoadMore([old], undefined), true);
});

test("alias readings merge into one series, oldest first, with flags", () => {
  const [series] = buildPlotSeries(spo2, [
    observation({
      main_code: loinc("59408-5"),
      effective_datetime: "2026-12-01T12:00:00Z",
      value: { value: "93" },
    }),
    observation({
      main_code: loinc("2708-6"),
      effective_datetime: "2026-12-01T08:00:00Z",
      value: { value: "97", unit: { system: "", code: "%", display: "%" } },
    }),
    observation({ main_code: loinc("2708-6"), value: { value: "n/a" } }),
    observation({
      main_code: {
        system: "http://snomed.info/sct",
        code: "2708-6",
        display: "",
      },
      value: { value: "50" },
    }),
  ]);

  assert.deepEqual(
    series.points.map((point) => [point.value, point.flag?.severity]),
    [
      [97, "normal"],
      [93, "abnormal"],
    ],
  );
  assert.equal(series.points[1].flag?.direction, "low");
  assert.equal(series.points[0].reference.source, "config");
});

test("readings before the window start are left out", () => {
  const [series] = buildPlotSeries(
    spo2,
    [
      observation({
        main_code: loinc("2708-6"),
        effective_datetime: "2026-11-01T00:00:00Z",
        value: { value: "98" },
      }),
      observation({ main_code: loinc("2708-6"), value: { value: "96" } }),
    ],
    Date.parse("2026-11-30T00:00:00Z"),
  );
  assert.deepEqual(
    series.points.map((point) => point.value),
    [96],
  );
});

test("components fill the series of their codes", () => {
  const [systolic, diastolic] = buildPlotSeries(bloodPressure, [
    observation({
      main_code: loinc("85354-9", "Blood pressure panel"),
      component: [
        { code: loinc("8480-6"), value: { value: "120" } },
        { code: loinc("8462-4"), value: { value: "80" } },
      ],
    }),
  ]);
  assert.deepEqual(
    [systolic.points[0]?.value, diastolic.points[0]?.value],
    [120, 80],
  );
  assert.equal(systolic.points[0].flag, undefined);
});

test("a recorded interpretation flags a reading that has no ranges", () => {
  const [systolic] = buildPlotSeries(bloodPressure, [
    observation({
      main_code: loinc("8480-6"),
      value: { value: "190" },
      interpretation: {
        display: "High",
        code: { system: "", code: "H", display: "High" },
      },
    }),
  ]);
  assert.deepEqual(systolic.points[0].flag, {
    severity: "abnormal",
    direction: "high",
    interpretation: {
      display: "High",
      code: { system: "", code: "H", display: "High" },
    },
  });
});

test("a reading entered twice at one time keeps its latest edit", () => {
  // The list is most recently modified first.
  const [series] = buildPlotSeries(spo2, [
    observation({ main_code: loinc("2708-6"), value: { value: "96" } }),
    observation({ main_code: loinc("59408-5"), value: { value: "88" } }),
    observation({
      main_code: loinc("2708-6"),
      effective_datetime: "2026-12-01T09:00:00Z",
      value: { value: "97" },
    }),
  ]);
  assert.deepEqual(
    series.points.map((point) => point.value),
    [97, 96],
  );
});

test("range ends pair by reading time, the low end by its role", () => {
  const [{ groups: custom }] = normalizePlotConfig([
    {
      id: "custom",
      name: "Custom",
      groups: [
        {
          id: "blood-pressure",
          title: "Blood Pressure",
          type: "range",
          series: [
            { role: "high", codes: [loinc("8480-6")] },
            { codes: [loinc("8478-0", "Mean arterial pressure")] },
            { role: "low", codes: [loinc("8462-4")] },
          ],
        },
      ],
    },
  ]);
  const { pairs } = rangePairs(
    buildPlotSeries(custom[0], [
      observation({ main_code: loinc("8480-6"), value: { value: "120" } }),
      observation({ main_code: loinc("8478-0"), value: { value: "93" } }),
      observation({ main_code: loinc("8462-4"), value: { value: "80" } }),
      // Another reading in the same minute does not take this one's end.
      observation({
        main_code: loinc("8480-6"),
        effective_datetime: "2026-12-01T10:00:50Z",
        value: { value: "88" },
      }),
    ]),
  );
  assert.deepEqual(
    pairs.map((pair) => [pair.high?.value, pair.low?.value]),
    [
      [120, 80],
      [88, undefined],
    ],
  );
});

test("readings in another unit are left off the chart", () => {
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
  const [{ groups: custom }] = normalizePlotConfig([
    {
      id: "custom",
      name: "Custom",
      groups: [
        {
          id: "temperature",
          title: "Temperature",
          unit: celsius,
          series: [{ codes: [loinc("8310-5")] }],
        },
      ],
    },
  ]);
  const temperature = custom[0];
  const reading = (value: string, hour: string, unit?: typeof celsius) =>
    observation({
      main_code: loinc("8310-5"),
      effective_datetime: `2026-12-01T${hour}:00:00Z`,
      value: { value, unit },
    });

  const mixed = drawableReadings(
    temperature,
    buildPlotSeries(temperature, [
      reading("98.6", "12", fahrenheit),
      reading("37", "10", celsius),
      reading("37.4", "08"),
    ]),
  );
  assert.equal(mixed.unit?.code, "Cel");
  assert.deepEqual(
    mixed.data[0].points.map((point) => point.value),
    [37.4, 37],
  );
  assert.deepEqual(
    mixed.left.map((point) => point.value),
    [98.6],
  );

  // When no reading is in the configured unit, the chart draws in theirs.
  const other = drawableReadings(
    temperature,
    buildPlotSeries(temperature, [
      reading("98.6", "12", fahrenheit),
      reading("99.1", "10", fahrenheit),
    ]),
  );
  assert.equal(other.unit?.code, "[degF]");
  assert.equal(other.data[0].points.length, 2);
  assert.equal(other.left.length, 0);
});
