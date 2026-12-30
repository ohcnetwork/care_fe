import i18next from "i18next";
import assert from "node:assert/strict";
import { before, test } from "node:test";

import { removeConditionType } from "@/types/base/condition/condition";
import en from "../../../../public/locale/en.json" with { type: "json" };
import {
  getRangeSummary,
  InterpretationType,
  type NumericRange,
  qualifiedRangeSchema,
} from "./qualifiedRange";

before(async () => {
  await i18next.init({ lng: "en", resources: { en: { translation: en } } });
});

const interpretation = { display: "Normal" };

function rule(...ranges: NumericRange[]) {
  return [{ _interpretation_type: InterpretationType.ranges, ranges }];
}

test("observation range submission preserves clinical decimal strings and open bounds", () => {
  const ranges = [
    { interpretation, max: "-0.000001" },
    { interpretation, min: "0", max: "0.004" },
    { interpretation, min: "0.004001", max: "0.004900" },
    { interpretation, min: "1E+13", max: "10000000000000.1234560" },
    { interpretation, min: "99999999999999.999999" },
  ];

  const parsed = qualifiedRangeSchema.parse(rule(...ranges));
  assert.deepEqual(removeConditionType(parsed)[0].ranges, ranges);
});

test("range ordering uses all digits even when the bounds round to the same JS number", () => {
  const min = "12345678901234.000002";
  const max = "12345678901234.000001";
  const result = qualifiedRangeSchema.safeParse(
    rule({ interpretation, min, max }),
  );
  assert.equal(result.success, false);
  assert.deepEqual(result.error.issues[0].path, [0, "ranges", 0, "max"]);
});

test("invalid and out-of-precision bounds cause field errors", () => {
  for (const min of [
    "",
    "-",
    "NaN",
    "Infinity",
    "0x10",
    "0.0000001",
    "1e-7",
    "1e-9999999999999999",
    "100000000000000",
  ]) {
    const result = qualifiedRangeSchema.safeParse(
      rule({ interpretation, min, max: "1" }),
    );
    assert.equal(result.success, false, min);
    assert.deepEqual(result.error.issues[0].path, [0, "ranges", 0, "min"], min);
  }
});

test("one-sided summaries display the same precision as two-sided ranges", () => {
  assert.match(
    getRangeSummary({ interpretation, min: "0.004001" }),
    /0\.004001/,
  );
  assert.match(
    getRangeSummary({ interpretation, max: "0.004900" }),
    /0\.004900/,
  );
  assert.equal(
    getRangeSummary({ interpretation, min: "0.004001", max: "0.004900" }),
    "Normal when value is between 0.004001 and 0.004900",
  );
});
