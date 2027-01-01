import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCareApp } from "../src/Utils/careApps.ts";

const entry = "ohcnetwork/care_scribe_fe";

test("keeps the scheme of a remoteEntry URL", () => {
  for (const url of [
    "https://plugs.example.com/assets/remoteEntry.js",
    "http://10.0.0.5:4173/assets/remoteEntry.js",
    "http://localhost:4173/assets/remoteEntry.js",
  ]) {
    assert.equal(parseCareApp(`${entry}@${url}`).url, url);
  }
});

test("adds a scheme to a remoteEntry URL without one", () => {
  assert.equal(
    parseCareApp(`${entry}@plugs.example.com/remoteEntry.js`).url,
    "https://plugs.example.com/remoteEntry.js",
  );
  assert.equal(
    parseCareApp(`${entry}@localhost:4173/remoteEntry.js`).url,
    "http://localhost:4173/remoteEntry.js",
  );
  assert.equal(
    parseCareApp(entry).url,
    "https://ohcnetwork.github.io/care_scribe_fe",
  );
});
