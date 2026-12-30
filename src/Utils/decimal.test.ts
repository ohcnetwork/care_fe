import assert from "node:assert/strict";
import { test } from "node:test";

import Decimal from "decimal.js";

import { isValidDecimal } from "@/Utils/decimal";

test("absent and incomplete monetary fields are invalid", () => {
  for (const value of [null, undefined, "", "-", ".", "-.", "not a number"]) {
    assert.equal(isValidDecimal(value), false, String(value));
  }
});

test("zero and finite monetary values are valid", () => {
  for (const value of [0, "0", -2, "0.25", new Decimal("1.35")]) {
    assert.equal(isValidDecimal(value), true, String(value));
  }
});

test("non-finite monetary values are invalid", () => {
  for (const value of [
    NaN,
    Infinity,
    -Infinity,
    "NaN",
    new Decimal(Infinity),
  ]) {
    assert.equal(isValidDecimal(value), false, String(value));
  }
});
