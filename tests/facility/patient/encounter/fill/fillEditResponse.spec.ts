import { expect, test, type Page } from "@playwright/test";
import {
  adminApiHeaders,
  apiBaseUrl,
  questionBlock,
} from "tests/helper/questionnaireV2";
import {
  mockRegisteredGroupPlugin,
  slotChartQuestion,
  slotChartSlot,
} from "tests/helper/testPlugin";
import { expectToast } from "tests/helper/ui";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

/**
 * Editing a submitted response opens the fill page with its answers. Saving
 * submits the corrected answers as a new response and marks the original as
 * entered in error, in one atomic batch. Each test creates its own
 * questionnaire, so the responses it reads are the ones it submitted.
 */

test.use({ storageState: "tests/.auth/user.json" });

interface StoredResult {
  question_id: string;
  values?: { value?: string }[];
  note?: string;
  taken_at?: string;
  sub_results?: StoredResult[][];
}

const TAKEN_AT = "2026-11-30T08:15:00Z";

interface ResponseRead {
  id: string;
  status: string;
  responses: StoredResult[];
}

async function api<T>(path: string, method = "GET", body?: unknown) {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method,
    headers: adminApiHeaders(),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  return (await res.json()) as T;
}

async function createForm({
  withNote = true,
  chart,
}: {
  withNote?: boolean;
  /** A plugin group to add, with its answer. */
  chart?: ReturnType<typeof slotChartQuestion>;
} = {}) {
  const ids = { complaint: crypto.randomUUID(), pain: crypto.randomUUID() };
  const title = `Amend test ${crypto.randomUUID().slice(0, 8)}`;
  const { id } = await api<{ id: string }>("/api/v1/questionnaire/", "POST", {
    title,
    slug: `edit-response-${crypto.randomUUID().slice(0, 8)}`,
    version: "1.0",
    status: "active",
    subject_type: "encounter",
    auth_context: "instance",
    organizations: [],
    questions: [
      {
        id: ids.complaint,
        link_id: "complaint",
        text: "Chief complaint",
        type: "string",
      },
      { id: ids.pain, link_id: "pain", text: "Pain score", type: "integer" },
      ...(chart ? [chart.question] : []),
    ],
  });
  await api(`/api/v1/questionnaire/${id}/submit/`, "POST", {
    resource_id: getEncounterId(),
    encounter: getEncounterId(),
    patient: getPatientId(),
    results: [
      {
        question_id: ids.complaint,
        values: [{ value: "Headache" }],
        ...(withNote && { note: "Reported over the phone" }),
        taken_at: TAKEN_AT,
      },
      { question_id: ids.pain, values: [{ value: "6" }], taken_at: TAKEN_AT },
      ...(chart ? [chart.answer] : []),
    ],
  });
  const [original] = (await responses(id)).results;
  return { id, title, ids, original };
}

function responses(questionnaireId: string) {
  return api<{ count: number; results: ResponseRead[] }>(
    `/api/v1/patient/${getPatientId()}/questionnaire_response/?questionnaire=${questionnaireId}`,
  );
}

function markEnteredInError(responseId: string) {
  return api(
    `/api/v1/patient/${getPatientId()}/questionnaire_response/${responseId}/`,
    "PUT",
    { status: "entered_in_error" },
  );
}

const encounterBase = () =>
  `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}`;

const editUrl = (questionnaireId: string, responseId: string) =>
  `${encounterBase()}/questionnaire/${questionnaireId}?edit_response=${responseId}`;

const complaintInput = (page: Page) =>
  questionBlock(page, "Chief complaint").getByRole("textbox");

const painInput = (page: Page) =>
  questionBlock(page, "Pain score").getByRole("spinbutton");

const saveButton = (page: Page) =>
  page.getByRole("button", { name: "Save Changes" });

test.describe("Amend a submitted questionnaire response", () => {
  test("opens with the answers, and saving replaces the original", async ({
    page,
  }) => {
    const form = await createForm();
    await page.goto(editUrl(form.id, form.original.id));

    await expect(page.getByText("Amending a submitted response")).toBeVisible();
    await expect(complaintInput(page)).toHaveValue("Headache");
    await expect(painInput(page)).toHaveValue("6");
    // The form already holds the answers, and holds one response only.
    await expect(
      page.getByRole("button", { name: `Copy last ${form.title} answers` }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Add Questionnaire" }),
    ).toHaveCount(0);

    await painInput(page).fill("3");
    await saveButton(page).click();

    await expectToast(page, "Response amended");
    await expect.poll(async () => (await responses(form.id)).count).toBe(2);
    const [corrected, original] = (await responses(form.id)).results;
    expect(original.id).toBe(form.original.id);
    expect(original.status).toBe("entered_in_error");
    expect(corrected.status).toBe("completed");
    expect(
      Object.fromEntries(
        corrected.responses.map((r) => [r.question_id, r.values]),
      ),
    ).toEqual({
      [form.ids.complaint]: [{ value: "Headache" }],
      [form.ids.pain]: [{ value: "3" }],
    });
    expect(
      corrected.responses.find((r) => r.question_id === form.ids.complaint)
        ?.note,
    ).toBe("Reported over the phone");
    // The corrected answers keep when they were taken, changed or not.
    for (const result of corrected.responses) {
      expect(new Date(result.taken_at ?? "").toISOString()).toBe(
        new Date(TAKEN_AT).toISOString(),
      );
    }
  });

  test("opens with a plugin group's rows, and saving keeps them", async ({
    page,
  }) => {
    await mockRegisteredGroupPlugin(page);
    const chart = slotChartQuestion();
    const form = await createForm({ chart });
    await page.goto(editUrl(form.id, form.original.id));

    await expect(complaintInput(page)).toHaveValue("Headache");
    await expect(slotChartSlot(page, "S1")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(slotChartSlot(page, "S2")).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await slotChartSlot(page, "S3").click();
    await expect(slotChartSlot(page, "S3")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await saveButton(page).click();

    await expectToast(page, "Response amended");
    await expect.poll(async () => (await responses(form.id)).count).toBe(2);
    const [corrected] = (await responses(form.id)).results;
    const answer = (id: string) =>
      corrected.responses.find((r) => r.question_id === id);
    expect(answer(form.ids.complaint)?.values).toEqual([{ value: "Headache" }]);
    expect(answer(form.ids.pain)?.values).toEqual([{ value: "6" }]);
    expect(
      answer(chart.ids.group)?.sub_results?.map((row) =>
        Object.fromEntries(row.map((r) => [r.question_id, r.values])),
      ),
    ).toEqual([
      {
        [chart.ids.slot]: [{ value: "S1" }],
        [chart.ids.finding]: [{ value: "flag" }],
      },
      { [chart.ids.slot]: [{ value: "S2" }] },
      { [chart.ids.slot]: [{ value: "S3" }] },
    ]);
  });

  test("does not save an amendment without changes", async ({ page }) => {
    const form = await createForm();
    await page.goto(editUrl(form.id, form.original.id));
    await expect(complaintInput(page)).toHaveValue("Headache");

    await saveButton(page).click();

    await expectToast(page, "No changes to save");
    expect((await responses(form.id)).count).toBe(1);
  });

  test("does not save answers changed and then put back", async ({ page }) => {
    const form = await createForm();
    await page.goto(editUrl(form.id, form.original.id));
    await expect(painInput(page)).toHaveValue("6");

    await painInput(page).fill("3");
    await painInput(page).fill("6");
    await saveButton(page).click();

    await expectToast(page, "No changes to save");
    expect((await responses(form.id)).count).toBe(1);
  });

  test("refuses an amendment that clears every answer", async ({ page }) => {
    const form = await createForm({ withNote: false });
    await page.goto(editUrl(form.id, form.original.id));
    await expect(complaintInput(page)).toHaveValue("Headache");

    await complaintInput(page).fill("");
    await painInput(page).fill("");
    await saveButton(page).click();

    await expectToast(page, /must keep at least one answer/);
    // The original was not voided on its own.
    const { results } = await responses(form.id);
    expect(results.map((r) => r.status)).toEqual(["completed"]);
  });

  test("saves nothing when the original can no longer be replaced", async ({
    page,
  }) => {
    const form = await createForm();
    await page.goto(editUrl(form.id, form.original.id));
    await expect(complaintInput(page)).toHaveValue("Headache");
    // Corrected elsewhere while this edit was open.
    await markEnteredInError(form.original.id);

    await painInput(page).fill("2");
    await saveButton(page).click();

    await expectToast(page, /The original response could not be replaced/);
    // The batch rolled back: no corrected response was created.
    expect((await responses(form.id)).count).toBe(1);
  });

  test("refuses a response already entered in error", async ({ page }) => {
    const form = await createForm();
    await markEnteredInError(form.original.id);

    await page.goto(editUrl(form.id, form.original.id));

    await expect(
      page.getByText(/This response can't be amended/),
    ).toBeVisible();
    await expect(saveButton(page)).toHaveCount(0);
  });

  test("refuses a response to another questionnaire", async ({ page }) => {
    const form = await createForm();
    const other = await createForm();

    await page.goto(editUrl(other.id, form.original.id));

    await expect(
      page.getByText("This response belongs to a different form or encounter."),
    ).toBeVisible();
  });

  test("the response menu opens the amendment, and the replaced response collapses", async ({
    page,
  }) => {
    const form = await createForm();
    await page.goto(`${encounterBase()}/responses`);

    const card = page
      .locator(`#response-${form.original.id}`)
      .filter({ hasText: form.title });
    await expect(card.getByText("Pain score")).toBeVisible();
    await card.getByRole("button", { name: "More Actions" }).click();
    await page
      .getByRole("menuitem", { name: "Amend response", exact: true })
      .click();

    await expect(page).toHaveURL(
      new RegExp(`edit_response=${form.original.id}`),
    );
    await expect(complaintInput(page)).toHaveValue("Headache");

    await painInput(page).fill("4");
    await saveButton(page).click();
    await expectToast(page, "Response amended");

    // The list was cached with the original open; once it reads as entered
    // in error, it collapses.
    await expect(card.getByText("Entered in Error")).toBeVisible();
    await expect(card.getByText("Pain score")).toHaveCount(0);
  });
});
