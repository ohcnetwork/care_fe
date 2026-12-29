import assert from "node:assert/strict";
import { test } from "node:test";

test("REACT_CARE_URL_MAP keys match the browser origin however they're written", async () => {
  const location = { origin: "https://care.example.com" };
  Object.assign(globalThis, {
    window: {
      location,
      __CARE_RUNTIME_ENV__: {
        REACT_CARE_API_URL: "https://fallback.example.com",
        REACT_CARE_URL_MAP: JSON.stringify({
          "not a url": "https://broken-api.example.com",
          "https://Care.example.com:443/": "https://api.example.com",
        }),
      },
    },
  });

  const { default: careConfig } = await import("../care.config.ts");

  assert.equal(careConfig.apiUrl, "https://api.example.com");
});
