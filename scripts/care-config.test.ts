import assert from "node:assert/strict";
import { test } from "node:test";

import { envSchema } from "./validate-env.ts";

test("care.config.ts reads REACT_ALLOWED_ENCOUNTER_CLASSES as validate-env.ts checks it", async () => {
  const value = "imp, amb";

  // validate-env.ts trims each entry, so it accepts spaces after the commas.
  const checked =
    envSchema.shape.REACT_ALLOWED_ENCOUNTER_CLASSES.safeParse(value);
  assert.ok(checked.success);

  // care.config.ts reads runtime-env.js settings from window.
  Object.assign(globalThis, {
    window: {
      __CARE_RUNTIME_ENV__: { REACT_ALLOWED_ENCOUNTER_CLASSES: value },
      location: { origin: "http://localhost:4000" },
    },
  });
  const { default: careConfig } = await import("../care.config.ts");

  assert.deepEqual(careConfig.encounterClasses, checked.data);
  assert.deepEqual(careConfig.encounterClasses, ["imp", "amb"]);
});
