import { createStore } from "jotai";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  initializeResponses,
  responsesAtom,
} from "@/components/QuestionnaireV2/form/engine/store";

import type { QuestionnaireResponse } from "@/types/questionnaire/form";
import type { Question } from "@/types/questionnaire/question";
import type { QuestionnaireRead } from "@/types/questionnaire/questionnaire";

import type { FillFormEntry } from "./formSession";
import { serializeResponseValues } from "./submit/serializeValues";
import { applySetResponse, listFormsSummary } from "./useFillActions";

const code = (value: string) => ({
  code: value,
  system: "http://snomed.info/sct",
  display: `Display ${value}`,
});
const mg = { code: "mg", system: "http://unitsofmeasure.org", display: "mg" };
const kg = { code: "kg", system: "http://unitsofmeasure.org", display: "kg" };

const questions: Question[] = [
  {
    id: "fixed",
    link_id: "fixed",
    text: "Fixed",
    type: "choice",
    answer_option: [
      { value: "a", display: "Alpha", code: code("a") },
      { value: "b" },
    ],
  },
  {
    id: "vs",
    link_id: "vs",
    text: "Value set",
    type: "choice",
    answer_value_set: { slug: "system-condition-code" },
  },
  {
    id: "vs_multi",
    link_id: "vs_multi",
    text: "Value set, repeats",
    type: "choice",
    repeats: true,
    answer_value_set: { slug: "system-condition-code" },
  },
  {
    id: "qty_free",
    link_id: "qty_free",
    text: "Dose, no default unit",
    type: "quantity",
  },
  {
    id: "qty",
    link_id: "qty",
    text: "Dose",
    type: "quantity",
    unit: mg,
    answer_value_set: { slug: "system-ucum-units" },
  },
  {
    id: "vitals",
    link_id: "vitals",
    text: "Vitals",
    description: "Taken at triage",
    type: "group",
    questions: [
      { id: "pulse", link_id: "pulse", text: "Pulse", type: "integer" },
    ],
  },
  {
    id: "meds",
    link_id: "meds",
    text: "Medications",
    type: "group",
    repeats: true,
    questions: [{ id: "med", link_id: "med", text: "Name", type: "string" }],
  },
  {
    id: "visits",
    link_id: "visits",
    text: "Visits",
    type: "group",
    repeats: true,
    questions: [
      {
        id: "findings",
        link_id: "findings",
        text: "Findings",
        type: "group",
        repeats: true,
        structured_type: "acme.findings",
        questions: [
          {
            id: "finding",
            link_id: "finding",
            text: "Finding",
            type: "string",
          },
          {
            id: "detail",
            link_id: "detail",
            text: "Detail",
            type: "group",
            questions: [
              {
                id: "detail_text",
                link_id: "detail_text",
                text: "Text",
                type: "string",
              },
            ],
          },
        ],
      },
    ],
  },
];

function setup() {
  const store = createStore();
  store.set(responsesAtom, initializeResponses(questions));
  const forms = [
    {
      key: "form",
      isPrimary: true,
      questionnaire: {
        title: "Test",
        subject_type: "encounter",
        questions,
      } as unknown as QuestionnaireRead,
    },
  ] satisfies FillFormEntry[];
  const getStore = () => store;
  const set = (input: Parameters<typeof applySetResponse>[0]) =>
    applySetResponse(input, forms, getStore, {
      subject: {
        type: "encounter",
        patientId: "p",
        encounterId: "e",
        facilityId: "f",
      },
      isFrozen: () => false,
    });
  const list = () => {
    const result = listFormsSummary(forms, getStore);
    assert.ok(result.ok);
    return (
      result.data as {
        questions: Record<string, unknown>[];
        groups: (Record<string, unknown> & { row_path?: number[] })[];
      }[]
    )[0];
  };
  const responses = () => store.get(responsesAtom);
  return { set, list, responses };
}

type SetInput = Parameters<typeof applySetResponse>[0];

const rowsOf = (response: QuestionnaireResponse | undefined) =>
  response?.sub_results ?? [];
const inRow = (row: QuestionnaireResponse[], id: string) =>
  row.find((r) => r.question_id === id);

test("forms.list describes options, value sets and units", () => {
  const { questions: listed } = setup().list();
  const byId = (id: string) => listed.find((q) => q.link_id === id)!;
  assert.deepEqual(byId("fixed").options, ["a", "b"]);
  assert.deepEqual(byId("fixed").option_details, [
    { value: "a", display: "Alpha", code: code("a") },
    { value: "b" },
  ]);
  assert.deepEqual(byId("vs").answer_value_set, {
    slug: "system-condition-code",
  });
  assert.equal(byId("vs").options, undefined);
  assert.deepEqual(byId("qty").unit, mg);
  assert.deepEqual(byId("qty").answer_value_set, { slug: "system-ucum-units" });
  // Groups stay out of the answerable list.
  assert.ok(!listed.some((q) => q.type === "group"));
});

test("forms.list lists plain, repeating, nested and plugin-registered groups", async () => {
  const { list, set } = setup();
  const groups = () =>
    Object.fromEntries(
      list().groups.map((g) => [
        `${g.link_id}${JSON.stringify(g.row_path ?? [])}`,
        g,
      ]),
    );
  let g = groups();
  assert.deepEqual(g["vitals[]"], {
    link_id: "vitals",
    text: "Vitals",
    type: "group",
    description: "Taken at triage",
    required: false,
    answered: false,
    enabled: true,
    ancestors_enabled: true,
  });
  assert.equal(g["meds[]"].repeats, true);
  assert.equal(g["meds[]"].row_count, 0);
  // Nested in an empty repeating group: listed once at row 0.
  assert.equal(g["findings[0]"].structured_type, "acme.findings");
  assert.equal(g["findings[0]"].row_count, 0);
  assert.equal(g["detail[0,0]"].repeats, undefined);
  assert.equal(g["meds[]"].answered, false);

  assert.deepEqual(
    await set({ link_id: "med", row_path: [0], values: ["Aspirin"] }),
    { ok: true },
  );
  assert.deepEqual(
    await set({ link_id: "med", row_path: [1], values: ["Ibuprofen"] }),
    { ok: true },
  );
  g = groups();
  assert.equal(g["meds[]"].row_count, 2);
  assert.equal(g["meds[]"].answered, true);
  assert.equal(g["vitals[]"].answered, false);
});

test("response.set stores value-set codes like ValueSetSelect", async () => {
  const { set, responses } = setup();
  assert.deepEqual(await set({ link_id: "vs", values: [code("1")] }), {
    ok: true,
  });
  assert.deepEqual(responses().vs.values, [
    { type: "string", value: "Display 1", coding: code("1") },
  ]);

  assert.deepEqual(
    await set({ link_id: "vs_multi", values: [code("1"), code("2")] }),
    { ok: true },
  );
  assert.deepEqual(
    responses().vs_multi.values.map((v) => v.coding),
    [code("1"), code("2")],
  );

  const single = await set({ link_id: "vs", values: [code("1"), code("2")] });
  assert.equal(single.ok, false);
  for (const bad of [
    { ...code("1"), code: "" },
    { ...code("1"), system: " " },
    { code: "1", system: "s" },
  ]) {
    const result = await set({ link_id: "vs", values: [bad] });
    assert.ok(
      !result.ok && /\{ code, system, display \}/.test(result.error),
      JSON.stringify(result),
    );
  }
  const text = await set({ link_id: "vs", values: ["Fever"] });
  assert.ok(
    !text.ok && /requires a coded value from a value set/.test(text.error),
  );
  // Fixed options still refuse objects.
  const fixed = await set({ link_id: "fixed", values: [code("a")] });
  assert.ok(!fixed.ok && /expects plain values/.test(fixed.error));
  assert.deepEqual(responses().vs.values[0].coding, code("1"));
});

test("a quantity sent with only a coding keeps its number on submit", async () => {
  const { set, responses } = setup();
  assert.deepEqual(
    await set({ link_id: "qty_free", values: [{ value: 5, coding: kg }] }),
    { ok: true },
  );
  assert.deepEqual(responses().qty_free.values, [
    { type: "quantity", value: 5, unit: kg, coding: kg },
  ]);
  assert.deepEqual(serializeResponseValues(responses().qty_free.values), [
    { value: "5", unit: kg, coding: kg },
  ]);
});

test("response.set stores quantities like QuantityInput", async () => {
  const { set, responses } = setup();
  assert.deepEqual(await set({ link_id: "qty", values: [{ value: 5 }] }), {
    ok: true,
  });
  assert.deepEqual(responses().qty.values, [
    { type: "quantity", value: 5, unit: mg, coding: mg },
  ]);

  assert.deepEqual(
    await set({ link_id: "qty", values: [{ value: 2.5, unit: kg }] }),
    { ok: true },
  );
  assert.deepEqual(responses().qty.values, [
    { type: "quantity", value: 2.5, unit: kg, coding: kg },
  ]);

  for (const bad of [
    { value: "5" },
    { unit: kg },
    5,
    "5 mg",
    { value: 5, unit: { ...kg, code: "" } },
  ] as SetInput["values"]) {
    const result = await set({ link_id: "qty", values: [bad] });
    assert.ok(
      !result.ok && /expects quantity objects/.test(result.error),
      JSON.stringify(result),
    );
  }
  assert.equal(
    (await set({ link_id: "qty", values: [{ value: 1 }, { value: 2 }] })).ok,
    false,
  );
  const mismatch = await set({
    link_id: "qty",
    values: [{ value: 1, unit: mg, coding: kg }],
  });
  assert.ok(!mismatch.ok && /must be the same code/.test(mismatch.error));
  assert.equal(responses().qty.values[0].value, 2.5);

  // A coding alone wins over the question's default unit.
  assert.deepEqual(
    await set({ link_id: "qty", values: [{ value: 3, coding: kg }] }),
    { ok: true },
  );
  assert.deepEqual(responses().qty.values, [
    { type: "quantity", value: 3, unit: kg, coding: kg },
  ]);
});

test("response.set adds rows, including plugin-registered nested groups", async () => {
  const { set, responses, list } = setup();
  assert.deepEqual(
    await set({ link_id: "finding", row_path: [0, 0], values: ["Rash"] }),
    { ok: true },
  );
  assert.deepEqual(
    await set({
      link_id: "detail_text",
      row_path: [0, 1],
      values: ["Left arm"],
    }),
    { ok: true },
  );
  assert.deepEqual(
    await set({ link_id: "finding", row_path: [1, 0], values: ["Cough"] }),
    { ok: true },
  );

  const visits = rowsOf(responses().visits);
  assert.equal(visits.length, 2);
  const findings = rowsOf(inRow(visits[0], "findings"));
  assert.equal(findings.length, 2);
  assert.equal(inRow(findings[0], "finding")?.values[0].value, "Rash");
  assert.equal(inRow(findings[1], "detail_text")?.values[0].value, "Left arm");
  assert.equal(
    inRow(rowsOf(inRow(visits[1], "findings"))[0], "finding")?.values[0].value,
    "Cough",
  );

  const listed = list().groups;
  // Answered propagates up through the plugin group to the outer row's group.
  assert.equal(
    listed.find((group) => group.link_id === "visits")?.answered,
    true,
  );
  assert.equal(
    listed.find(
      (group) => group.link_id === "detail" && group.row_path?.[0] === 1,
    )?.answered,
    false,
  );
  const g = listed.filter((group) => group.link_id === "findings");
  assert.deepEqual(
    g.map((group) => [group.row_path, group.row_count]),
    [
      [[0], 2],
      [[1], 1],
    ],
  );

  const gap = await set({
    link_id: "finding",
    row_path: [0, 3],
    values: ["x"],
  });
  assert.ok(
    !gap.ok && /has 2 rows and index 2 starts a new one/.test(gap.error),
  );
  const deep = await set({
    link_id: "finding",
    row_path: [0, 0, 0],
    values: ["x"],
  });
  assert.equal(deep.ok, false);
  assert.equal(rowsOf(inRow(visits[0], "findings")).length, 2);
});
