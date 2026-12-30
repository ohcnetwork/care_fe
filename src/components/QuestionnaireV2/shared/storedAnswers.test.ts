import assert from "node:assert/strict";
import { test } from "node:test";

import { indexStoredAnswers } from "./storedAnswers";

test("saved response views keep the first match and preserve the original answers for plugins", () => {
  const first = { question_id: "a", values: [] };
  const second = { question_id: "a", note: "later" };
  const answers = [first, second];
  const index = indexStoredAnswers(answers);

  assert.equal(index.byId.get("a"), first);
  assert.equal(index.byId.has("missing"), false);
  assert.equal(index.all, answers);
  assert.deepEqual(index.all, [first, second]);
});

test("the same question in separate repeating rows has independent answers", () => {
  const rows = [
    [{ question_id: "x", note: "one" }],
    [],
    [{ question_id: "x", note: "three" }],
  ];
  const group = { question_id: "group", sub_results: rows };
  const answers = indexStoredAnswers([group]);
  const indexes = answers.byId
    .get("group")
    ?.sub_results.map(indexStoredAnswers);

  assert.equal(answers.byId.has("x"), false);
  assert.deepEqual(
    indexes?.map((row) => row.byId.get("x")?.note),
    ["one", undefined, "three"],
  );
});
