import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  adminApiHeaders,
  apiBaseUrl,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

/**
 * Copy Last on the fill page: the answers of the questionnaire's latest
 * submitted response fill the form. Each test creates its own questionnaire,
 * so "the last response" is only ever one this test submitted.
 */

test.use({ storageState: "tests/.auth/user.json" });

interface SubmitValue {
  value?: string;
}

interface SubmitResult {
  question_id: string;
  values?: SubmitValue[];
  note?: string;
  sub_results?: SubmitResult[][];
}

interface QuestionDefinition {
  id: string;
  link_id: string;
  text: string;
  type: string;
  repeats?: boolean;
  read_only?: boolean;
  answer_option?: { value: string; initial_selected?: boolean }[];
  questions?: QuestionDefinition[];
}

/** `withDefaults` pre-selects "Mild" for Severity and "In person" for each
 *  visit's type, so tests can tell a cleared answer from a re-seeded one. */
function buildQuestions({ withDefaults = false } = {}) {
  const id = () => crypto.randomUUID();
  const ids = {
    complaint: id(),
    pain: id(),
    stable: id(),
    severity: id(),
    symptoms: id(),
    onset: id(),
    lastDose: id(),
    visits: id(),
    visitNote: id(),
    visitType: id(),
  };
  const questions: QuestionDefinition[] = [
    {
      id: ids.complaint,
      link_id: "complaint",
      text: "Chief complaint",
      type: "string",
    },
    { id: ids.pain, link_id: "pain", text: "Pain score", type: "integer" },
    {
      id: ids.stable,
      link_id: "stable",
      text: "Patient stable",
      type: "boolean",
    },
    {
      id: ids.severity,
      link_id: "severity",
      text: "Severity",
      type: "choice",
      answer_option: [
        { value: "Mild", initial_selected: withDefaults },
        { value: "Moderate" },
        { value: "Severe" },
      ],
    },
    {
      id: ids.symptoms,
      link_id: "symptoms",
      text: "Symptoms",
      type: "choice",
      repeats: true,
      answer_option: [
        { value: "Cough" },
        { value: "Fever" },
        { value: "Fatigue" },
      ],
    },
    { id: ids.onset, link_id: "onset", text: "Onset date", type: "date" },
    {
      id: ids.lastDose,
      link_id: "last_dose",
      text: "Last dose time",
      type: "time",
    },
    {
      id: ids.visits,
      link_id: "visits",
      text: "Visits",
      type: "group",
      repeats: true,
      questions: [
        {
          id: ids.visitNote,
          link_id: "visit_note",
          text: "Visit note",
          type: "string",
        },
        {
          id: ids.visitType,
          link_id: "visit_type",
          text: "Visit type",
          type: "choice",
          answer_option: [
            { value: "In person", initial_selected: withDefaults },
            { value: "Phone" },
          ],
        },
      ],
    },
  ];
  return { ids, questions };
}

async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method: options.method ?? "GET",
    headers: adminApiHeaders(),
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  if (!res.ok) {
    throw new Error(`${options.method ?? "GET"} ${path}: ${res.status}`);
  }
  return (await res.json()) as T;
}

async function createForm(
  questions: QuestionDefinition[],
  subject: { type: "encounter" } | { type: "location"; facilityId: string } = {
    type: "encounter",
  },
) {
  const title = `Copy last ${faker.string.alphanumeric(10)}`;
  const { id } = await api<{ id: string }>("/api/v1/questionnaire/", {
    method: "POST",
    body: {
      title,
      slug: `copy-last-${crypto.randomUUID().slice(0, 8)}`,
      version: "1.0",
      status: "active",
      subject_type: subject.type,
      ...(subject.type === "location"
        ? { auth_context: "facility", facility: subject.facilityId }
        : { auth_context: "instance", organizations: [] }),
      actions: [],
      questions,
    },
  });
  return { id, title };
}

/** Submits a response the way the fill page does (values already formatted
 *  for the wire), so it becomes the questionnaire's latest response. */
async function submitResponse(
  questionnaireId: string,
  results: SubmitResult[],
) {
  await api(`/api/v1/questionnaire/${questionnaireId}/submit/`, {
    method: "POST",
    body: {
      resource_id: getEncounterId(),
      encounter: getEncounterId(),
      patient: getPatientId(),
      results,
    },
  });
}

function fillUrl(questionnaireId: string) {
  return `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`;
}

function lastResults(ids: ReturnType<typeof buildQuestions>["ids"]) {
  return [
    {
      question_id: ids.complaint,
      values: [{ value: "Headache" }],
      note: "Reported over the phone",
    },
    { question_id: ids.pain, values: [{ value: "6" }] },
    { question_id: ids.stable, values: [{ value: "true" }] },
    { question_id: ids.severity, values: [{ value: "Moderate" }] },
    {
      question_id: ids.symptoms,
      values: [{ value: "Cough" }, { value: "Fever" }],
    },
    { question_id: ids.onset, values: [{ value: "2026-11-20" }] },
    { question_id: ids.lastDose, values: [{ value: "08:30:00" }] },
    {
      question_id: ids.visits,
      sub_results: [
        [{ question_id: ids.visitNote, values: [{ value: "First visit" }] }],
        [{ question_id: ids.visitNote, values: [{ value: "Second visit" }] }],
      ],
    },
  ];
}

/** Serves the fill page a changed definition of the questionnaire, as if
 *  it was edited after the last response was submitted. */
async function changeQuestionnaire(
  page: Page,
  questionnaireId: string,
  questions: QuestionDefinition[],
) {
  await page.route(
    `**/api/v1/questionnaire/${questionnaireId}/`,
    async (route) => {
      const response = await route.fetch();
      const definition = await response.json();
      await route.fulfill({ response, json: { ...definition, questions } });
    },
  );
}

/** Lookups of the questionnaire's previous responses on the patient. */
function isPatientLookup(url: string, questionnaireId: string) {
  return (
    url.includes("/questionnaire_response/") &&
    url.includes(`questionnaire=${questionnaireId}`)
  );
}

/** While loading, the spinner's "Loading" label leads the button's name. */
const copyLastButton = (page: Page) =>
  page.getByRole("button", { name: /Copy Last$/ });

/** The questionnaire's responses on the fixture patient, newest first, as
 *  the backend stored them. */
async function listResponses(questionnaireId: string) {
  return api<{ count: number; results: { responses: SubmitResult[] }[] }>(
    `/api/v1/patient/${getPatientId()}/questionnaire_response/?questionnaire=${questionnaireId}&limit=1`,
  );
}

/** Key the results by question so order does not matter. */
function byQuestion(results: SubmitResult[]) {
  return Object.fromEntries(
    results.map(({ question_id, ...rest }) => [question_id, rest]),
  );
}

async function expectChecked(
  page: Page,
  question: string,
  option: string,
  checked: boolean,
) {
  await expect(
    questionBlock(page, question).getByRole("radio", {
      name: option,
      exact: true,
    }),
  ).toHaveAttribute("aria-checked", String(checked));
}

test.describe("Fill page Copy Last", () => {
  test("shows a toast when the questionnaire has no previous form", async ({
    page,
  }) => {
    const { questions } = buildQuestions();
    const form = await createForm(questions);
    await page.goto(fillUrl(form.id));

    const complaint = questionBlock(page, "Chief complaint").getByRole(
      "textbox",
    );
    await expect(complaint).toHaveValue("");
    await copyLastButton(page).click();

    await expectToast(page, `No previous form found for ${form.title}`);
    await expect(complaint).toHaveValue("");
  });

  test("copies the latest submitted answers, which then submit unchanged", async ({
    page,
  }) => {
    const { ids, questions } = buildQuestions();
    const form = await createForm(questions);
    // An older response first: only the latest one may be copied.
    await submitResponse(form.id, [
      { question_id: ids.complaint, values: [{ value: "Older complaint" }] },
      { question_id: ids.pain, values: [{ value: "2" }] },
    ]);
    const last = lastResults(ids);
    await submitResponse(form.id, last);

    await page.goto(fillUrl(form.id));
    // From the keyboard: focus must stay on the button while it loads.
    await copyLastButton(page).focus();
    await page.keyboard.press("Enter");

    await test.step("every answer type lands in its input", async () => {
      await expectToast(
        page,
        new RegExp(
          `Copied answers from the last ${form.title} form, submitted`,
        ),
      );
      await expect(copyLastButton(page)).toBeFocused();
      await expect(
        questionBlock(page, "Chief complaint").getByRole("textbox"),
      ).toHaveValue("Headache");
      await expect(
        questionBlock(page, "Pain score").getByRole("spinbutton"),
      ).toHaveValue("6");
      await expectChecked(page, "Patient stable", "Yes", true);
      await expectChecked(page, "Severity", "Moderate", true);
      const symptoms = questionBlock(page, "Symptoms");
      for (const [name, checked] of [
        ["Cough", "true"],
        ["Fever", "true"],
        ["Fatigue", "false"],
      ]) {
        await expect(
          symptoms.getByRole("checkbox", { name, exact: true }),
        ).toHaveAttribute("aria-checked", checked);
      }
      await expect(
        questionBlock(page, "Last dose time").locator('input[type="time"]'),
      ).toHaveValue("08:30");
      const visitNotes = questionBlock(page, "Visit note").getByRole("textbox");
      await expect(visitNotes).toHaveCount(2);
      await expect(visitNotes.nth(0)).toHaveValue("First visit");
      await expect(visitNotes.nth(1)).toHaveValue("Second visit");
    });

    await test.step("the copied answers are stored as they were", async () => {
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire submitted successfully");
      const { count, results } = await listResponses(form.id);
      // The older response, the copied one and this resubmission.
      expect(count).toBe(3);
      expect(byQuestion(results[0].responses)).toEqual(byQuestion(last));
    });
  });

  test("asks before replacing answers already entered", async ({ page }) => {
    const { ids, questions } = buildQuestions();
    const form = await createForm(questions);
    await submitResponse(form.id, lastResults(ids));

    await page.goto(fillUrl(form.id));
    const complaint = questionBlock(page, "Chief complaint").getByRole(
      "textbox",
    );
    await complaint.fill("Typed by hand");

    const dialog = page.getByRole("alertdialog");
    await copyLastButton(page).click();
    await expect(dialog).toContainText("Replace answers with the last form?", {
      ignoreCase: true,
    });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(complaint).toHaveValue("Typed by hand");

    await copyLastButton(page).click();
    await dialog.getByRole("button", { name: "Copy Last" }).click();
    await expect(complaint).toHaveValue("Headache");
  });

  test("clears what the last form left blank, but not questions added since", async ({
    page,
  }) => {
    const { ids, questions } = buildQuestions({ withDefaults: true });
    const form = await createForm(questions);
    // Severity left blank (its default deselected), and only the visit
    // notes answered in each row.
    await submitResponse(
      form.id,
      lastResults(ids).filter(
        ({ question_id }) => question_id !== ids.severity,
      ),
    );
    await changeQuestionnaire(page, form.id, [
      ...questions,
      {
        id: crypto.randomUUID(),
        link_id: "follow_up",
        text: "Follow-up needed",
        type: "choice",
        answer_option: [
          { value: "Yes", initial_selected: true },
          { value: "No" },
        ],
      },
    ]);

    await page.goto(fillUrl(form.id));
    await expectChecked(page, "Severity", "Mild", true);
    await copyLastButton(page).click();

    await expect(
      questionBlock(page, "Chief complaint").getByRole("textbox"),
    ).toHaveValue("Headache");
    await expectChecked(page, "Severity", "Mild", false);
    await expectChecked(page, "Follow-up needed", "Yes", true);
    const visitTypes = questionBlock(page, "Visit type");
    await expect(visitTypes).toHaveCount(2);
    for (const visitType of await visitTypes.all()) {
      await expect(
        visitType.getByRole("radio", { name: "In person", exact: true }),
      ).toHaveAttribute("aria-checked", "false");
    }
  });

  test("reports answers the changed questionnaire can no longer take", async ({
    page,
  }) => {
    const { ids, questions } = buildQuestions();
    const form = await createForm(questions);
    await submitResponse(form.id, lastResults(ids));
    // "Moderate" was removed from Severity after the last submission.
    await changeQuestionnaire(
      page,
      form.id,
      questions.map((question) =>
        question.id === ids.severity
          ? {
              ...question,
              answer_option: [{ value: "Mild" }, { value: "Severe" }],
            }
          : question,
      ),
    );

    await page.goto(fillUrl(form.id));
    await copyLastButton(page).click();

    await expectToast(
      page,
      "1 answer was not copied: its question was removed, changed or is read-only.",
    );
    await expect(
      questionBlock(page, "Chief complaint").getByRole("textbox"),
    ).toHaveValue("Headache");
    await expectChecked(page, "Severity", "Mild", false);
    await expectChecked(page, "Severity", "Severe", false);
  });

  test("never writes into read-only questions", async ({ page }) => {
    const { ids, questions } = buildQuestions();
    const form = await createForm(questions);
    await submitResponse(form.id, [
      { question_id: ids.complaint, values: [{ value: "Headache" }] },
      { question_id: ids.pain, values: [{ value: "6" }] },
    ]);
    // Chief complaint was made read-only after the last submission.
    await changeQuestionnaire(
      page,
      form.id,
      questions.map((question) =>
        question.id === ids.complaint
          ? { ...question, read_only: true }
          : question,
      ),
    );

    await page.goto(fillUrl(form.id));
    await copyLastButton(page).click();

    await expectToast(
      page,
      "1 answer was not copied: its question was removed, changed or is read-only.",
    );
    await expect(
      questionBlock(page, "Pain score").getByRole("spinbutton"),
    ).toHaveValue("6");
    await expect(
      questionBlock(page, "Chief complaint").getByRole("textbox"),
    ).toHaveValue("");
  });

  test("says so when the last form has nothing that can be copied", async ({
    page,
  }) => {
    const { ids, questions } = buildQuestions();
    const form = await createForm(questions);
    await submitResponse(form.id, [
      { question_id: ids.complaint, values: [{ value: "Headache" }] },
    ]);
    await changeQuestionnaire(
      page,
      form.id,
      questions.map((question) =>
        question.id === ids.complaint
          ? { ...question, read_only: true }
          : question,
      ),
    );

    await page.goto(fillUrl(form.id));
    await copyLastButton(page).click();

    await expectToast(
      page,
      `The last ${form.title} form has no answers that can be copied`,
    );
  });

  test("falls back to this encounter when the patient's history is off limits", async ({
    page,
  }) => {
    const { ids, questions } = buildQuestions();
    const form = await createForm(questions);
    await submitResponse(form.id, lastResults(ids));
    await page.route(
      (url) =>
        isPatientLookup(url.href, form.id) &&
        !url.searchParams.has("encounter"),
      (route) =>
        route.fulfill({
          status: 403,
          json: { detail: "You do not have permission" },
        }),
    );

    await page.goto(fillUrl(form.id));
    const encounterLookup = page.waitForRequest(
      (request) =>
        isPatientLookup(request.url(), form.id) &&
        new URL(request.url()).searchParams.get("encounter") ===
          getEncounterId(),
    );
    await copyLastButton(page).click();

    await encounterLookup;
    await expect(
      questionBlock(page, "Chief complaint").getByRole("textbox"),
    ).toHaveValue("Headache");
  });

  test("explains a missing permission to view previous forms", async ({
    page,
  }) => {
    const { questions } = buildQuestions();
    const form = await createForm(questions);
    await page.route(
      (url) => isPatientLookup(url.href, form.id),
      (route) =>
        route.fulfill({
          status: 403,
          json: { detail: "You do not have permission" },
        }),
    );

    await page.goto(fillUrl(form.id));
    await copyLastButton(page).click();

    await expectToast(
      page,
      `You don't have permission to view previous ${form.title} forms.`,
    );
  });

  test("waits for a recovered draft to be resumed or discarded", async ({
    page,
  }) => {
    const { questions } = buildQuestions();
    const form = await createForm(questions);
    await page.goto(fillUrl(form.id));
    await questionBlock(page, "Chief complaint")
      .getByRole("textbox")
      .fill("Unsaved work");
    await expect
      .poll(() =>
        page.evaluate(() =>
          Object.keys(localStorage).some((key) =>
            key.startsWith("care_qn_fill_draft--"),
          ),
        ),
      )
      .toBe(true);

    await page.reload();
    await expect(
      page.getByRole("button", { name: "Resume", exact: true }),
    ).toBeVisible();
    await copyLastButton(page).click();

    await expectToast(
      page,
      "Resume or discard the recovered draft before copying the last form.",
    );
  });

  test("locks editing while loading, and leaving cancels the copy", async ({
    page,
  }) => {
    const { questions } = buildQuestions();
    const form = await createForm(questions);
    // The lookup never answers.
    await page.route(
      (url) => isPatientLookup(url.href, form.id),
      () => {},
    );

    await page.goto(fillUrl(form.id));
    const complaint = questionBlock(page, "Chief complaint").getByRole(
      "textbox",
    );
    await copyLastButton(page).click();
    await expect(complaint).toBeDisabled();
    await expect(copyLastButton(page)).toHaveAttribute("aria-busy", "true");

    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.waitForURL(`**/encounter/${getEncounterId()}/updates`);
    await expect(page.getByText(/Could not load the last/)).toHaveCount(0);
  });

  test("gives up on a lookup that takes too long", async ({ page }) => {
    const { questions } = buildQuestions();
    const form = await createForm(questions);
    await page.clock.install();
    await page.route(
      (url) => isPatientLookup(url.href, form.id),
      () => {},
    );

    await page.goto(fillUrl(form.id));
    const complaint = questionBlock(page, "Chief complaint").getByRole(
      "textbox",
    );
    await copyLastButton(page).click();
    await expect(complaint).toBeDisabled();

    await page.clock.fastForward(16_000);
    await expectToast(
      page,
      `Could not load the last ${form.title} form. Try again.`,
    );
    await expect(complaint).toBeEnabled();
  });

  test("copies a location's last form", async ({ page }) => {
    const facilityId = getFacilityId();
    const location = await api<{ id: string }>(
      `/api/v1/facility/${facilityId}/location/`,
      {
        method: "POST",
        body: {
          name: `Copy last ${faker.string.alphanumeric(8)}`,
          form: "bu",
          mode: "kind",
          status: "active",
          operational_status: "U",
          description: "Copy Last regression",
          organizations: [],
        },
      },
    );
    const questionId = crypto.randomUUID();
    const form = await createForm(
      [{ id: questionId, link_id: "notes", text: "Notes", type: "string" }],
      { type: "location", facilityId },
    );
    await api(`/api/v1/questionnaire/${form.id}/submit_resource/`, {
      method: "POST",
      body: {
        resource_id: location.id,
        results: [
          { question_id: questionId, values: [{ value: "Fire exit clear" }] },
        ],
      },
    });

    await page.goto(
      `/facility/${facilityId}/locations/${location.id}/questionnaire/${form.id}`,
    );
    const lookup = page.waitForRequest(
      (request) =>
        request.url().includes("/api/v1/resource_responses/") &&
        new URL(request.url()).searchParams.get("subject_id") === location.id,
    );
    await copyLastButton(page).click();

    const params = new URL((await lookup).url()).searchParams;
    expect(params.get("subject_type")).toBe("location");
    expect(params.get("questionnaire")).toBe(form.id);
    await expect(questionBlock(page, "Notes").getByRole("textbox")).toHaveValue(
      "Fire exit clear",
    );
  });
});
