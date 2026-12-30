import assert from "node:assert/strict";
import { test } from "node:test";

import { mergeDateGroups } from "./mergeDateGroups";

test("a page overlap preserves the selected record and new same-page duplicates", () => {
  const selected = { code: "A", details: { status: "active" } };
  const previous = {
    date: "Today",
    sortKey: "2026-01-02",
    records: [selected],
  };
  const changed = { code: "A", details: { status: "resolved" } };
  const incoming = {
    ...previous,
    sortKey: "2026-01-02T01:00:00Z",
    records: [structuredClone(selected), changed, structuredClone(changed)],
  };

  const [merged] = mergeDateGroups([previous], [incoming]);

  assert.deepEqual(merged.records, [selected, changed, changed]);
  assert.equal(merged.records[0], selected);
  assert.equal(merged.records[1], changed);
  assert.equal(merged.sortKey, previous.sortKey);
  assert.deepEqual(previous.records, [selected]);
});

test("records are compared only within a date and undated rows stay last", () => {
  const undated = { date: "No date", sortKey: "", records: [{ id: "A" }] };
  const older = { ...undated, date: "31 Dec, 2025", sortKey: "2025-12-31" };
  const newer = { ...undated, date: "01 Jan, 2026", sortKey: "2026-01-01" };

  const first = mergeDateGroups([], [undated, older]);
  assert.deepEqual(first, [older, undated]);
  const next = mergeDateGroups(first, [newer, structuredClone(undated)]);
  assert.deepEqual(next, [newer, older, undated]);
  assert.deepEqual(mergeDateGroups(next, []), next);
});
