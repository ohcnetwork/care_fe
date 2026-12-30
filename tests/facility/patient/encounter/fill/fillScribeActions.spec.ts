import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page, test } from "tests/test";

// There is no host UI for invoking a federated Scribe action. This browser
// integration harness mounts the real hook and questionnaire renderer, with
// fixture clinical API responses. Preview builds intentionally do not expose
// their source modules, so playwright.config.ts runs this spec in the
// `vite-modules` project against a Vite dev server. The harness answers every
// API call itself, so it needs no signed-in user.

const harnessFilename = `fillActionHarness-${crypto.randomUUID()}.tsx`;
const clinicalTypes = ["diagnosis", "symptom", "allergy_intolerance"] as const;

const harnessSource = `
import React, { useCallback, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { useStore } from "jotai";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { QuestionnaireFormProvider } from "@/components/QuestionnaireV2/form/FormContext";
import { QuestionBlock } from "@/components/QuestionnaireV2/form/QuestionBlock";
import { useFillActions } from "@/components/QuestionnaireV2/fill/useFillActions";
import { collectStructuredErrors } from "@/components/QuestionnaireV2/fill/submit/validateStructured";
import { responsesAtom, structuredRenderFailedAtom } from "@/components/QuestionnaireV2/form/engine/store";
import { AuthUserContext } from "@/hooks/useAuthUser";
import { setRouter } from "@/lib/router/routerRef";

await i18n.use(initReactI18next).init({
  lng: "en", fallbackLng: "en",
  resources: { en: { translation: await (await fetch("/locale/en.json")).json() } },
});
const subject = { type: "encounter", patientId: "scribe-patient", encounterId: "scribe-encounter", facilityId: "scribe-facility" };
const questions = [
  { id: "date", link_id: "date", text: "Date", type: "date" },
  { id: "dateTime", link_id: "dateTime", text: "Date and time", type: "dateTime" },
  { id: "time", link_id: "time", text: "Time", type: "time" },
  { id: "diagnosis", link_id: "diagnosis", text: "Diagnoses", type: "structured", structured_type: "diagnosis" },
  { id: "symptom", link_id: "symptom", text: "Symptoms", type: "structured", structured_type: "symptom" },
  { id: "allergy_intolerance", link_id: "allergy_intolerance", text: "Allergies", type: "structured", structured_type: "allergy_intolerance" },
  { id: "medication_request", link_id: "medication_request", text: "Medications", type: "structured", structured_type: "medication_request" },
];
const user = { id: "scribe-user", username: "scribe-user", first_name: "Scribe", last_name: "User" };
const questionnaire = { id: "scribe", slug: "scribe", title: "Scribe integration", version: "1", status: "active", subject_type: "encounter", questions };
const forms = [{ key: "scribe", isPrimary: true, questionnaire }];
function Form() {
  const store = useStore();
  const getStore = useCallback(() => store, [store]);
  const actions = useFillActions({ subject, forms, getStore });
  useEffect(() => {
    window.fillActionHarness = {
      invoke: (input) => actions.invoke("questionnaire.response.set", input),
      list: () => actions.invoke("questionnaire.forms.list", {}),
      responses: () => store.get(responsesAtom),
      submitErrors: () => collectStructuredErrors(questionnaire, store.get(responsesAtom), subject, store.get(structuredRenderFailedAtom), i18n.t),
    };
  }, [actions.invoke, store]);
  return <main>{questions.map((question, index) => <QuestionBlock key={question.id} question={question} index={index} siblingCount={questions.length} parentId={null} depth={0} />)}</main>;
}
// Pickers read the current page through the app router, as in the app.
const router = createRouter({
  routeTree: createRootRoute({ component: Form }),
  history: createMemoryHistory({ initialEntries: ["/"] }),
});
setRouter(router);
createRoot(document.getElementById("root")).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AuthUserContext.Provider value={{ user }}>
      <QuestionnaireFormProvider questionnaire={questionnaire} subject={subject} mode="fill"><RouterProvider router={router} /></QuestionnaireFormProvider>
    </AuthUserContext.Provider>
  </QueryClientProvider>
);
`;

interface HarnessWindow extends Window {
  fillActionHarness: {
    invoke: (input: {
      link_id: string;
      values: unknown[];
    }) => Promise<{ ok: boolean; error?: string }>;
    list: () => Promise<{
      ok: boolean;
      data: {
        questions: {
          link_id: string;
          structured_type?: string;
          values?: unknown[];
        }[];
      }[];
    }>;
    responses: () => Record<
      string,
      { values: { type: string; value: unknown }[] }
    >;
    submitErrors: () => { question_id: string; field_key?: string }[];
  };
}

function existingClinicalRow(type: string) {
  return {
    id: `existing-${type}`,
    code: {
      code: `existing-${type}`,
      // Legacy records can render even when they no longer pass the schema
      // for incoming rows. Appending must not revalidate this record.
      system: "",
      display: `Existing ${type}`,
    },
    clinical_status: "active",
    verification_status: "confirmed",
    severity: "moderate",
    criticality: "low",
    category:
      type === "allergy_intolerance"
        ? "food"
        : type === "diagnosis"
          ? "encounter_diagnosis"
          : "problem_list_item",
    encounter: "scribe-encounter",
    created_date: "2026-09-08T00:00:00Z",
  };
}

async function setAnswer(page: Page, linkId: string, values: unknown[]) {
  return page.evaluate(
    (input) => (window as HarnessWindow).fillActionHarness.invoke(input),
    { link_id: linkId, values },
  );
}

const tablet = { code: "{tbl}", system: "test", display: "Tablet" };

function medicationRow(
  instruction: Record<string, unknown> = {},
  row: Record<string, unknown> = {},
) {
  return {
    medication: { code: "scribe-med", system: "test", display: "Scribe med" },
    status: "active",
    intent: "order",
    category: "outpatient",
    priority: "routine",
    do_not_perform: false,
    authored_on: "2026-09-08T00:00:00Z",
    requester: { id: "scribe-user", username: "scribe-user" },
    dosage_instruction: [{ as_needed_boolean: false, ...instruction }],
    ...row,
  };
}

async function getSubmitErrorFields(page: Page) {
  return page.evaluate(() =>
    (window as HarnessWindow).fillActionHarness
      .submitErrors()
      .filter((error) => error.question_id === "medication_request")
      .map((error) => error.field_key),
  );
}

async function getClinicalRows(page: Page, linkId: string) {
  return page.evaluate(
    (key) =>
      (window as HarnessWindow).fillActionHarness.responses()[key].values[0]
        .value as unknown[],
    linkId,
  );
}

test.beforeEach(async ({ page, request }, testInfo) => {
  // Runs in the `vite-modules` project. Fail, not skip, if the server does not
  // serve source modules, so a misconfigured run cannot pass silently.
  const source = await request.get("/src/lib/actions/index.ts");
  expect(
    source.headers()["content-type"],
    "this spec needs the Vite dev server (the vite-modules project)",
  ).toContain("javascript");
  const fixturePath = testInfo.outputPath(harnessFilename);
  await mkdir(path.dirname(fixturePath), { recursive: true });
  await writeFile(fixturePath, harnessSource);
  const modulePath = `/${path.relative(process.cwd(), fixturePath)}`;
  await page.route("**/api/v1/**", (route) => {
    const type = clinicalTypes.find((candidate) =>
      new URL(route.request().url()).pathname.includes(`/${candidate}/`),
    );
    return route.fulfill({
      json: type
        ? { count: 1, results: [existingClinicalRow(type)] }
        : { count: 0, results: [] },
    });
  });
  await page.route("**/__fill_action_harness", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<html><body><div id="root"></div><script type="module">
        import RefreshRuntime from "/@react-refresh";
        RefreshRuntime.injectIntoGlobalHook(window);
        window.$RefreshReg$ = () => {};
        window.$RefreshSig$ = () => (type) => type;
        window.__vite_plugin_react_preamble_installed__ = true;
        await import(${JSON.stringify(modulePath)});
      </script></body></html>`,
    }),
  );
  await page.goto("/__fill_action_harness");
  // The first load on a cold dev server pre-bundles dependencies and compiles
  // the questionnaire module graph on demand, which takes longer than the
  // default expect timeout on CI runners. Later loads are fast.
  await expect(page.locator('[data-question-id="time"] input')).toBeVisible({
    timeout: 45_000,
  });
  await expect
    .poll(() =>
      page.evaluate(() => !!(window as HarnessWindow).fillActionHarness),
    )
    .toBe(true);
  for (const type of clinicalTypes) {
    await expect(
      page
        .locator(`[data-question-id="${type}"]`)
        .getByRole("table")
        .getByText(`Existing ${type}`, { exact: true }),
    ).toBeVisible();
  }
});

test.afterEach(async ({ page }, testInfo) => {
  await page.close();
  await rm(testInfo.outputPath(harnessFilename), { force: true });
});

for (const timezoneId of ["America/Los_Angeles", "Asia/Kolkata"]) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId });

    test("Scribe date, datetime and time answers render in their own input formats", async ({
      page,
    }) => {
      await test.step("Set a calendar date, a local datetime and a clock time", async () => {
        expect(await setAnswer(page, "date", ["2026-09-08"])).toEqual({
          ok: true,
        });
        expect(await setAnswer(page, "dateTime", ["2026-09-08T14:35"])).toEqual(
          { ok: true },
        );
        expect(await setAnswer(page, "time", ["09:12:30"])).toEqual({
          ok: true,
        });
        await expect(page.locator('[data-question-id="date"]')).toContainText(
          "September 8th, 2026",
        );
        await expect(
          page.locator('[data-question-id="dateTime"] input[type="time"]'),
        ).toHaveValue("14:35");
        await expect(
          page.locator('[data-question-id="time"] input'),
        ).toHaveValue("09:12:30");
      });

      await test.step("Reject mixed formats without replacing the displayed answers", async () => {
        expect((await setAnswer(page, "date", ["2026-09-08T14:35"])).ok).toBe(
          false,
        );
        expect((await setAnswer(page, "dateTime", ["2026-09-08"])).ok).toBe(
          false,
        );
        expect((await setAnswer(page, "time", ["2026-09-08T14:35"])).ok).toBe(
          false,
        );
        expect((await setAnswer(page, "date", ["2026-02-30"])).ok).toBe(false);
        await expect(page.locator('[data-question-id="date"]')).toContainText(
          "September 8th, 2026",
        );
        await expect(
          page.locator('[data-question-id="dateTime"] input[type="time"]'),
        ).toHaveValue("14:35");
        await expect(
          page.locator('[data-question-id="time"] input'),
        ).toHaveValue("09:12:30");
      });

      await test.step("Display an explicit datetime offset in the clinician's timezone", async () => {
        expect(
          await setAnswer(page, "dateTime", ["2026-09-08T14:35:00+05:30"]),
        ).toEqual({ ok: true });
        await expect(
          page.locator('[data-question-id="dateTime"] input[type="time"]'),
        ).toHaveValue(timezoneId === "Asia/Kolkata" ? "14:35" : "02:05");
      });
    });
  });
}

const { dosage_instruction: _omitted, ...nameOnlyRow } = medicationRow();

const incompleteRows: Record<string, Record<string, unknown>> = {
  "only a name": nameOnlyRow,
  "an empty dosage list": medicationRow({}, { dosage_instruction: [] }),
  "no dose, frequency or duration": medicationRow({
    additional_instruction: [],
    timing: {},
  }),
  "an empty dose": medicationRow({ dose_and_rate: {} }),
  "an empty dose quantity": medicationRow({
    dose_and_rate: { type: "ordered", dose_quantity: {} },
  }),
  "an empty dose range": medicationRow({
    dose_and_rate: { type: "calculated", dose_range: { low: {}, high: {} } },
  }),
};

for (const [name, row] of Object.entries(incompleteRows)) {
  test(`Scribe medication with ${name} is filled for the prescriber to complete`, async ({
    page,
  }) => {
    // Only the narrow layout has the collapsed card that formats the dose.
    await page.setViewportSize({ width: 390, height: 900 });
    const block = page.locator('[data-question-id="medication_request"]');

    await test.step("Fill the medication and render its collapsed card", async () => {
      expect(await setAnswer(page, "medication_request", [row])).toEqual({
        ok: true,
      });
      await expect(
        block.getByText("Scribe med", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Open the card to an editable dose", async () => {
      await block.getByText("Scribe med", { exact: true }).click();
      await expect(
        block.getByPlaceholder("Enter a number").first(),
      ).toBeEditable();
      await expect(block.getByText("This field is required")).toHaveCount(0);
    });

    await test.step("Block submission until dose and frequency are complete", async () => {
      expect(await getSubmitErrorFields(page)).toEqual([
        "dosage_instruction[0].dose",
        "dosage_instruction[0].frequency",
      ]);
      expect(
        await setAnswer(page, "medication_request", [
          medicationRow({
            text: "1-0-1",
            dose_and_rate: {
              type: "ordered",
              dose_quantity: { value: "1", unit: tablet },
            },
          }),
        ]),
      ).toEqual({ ok: true });
      expect(await getSubmitErrorFields(page)).toEqual([]);
    });
  });
}

test("Scribe medication with an invalid dose is rejected without replacing the answer", async ({
  page,
}) => {
  const quantity = { value: "1", unit: tablet };
  const invalidDoses: Record<string, unknown> = {
    "quantity without a value": { dose_quantity: { unit: tablet } },
    "quantity without a unit": { dose_quantity: { value: "1" } },
    "zero quantity": { dose_quantity: { value: "0", unit: tablet } },
    "text quantity": { dose_quantity: "500 mg" },
    "quantity with only an unknown field": { dose_quantity: { amount: "1" } },
    "range without a low": { dose_range: { high: quantity } },
    "range holding a single quantity": { dose_range: quantity },
    "quantity and range together": {
      dose_quantity: quantity,
      dose_range: { low: quantity, high: quantity },
    },
    "misplaced value": quantity,
  };

  expect(
    await setAnswer(page, "medication_request", [
      medicationRow({ dose_and_rate: { dose_quantity: quantity } }),
    ]),
  ).toEqual({ ok: true });
  const before = await getClinicalRows(page, "medication_request");

  for (const [name, dose] of Object.entries(invalidDoses)) {
    await test.step(`Reject a ${name}`, async () => {
      expect(
        (
          await setAnswer(page, "medication_request", [
            medicationRow({ dose_and_rate: dose }),
          ])
        ).ok,
      ).toBe(false);
      expect(await getClinicalRows(page, "medication_request")).toEqual(before);
    });
  }

  await test.step("Reject a partial dose on a record entered in error", async () => {
    expect(
      (
        await setAnswer(page, "medication_request", [
          medicationRow(
            { dose_and_rate: { dose_quantity: { unit: tablet } } },
            { status: "entered_in_error" },
          ),
        ])
      ).ok,
    ).toBe(false);
    expect(await getClinicalRows(page, "medication_request")).toEqual(before);
  });
});

for (const type of clinicalTypes) {
  test(`Scribe ${type} rows append and update without replacing other answers`, async ({
    page,
  }) => {
    const label = `Scribe ${type}`;
    const row = {
      code: { code: `scribe-${type}`, system: "test", display: label },
      clinical_status: "active",
      verification_status: "confirmed",
      severity: "moderate",
      criticality: "low",
      category:
        type === "allergy_intolerance"
          ? "food"
          : type === "diagnosis"
            ? "encounter_diagnosis"
            : "problem_list_item",
      onset: { onset_datetime: "2026-09-08" },
      note: "Captured by Scribe",
    };
    const other = {
      ...row,
      code: {
        ...row.code,
        code: `another-${type}`,
        display: `Another ${type}`,
      },
    };
    const existing = (await getClinicalRows(page, type))[0];
    const table = page
      .locator(`[data-question-id="${type}"]`)
      .getByRole("table");

    await test.step("Append to a saved legacy row without revalidating it", async () => {
      expect(await setAnswer(page, type, [row])).toEqual({ ok: true });
      const rows = await getClinicalRows(page, type);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual(existing);
      await expect(table.getByText(label, { exact: true })).toBeVisible();
      await expect(
        table.getByText(`Existing ${type}`, { exact: true }),
      ).toBeVisible();
    });

    await test.step("Append another row without resending the unsaved answer", async () => {
      expect(await setAnswer(page, type, [other])).toEqual({ ok: true });
      const rows = await getClinicalRows(page, type);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toEqual(existing);
      expect(rows[1]).toMatchObject(row);
      expect(rows[2]).toMatchObject(other);
      await expect(table.getByText(label, { exact: true })).toBeVisible();
      await expect(
        table.getByText(`Another ${type}`, { exact: true }),
      ).toBeVisible();
    });

    await test.step("Update the saved row by code and retain its record id", async () => {
      const updated = {
        ...row,
        code: {
          ...row.code,
          code: `existing-${type}`,
          display: `Existing ${type}`,
        },
        note: "Updated by code",
      };
      expect(await setAnswer(page, type, [updated])).toEqual({ ok: true });
      const rows = await getClinicalRows(page, type);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({ ...updated, id: `existing-${type}` });
      expect(rows[1]).toMatchObject(row);
      expect(rows[2]).toMatchObject(other);
      await expect(
        table.getByText(`Existing ${type}`, { exact: true }),
      ).toHaveCount(1);
    });

    await test.step("Update the saved row by id when its code changes", async () => {
      const updated = {
        ...row,
        id: `existing-${type}`,
        code: {
          ...row.code,
          code: `corrected-${type}`,
          display: `Corrected ${type}`,
        },
        note: "Updated by id",
      };
      expect(await setAnswer(page, type, [updated])).toEqual({ ok: true });
      const rows = await getClinicalRows(page, type);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject(updated);
      expect(rows[1]).toMatchObject(row);
      expect(rows[2]).toMatchObject(other);
      await expect(
        table.getByText(`Corrected ${type}`, { exact: true }),
      ).toHaveCount(1);
      await expect(
        table.getByText(`Existing ${type}`, { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Update an unsaved row by code without duplicating it", async () => {
      const updated = { ...row, note: "Updated unsaved answer" };
      expect(await setAnswer(page, type, [updated])).toEqual({ ok: true });
      expect(await setAnswer(page, type, [updated])).toEqual({ ok: true });
      const rows = await getClinicalRows(page, type);
      expect(rows).toHaveLength(3);
      expect(rows[1]).toMatchObject(updated);
      expect(rows[2]).toMatchObject(other);
      await expect(table.getByText(label, { exact: true })).toHaveCount(1);
    });

    await test.step("Reject malformed updates and duplicate batch rows atomically", async () => {
      const before = await getClinicalRows(page, type);
      expect(
        (
          await setAnswer(page, type, [
            { ...row, code: { ...row.code, system: "" } },
          ])
        ).ok,
      ).toBe(false);
      expect(await getClinicalRows(page, type)).toEqual(before);
      expect(await setAnswer(page, type, [row, other, other])).toMatchObject({
        ok: false,
        error: expect.stringContaining("Duplicate"),
      });
      expect(await getClinicalRows(page, type)).toEqual(before);
      expect(await setAnswer(page, type, [])).toEqual({ ok: true });
      expect(await getClinicalRows(page, type)).toEqual(before);
    });
  });
}
