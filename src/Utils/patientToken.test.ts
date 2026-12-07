import assert from "node:assert/strict";
import { test } from "node:test";

import { getPatientToken } from "./patientToken.ts";

const STORAGE_KEY = "care_patient_token";

function mockStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => {
        values.delete(key);
      },
    },
  });
  return values;
}

test("getPatientToken returns null when no token is stored", () => {
  const values = mockStorage();

  assert.equal(getPatientToken(STORAGE_KEY), null);
  assert.equal(values.has(STORAGE_KEY), false);
});

test("getPatientToken parses a stored token object", () => {
  const token = {
    token: "patient-access-token",
    phoneNumber: "+15555550100",
    createdAt: "2026-12-06T19:00:00.000Z",
  };
  mockStorage({ [STORAGE_KEY]: JSON.stringify(token) });

  assert.deepEqual(getPatientToken(STORAGE_KEY), token);
});

test("getPatientToken removes malformed JSON and returns null", () => {
  const values = mockStorage({ [STORAGE_KEY]: "{invalid-json" });

  assert.equal(getPatientToken(STORAGE_KEY), null);
  assert.equal(values.has(STORAGE_KEY), false);
});

test("getPatientToken removes non-object JSON values and returns null", () => {
  for (const raw of ["null", '"token"', "[]"]) {
    const values = mockStorage({ [STORAGE_KEY]: raw });

    assert.equal(getPatientToken(STORAGE_KEY), null);
    assert.equal(values.has(STORAGE_KEY), false);
  }
});
