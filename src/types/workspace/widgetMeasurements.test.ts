import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { normalizePlotConfig } from "@/types/emr/observation/plotConfig";

import { standardVitalRows } from "./standardVitals";
import {
  chartConfigSchema,
  isChartsDraft,
  isVitalsRowsDraft,
  observationChartConfigSchema,
  vitalsConfigSchema,
} from "./widgetConfigSchemas";
import {
  chartsFromConfig,
  chartsFromImport,
  chartToConfig,
  presetCharts,
  seriesToVitalRow,
  vitalRowsFromConfig,
  vitalRowToConfig,
} from "./widgetMeasurements";

const plots = normalizePlotConfig(
  JSON.parse(readFileSync("public/config/plots.json", "utf8")),
);
const primary = plots.find((plot) => plot.id === "primary-parameters")!;

test("every shipped chart copies into a valid widget config and back", () => {
  for (const plot of plots) {
    const charts = plot.groups
      .filter((group) => group.series.length)
      .map(chartToConfig);
    const parsed = observationChartConfigSchema.safeParse({ charts });
    assert.ok(parsed.success, `${plot.id}: ${parsed.error?.message}`);
    const drawn = chartsFromConfig(parsed.data!.charts!);
    assert.deepEqual(
      drawn.map((group) => [
        group.title,
        group.type,
        group.series.map((series) => [series.role, series.ranges.length]),
      ]),
      plot.groups
        .filter((group) => group.series.length)
        .map((group) => [
          group.title,
          group.type,
          group.series.map((series) => [series.role, series.ranges.length]),
        ]),
    );
  }
});

test("a copied chart keeps its unit, precision, axis and ranges", () => {
  const bloodPressure = primary.groups.find(
    (group) => group.id === "blood-pressure",
  )!;
  const [drawn] = chartsFromConfig([chartToConfig(bloodPressure)]);
  assert.equal(drawn.unit?.code, "mm[Hg]");
  assert.equal(drawn.precision, 0);
  assert.deepEqual(drawn.yAxis, { min: 40, max: 200 });
  assert.deepEqual(drawn.series[0].ranges, bloodPressure.series[0].ranges);
});

test("the standard vitals carry their units and ranges into widget rows", () => {
  const rows = standardVitalRows(plots).map(vitalRowToConfig);
  const parsed = vitalsConfigSchema.safeParse({ rows });
  assert.ok(parsed.success, parsed.error?.message);
  const pulse = vitalRowsFromConfig(parsed.data!.rows!).find(
    (row) => row.code.code === "8867-4",
  )!;
  assert.equal(pulse.unit?.display, "bpm");
  assert.equal(pulse.ranges?.length, 5);
  const spo2 = rows.find((row) => row.codes[0].code === "2708-6")!;
  assert.equal(spo2.codes.length, 3);
});

test("a chart series copies into a vitals row with its chart's unit", () => {
  const temperature = primary.groups.find(
    (group) => group.id === "temperature",
  )!;
  const row = seriesToVitalRow(temperature.series[0], temperature);
  assert.equal(row.unit?.code, "Cel");
  assert.equal(row.precision, 1);
  assert.equal(row.ranges?.length, 4);
  assert.ok(vitalsConfigSchema.safeParse({ rows: [row] }).success);
});

test("older widgets name their charts by id or by title", () => {
  assert.deepEqual(
    presetCharts(plots, "primary-parameters", ["pulse", "Temperature"]).map(
      (group) => group.id,
    ),
    ["pulse", "temperature"],
  );
  assert.equal(presetCharts(plots).length, primary.groups.length);
  assert.deepEqual(presetCharts(plots, "missing"), []);
});

test("an id names a chart even when another chart's title is that id", () => {
  const custom = normalizePlotConfig([
    {
      id: "custom",
      name: "Custom",
      groups: [
        { id: "pulse", title: "Heart rate", series: [] },
        { id: "respiration", title: "pulse", series: [] },
      ],
    },
  ]);
  assert.deepEqual(
    presetCharts(custom, "custom", ["pulse"]).map((group) => group.id),
    ["pulse"],
  );
  assert.deepEqual(
    presetCharts(custom, "custom", ["Heart rate"]).map((group) => group.id),
    ["pulse"],
  );
});

test("charts import from a widget export, a list of charts or plots.json", (t) => {
  t.mock.method(console, "warn", () => {});
  const code = { system: "http://loinc.org", code: "8867-4", display: "Pulse" };
  const chart = { title: "Pulse", series: [{ codes: [code] }] };

  assert.equal(chartsFromImport({ charts: [chart] }).charts.length, 1);
  assert.deepEqual(chartsFromImport([chart, { title: "Broken" }]), {
    charts: [
      {
        title: "Pulse",
        type: "line",
        series: [{ label: "Pulse", codes: [code] }],
      },
    ],
    skipped: 1,
  });

  // A widget allows five codes per measurement.
  const sixCodes = Array.from({ length: 6 }, (_, index) => ({
    ...code,
    code: `8867-${index}`,
  }));
  assert.deepEqual(
    chartsFromImport([chart, { title: "Many", series: [{ codes: sixCodes }] }])
      .skipped,
    1,
  );

  const fromPlots = chartsFromImport(
    JSON.parse(readFileSync("public/config/plots.json", "utf8")),
  );
  assert.ok(fromPlots.charts.length > 20);
  assert.ok(fromPlots.skipped > 0);
  assert.throws(() => chartsFromImport({ title: "Pulse" }));
});

test("a copied range gets a display on its interpretation code", () => {
  const [{ groups }] = normalizePlotConfig([
    {
      id: "custom",
      name: "Custom",
      groups: [
        {
          id: "pulse",
          title: "Pulse",
          series: [
            {
              codes: [{ system: "http://loinc.org", code: "8867-4" }],
              ranges: [
                {
                  min: 50,
                  max: 90,
                  interpretation: {
                    display: "Normal",
                    code: {
                      system:
                        "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
                      code: "N",
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  ]);
  const chart = chartToConfig(groups[0]);
  assert.ok(chartConfigSchema.safeParse(chart).success);
  assert.equal(
    chart.series[0].ranges?.[0].interpretation.code?.display,
    "Normal",
  );
});

test("the editors read drafts that break only the rules of a finished config", () => {
  assert.ok(isChartsDraft([{ title: "", series: [{ codes: [] }] }]));
  assert.ok(!isChartsDraft([{}]));
  assert.ok(!isChartsDraft([{ series: [{ codes: [{}], ranges: [{}] }] }]));
  assert.ok(!isChartsDraft({ series: [] }));
  assert.ok(isVitalsRowsDraft([{ codes: [] }]));
  assert.ok(!isVitalsRowsDraft([{}]));
  assert.ok(!isVitalsRowsDraft([{ codes: [{ display: 5 }] }]));
});
