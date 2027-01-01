import assert from "node:assert/strict";
import { test } from "node:test";

import { envSchema } from "./validate-env.ts";

const origin = "https://care.example.com";
const fallback = "https://fallback.example.com";
const api = "https://api.example.com";
const otherApi = "https://other-api.example.com";

let loads = 0;

// care.config.ts resolves the URL once, so each map needs a fresh import.
async function resolveApiUrl(entries: [string, string][]) {
  Object.assign(globalThis, {
    window: {
      location: { origin },
      __CARE_RUNTIME_ENV__: {
        REACT_CARE_API_URL: fallback,
        REACT_CARE_URL_MAP: JSON.stringify(Object.fromEntries(entries)),
      },
    },
  });

  const { default: careConfig } = await import(`../care.config.ts?${++loads}`);

  return careConfig.apiUrl;
}

const isValid = (entries: [string, string][]) =>
  envSchema.shape.REACT_CARE_URL_MAP.safeParse(
    JSON.stringify(Object.fromEntries(entries)),
  ).success;

test("REACT_CARE_URL_MAP keys match the browser origin however they're written", async () => {
  const apiUrl = await resolveApiUrl([
    ["not a url", "https://broken-api.example.com"],
    ["https://Care.example.com:443/", api],
  ]);

  assert.equal(apiUrl, api);
});

test("a key with a path doesn't stand for its origin", async () => {
  const entries: [string, string][] = [
    [`${origin}/ward-a`, api],
    [`${origin}/ward-b`, otherApi],
  ];

  for (const map of [entries, [...entries].reverse()]) {
    assert.equal(await resolveApiUrl(map), fallback);
    assert.ok(isValid(map));
  }
});

test("keys for one origin with different backends are rejected", async () => {
  const entries: [string, string][] = [
    [`${origin}/`, api],
    [`${origin}:443`, otherApi],
  ];

  for (const map of [entries, [...entries].reverse()]) {
    assert.equal(await resolveApiUrl(map), fallback);
    assert.ok(!isValid(map));
  }
});

test("keys for one origin with the same backend are accepted", async () => {
  const entries: [string, string][] = [
    [`${origin}/`, api],
    [`${origin}:443`, api],
  ];

  assert.equal(await resolveApiUrl(entries), api);
  assert.ok(isValid(entries));
});

test("an exact origin is picked over another spelling of it", async () => {
  const entries: [string, string][] = [
    [`${origin}/`, otherApi],
    [origin, api],
  ];

  for (const map of [entries, [...entries].reverse()]) {
    assert.equal(await resolveApiUrl(map), api);
    assert.ok(!isValid(map));
  }
});
