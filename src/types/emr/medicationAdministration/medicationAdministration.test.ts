import assert from "node:assert/strict";
import { test } from "node:test";

import {
  latestGivenAdministration,
  type MedicationAdministrationStatus,
} from "@/types/emr/medicationAdministration/medicationAdministration";

const hoursAgo = (hours: number) =>
  new Date(Date.UTC(2026, 10, 23, 12) - hours * 3_600_000).toISOString();

const record = (status: MedicationAdministrationStatus, hours: number) => ({
  status,
  occurrence_period_start: hoursAgo(hours),
});

test("the last dose given is the newest record of a dose the patient received", () => {
  const given = record("completed", 7);

  assert.equal(
    latestGivenAdministration([record("completed", 12), given]),
    given,
  );
  assert.equal(
    latestGivenAdministration([given, record("in_progress", 1)])?.status,
    "in_progress",
  );
});

test("a later refused, voided or cancelled record does not replace the last dose given", () => {
  const given = record("completed", 7);

  for (const status of ["not_done", "entered_in_error", "cancelled"] as const) {
    assert.equal(
      latestGivenAdministration([given, record(status, 1)]),
      given,
      status,
    );
  }
});

test("a medicine with only voided records has no last dose given", () => {
  assert.equal(
    latestGivenAdministration([record("entered_in_error", 4)]),
    undefined,
  );
  assert.equal(latestGivenAdministration([]), undefined);
});
