import assert from "node:assert/strict";
import { test } from "node:test";

import {
  bandSegments,
  dayBoundaries,
  formatValue,
  gapThreshold,
  labelledIndices,
  splitAtGaps,
  timeDomain,
  timeTicks,
  valueAxis,
} from "./plotAxis";
import type { PlotPoint } from "./plotData";
import { toBands } from "./referenceRange";

const HOUR = 60 * 60 * 1000;
const local = (iso: string) => new Date(iso).getTime();

test("the time axis runs from the window start to the end, with room", () => {
  const [lo, hi] = timeDomain({
    times: [1000 * HOUR],
    start: 990 * HOUR,
    end: 1010 * HOUR,
  });
  assert.ok(lo < 990 * HOUR && lo > 989 * HOUR);
  assert.ok(hi > 1010 * HOUR && hi < 1011 * HOUR);
});

test("a single reading without a window gets half a day either side", () => {
  const [lo, hi] = timeDomain({ times: [100 * HOUR], end: 100 * HOUR });
  assert.ok(lo <= 88 * HOUR && hi >= 112 * HOUR);
});

test("ticks fall on local hour and day boundaries", () => {
  const ticks = timeTicks(
    [local("2026-12-01T09:20:00"), local("2026-12-02T09:20:00")],
    6,
  );
  assert.ok(ticks.length >= 4 && ticks.length <= 6);
  for (const tick of ticks) {
    const date = new Date(tick);
    assert.equal(date.getMinutes(), 0);
    assert.equal(date.getHours() % 6, 0);
  }
  const days = timeTicks(
    [local("2026-11-01T00:00:00"), local("2026-11-06T00:00:00")],
    6,
  );
  assert.ok(days.every((tick) => new Date(tick).getHours() === 0));
});

test("day boundaries are the local midnights inside the axis", () => {
  const days = dayBoundaries([
    local("2026-12-01T10:00:00"),
    local("2026-12-03T10:00:00"),
  ]);
  assert.deepEqual(days, [
    local("2026-12-02T00:00:00"),
    local("2026-12-03T00:00:00"),
  ]);
});

test("the value axis holds the readings, the hint and the normal band", () => {
  const bands = toBands([
    { min: 50, max: 90, interpretation: { display: "Normal" } },
  ]);
  const { domain, ticks } = valueAxis({
    values: [112, 98],
    bands,
    hint: { min: 40, max: 100 },
  });
  assert.ok(domain[0] <= 40 && domain[1] >= 112);
  assert.equal(ticks[0], domain[0]);
  assert.equal(ticks.at(-1), domain[1]);

  const ph = valueAxis({ values: [7.31], bands: [] });
  assert.ok(ph.ticks.every((tick) => String(tick).length <= 5));
  assert.ok(ph.domain[0] < 7.31 && ph.domain[1] > 7.31);
});

test("lines break where readings are far apart", () => {
  const times = [0, 4, 8, 12, 60, 64].map((hours) => hours * HOUR);
  const threshold = gapThreshold(times);
  assert.equal(threshold, 24 * HOUR);
  const runs = splitAtGaps(
    times.map((time) => ({ time })),
    threshold,
  );
  assert.deepEqual(
    runs.map((run) => run.length),
    [4, 2],
  );
});

test("each run of readings with the same ranges gets its own band segment", () => {
  const reference = (max: number) => ({
    bands: toBands([{ min: 0, max, interpretation: { display: "Normal" } }]),
  });
  const point = (time: number, max?: number) =>
    ({
      time,
      value: 1,
      reference: max ? reference(max) : { bands: [] },
    }) as unknown as PlotPoint;
  const segments = bandSegments(
    [point(10, 5), point(20, 5), point(30, 6), point(40)],
    [0, 50],
  );
  assert.deepEqual(
    segments.map((segment) => [segment.from, segment.to, segment.bands[0].max]),
    [
      [0, 30, 5],
      [30, 40, 6],
    ],
  );
});

test("a few readings are all labelled; many only at the ends of their range", () => {
  assert.equal(labelledIndices([1, 2, 3]).size, 3);
  assert.deepEqual(
    [...labelledIndices([5, 9, 1, 4, 4, 4, 4, 4, 4, 6])].sort(),
    [1, 2, 9],
  );
});

test("values print at the chart precision", () => {
  assert.equal(formatValue(36.54, 1), "36.5");
  assert.equal(formatValue(7.3, 2), "7.30");
  assert.equal(formatValue(98.123456), "98.12");
});
