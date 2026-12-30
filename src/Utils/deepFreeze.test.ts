import assert from "node:assert/strict";
import { test } from "node:test";

import { deepFreeze } from "./utils";

test("deepFreeze freezes children of a shallow-frozen parent", () => {
  const child: { value?: number } = {};
  const obj = deepFreeze({ nested: Object.freeze({ child }) });
  assert.ok(Object.isFrozen(obj.nested.child));
  assert.throws(() => {
    child.value = 1;
  }, TypeError);
});

test("deepFreeze handles cycles", () => {
  const a: { self?: unknown; b: { a?: unknown } } = { b: {} };
  a.self = a;
  a.b.a = a;
  assert.equal(deepFreeze(a), a);
  assert.ok(Object.isFrozen(a));
  assert.ok(Object.isFrozen(a.b));
});
