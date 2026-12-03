import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizePlotConfig } from "@/types/emr/observation/plotConfig";

import { bucketStart, buildBalance } from "./plotBalance";
import type { PlotPoint, PlotSeriesData } from "./plotData";

const local = (iso: string) => new Date(iso).getTime();
const loinc = (code: string) => ({
  system: "http://loinc.org",
  code,
  display: code,
});

const [{ groups }] = normalizePlotConfig([
  {
    id: "nutrition",
    name: "Nutrition",
    groups: [
      {
        id: "fluid-balance",
        title: "Fluid balance",
        type: "balance",
        bucketHours: 8,
        series: [
          { label: "IV", role: "intake", codes: [loinc("8975-5")] },
          { label: "Oral", role: "intake", codes: [loinc("9000-1")] },
          { label: "Urine", role: "output", codes: [loinc("9187-6")] },
          { label: "Total intake", codes: [loinc("9103-3")] },
        ],
      },
    ],
  },
]);
const [balance] = groups;

const series = (index: number, readings: [string, number][]) =>
  ({
    series: balance.series[index],
    points: readings.map(([iso, value]) => ({ time: local(iso), value })),
  }) as unknown as PlotSeriesData & { points: PlotPoint[] };

test("periods start at local midnight in steps of the period length", () => {
  assert.equal(
    bucketStart(local("2026-12-03T13:45:00"), 8),
    local("2026-12-03T08:00:00"),
  );
  assert.equal(
    bucketStart(local("2026-12-03T23:59:00"), 24),
    local("2026-12-03T00:00:00"),
  );
});

test("intake and output add up per period with a running balance", () => {
  const buckets = buildBalance(
    [
      series(0, [
        ["2026-12-03T01:00:00", 500],
        ["2026-12-03T06:00:00", 250],
        ["2026-12-03T09:00:00", 500],
      ]),
      series(1, [["2026-12-03T10:00:00", 200]]),
      series(2, [
        ["2026-12-03T05:00:00", 400],
        ["2026-12-03T15:00:00", 900],
      ]),
      // A total recorded beside its parts has no role, so it is left out.
      series(3, [["2026-12-03T07:00:00", 950]]),
    ],
    balance.bucketHours,
  );

  assert.deepEqual(
    buckets.map((bucket) => [
      bucket.start,
      bucket.totalIn,
      bucket.totalOut,
      bucket.net,
      bucket.cumulative,
    ]),
    [
      [local("2026-12-03T00:00:00"), 750, 400, 350, 350],
      [local("2026-12-03T08:00:00"), 700, 900, -200, 150],
    ],
  );
  assert.deepEqual(
    buckets[1].intake.map((part) => [part.series.label, part.value]),
    [
      ["IV", 500],
      ["Oral", 200],
    ],
  );
  assert.equal(buckets[0].time, local("2026-12-03T04:00:00"));
  assert.equal(buckets[0].end, local("2026-12-03T08:00:00"));
});

test("periods must divide a day evenly", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const [tab] = normalizePlotConfig([
    {
      id: "nutrition",
      name: "Nutrition",
      groups: [
        { title: "Shifts", type: "balance", bucketHours: 7, series: [] },
        { title: "Days", type: "balance", bucketHours: 24, series: [] },
      ],
    },
  ]);
  assert.deepEqual(
    tab.groups.map((group) => group.title),
    ["Days"],
  );
  assert.equal(warn.mock.callCount(), 1);
});

test("volumes in another unit are not added to the balance", () => {
  const litre = {
    system: "http://unitsofmeasure.org",
    code: "L",
    display: "L",
  };
  const millilitre = {
    system: "http://unitsofmeasure.org",
    code: "mL",
    display: "mL",
  };
  const data = [
    {
      series: balance.series[0],
      points: [
        { time: local("2026-12-03T01:00:00"), value: 500, unit: millilitre },
        { time: local("2026-12-03T02:00:00"), value: 1, unit: litre },
        { time: local("2026-12-03T03:00:00"), value: 250 },
      ],
    },
  ] as unknown as PlotSeriesData[];
  const [bucket] = buildBalance(data, 24, millilitre);
  assert.equal(bucket.totalIn, 750);
});
