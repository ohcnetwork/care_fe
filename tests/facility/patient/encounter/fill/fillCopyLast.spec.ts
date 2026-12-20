import { expect, test, type Page } from "@playwright/test";
import {
  adminApiHeaders,
  apiBaseUrl,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { guardRoute } from "tests/helper/route";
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
 * Copy last on the fill page fills a form with the answers of its
 * questionnaire's latest submitted response. Each test creates its own
 * questionnaire, so the latest response is always one the test submitted.
 */

test.use({ storageState: "tests/.auth/user.json" });

interface Coding {
  system: string;
  code: string;
  display: string;
}

interface StoredResult {
  question_id: string;
  values?: { value?: string; coding?: Coding }[];
  note?: string;
  sub_results?: StoredResult[][];
}

interface QuestionDefinition {
  id: string;
  link_id: string;
  text: string;
  type: string;
  repeats?: boolean;
  read_only?: boolean;
  answer_option?: {
    value: string;
    initial_selected?: boolean;
    code?: Coding;
  }[];
  questions?: QuestionDefinition[];
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const method = body ? "POST" : "GET";
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method,
    headers: adminApiHeaders(),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  return (await res.json()) as T;
}

/** `withDefaults` pre-selects "Mild" for Severity, so a test can tell a
 *  cleared answer from a re-seeded default. */
function buildForm({ withDefaults = false } = {}) {
  const ids = {
    complaint: crypto.randomUUID(),
    pain: crypto.randomUUID(),
    stable: crypto.randomUUID(),
    severity: crypto.randomUUID(),
    symptoms: crypto.randomUUID(),
    onset: crypto.randomUUID(),
    lastDose: crypto.randomUUID(),
    visits: crypto.randomUUID(),
    visitNote: crypto.randomUUID(),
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
      ],
    },
  ];
  /** A full response, formatted the way the fill page submits it. */
  const answers: StoredResult[] = [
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
  return { ids, questions, answers };
}

async function createQuestionnaire(questions: QuestionDefinition[]) {
  const title = `Copy last ${crypto.randomUUID().slice(0, 8)}`;
  const { id } = await api<{ id: string }>("/api/v1/questionnaire/", {
    title,
    slug: `copy-last-${crypto.randomUUID().slice(0, 8)}`,
    version: "1.0",
    status: "active",
    subject_type: "encounter",
    auth_context: "instance",
    organizations: [],
    questions,
  });
  return { id, title };
}

async function submitResponse(
  questionnaireId: string,
  results: StoredResult[],
) {
  await api(`/api/v1/questionnaire/${questionnaireId}/submit/`, {
    resource_id: getEncounterId(),
    encounter: getEncounterId(),
    patient: getPatientId(),
    results,
  });
}

async function latestResponse(questionnaireId: string) {
  return api<{ count: number; results: { responses: StoredResult[] }[] }>(
    `/api/v1/patient/${getPatientId()}/questionnaire_response/?questionnaire=${questionnaireId}&limit=1`,
  );
}

function byQuestion(results: StoredResult[]) {
  return Object.fromEntries(
    results.map(({ question_id, ...rest }) => [question_id, rest]),
  );
}

function fillUrl(questionnaireId: string) {
  return `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`;
}

/** Serves the fill page a different definition of the questionnaire, as if
 *  it was edited after the last response was submitted. */
async function serveQuestions(
  page: Page,
  questionnaireId: string,
  questions: QuestionDefinition[],
) {
  await page.route(
    `**/api/v1/questionnaire/${questionnaireId}/`,
    guardRoute(async (route) => {
      const response = await route.fetch();
      const definition = await response.json();
      await route.fulfill({ response, json: { ...definition, questions } });
    }),
  );
}

/** Copy last's lookup of the questionnaire's responses on the patient. */
function isLookup(url: URL, questionnaireId: string) {
  return (
    url.pathname.endsWith("/questionnaire_response/") &&
    url.searchParams.get("questionnaire") === questionnaireId
  );
}

const copyLastButton = (page: Page, title: string) =>
  page.getByRole("button", { name: `Copy last ${title} answers` });

const complaintInput = (page: Page) =>
  questionBlock(page, "Chief complaint").getByRole("textbox");

const painInput = (page: Page) =>
  questionBlock(page, "Pain score").getByRole("spinbutton");

async function expectChecked(
  page: Page,
  question: string,
  option: string,
  checked: boolean,
  role: "radio" | "checkbox" = "radio",
) {
  await expect(
    questionBlock(page, question).getByRole(role, {
      name: option,
      exact: true,
    }),
  ).toHaveAttribute("aria-checked", String(checked));
}

// Stop route handlers before the page closes. "wait" would hang on a route a
// handler leaves unanswered on purpose, so errors after the test are ignored.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.describe("Fill page Copy last", () => {
  test("says so when the questionnaire has no earlier response", async ({
    page,
  }) => {
    const { questions } = buildForm();
    const form = await createQuestionnaire(questions);
    await page.goto(fillUrl(form.id));

    await copyLastButton(page, form.title).click();

    await expectToast(page, `No earlier ${form.title} response to copy`);
    await expect(complaintInput(page)).toHaveValue("");
  });

  test("copies every answer of the latest response, which then submits unchanged", async ({
    page,
  }) => {
    const { ids, questions, answers } = buildForm();
    const form = await createQuestionnaire(questions);
    // An older response first: only the latest may be copied.
    await submitResponse(form.id, [
      { question_id: ids.complaint, values: [{ value: "Older complaint" }] },
      { question_id: ids.pain, values: [{ value: "2" }] },
    ]);
    await submitResponse(form.id, answers);

    await page.goto(fillUrl(form.id));
    await copyLastButton(page, form.title).click();

    await expectToast(page, new RegExp(`Copied ${form.title} answers from `));
    await expectToast(page, /^Submitted by .+\.$/);
    await expect(complaintInput(page)).toHaveValue("Headache");
    await expect(painInput(page)).toHaveValue("6");
    await expectChecked(page, "Patient stable", "Yes", true);
    await expectChecked(page, "Severity", "Moderate", true);
    await expectChecked(page, "Symptoms", "Cough", true, "checkbox");
    await expectChecked(page, "Symptoms", "Fever", true, "checkbox");
    await expectChecked(page, "Symptoms", "Fatigue", false, "checkbox");
    await expect(
      questionBlock(page, "Last dose time").locator('input[type="time"]'),
    ).toHaveValue("08:30");
    const visitNotes = questionBlock(page, "Visit note").getByRole("textbox");
    await expect(visitNotes).toHaveCount(2);
    await expect(visitNotes.nth(0)).toHaveValue("First visit");
    await expect(visitNotes.nth(1)).toHaveValue("Second visit");

    await page.getByRole("button", { name: "Save Changes" }).click();
    await expectToast(page, "Questionnaire submitted successfully");
    await expect
      .poll(async () => (await latestResponse(form.id)).count)
      .toBe(3);
    const { results } = await latestResponse(form.id);
    expect(byQuestion(results[0].responses)).toEqual(byQuestion(answers));
  });

  test("copies a plugin group's rows with the other answers", async ({
    page,
  }) => {
    await mockRegisteredGroupPlugin(page);
    const { questions, answers } = buildForm();
    const chart = slotChartQuestion();
    const form = await createQuestionnaire([...questions, chart.question]);
    await submitResponse(form.id, [...answers, chart.answer]);

    await page.goto(fillUrl(form.id));
    await expect(slotChartSlot(page, "S1")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await copyLastButton(page, form.title).click();

    await expect(complaintInput(page)).toHaveValue("Headache");
    await expect(slotChartSlot(page, "S1")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(slotChartSlot(page, "S2")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(slotChartSlot(page, "S3")).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    await page.getByRole("button", { name: "Save Changes" }).click();
    await expectToast(page, "Questionnaire submitted successfully");
    await expect
      .poll(async () => (await latestResponse(form.id)).count)
      .toBe(2);
    const { results } = await latestResponse(form.id);
    expect(byQuestion(results[0].responses)).toEqual(
      byQuestion([...answers, chart.answer]),
    );
  });

  test("Undo puts back the answers the copy replaced", async ({ page }) => {
    const { questions, answers } = buildForm();
    const form = await createQuestionnaire(questions);
    await submitResponse(form.id, answers);

    await page.goto(fillUrl(form.id));
    await complaintInput(page).fill("Typed by hand");
    await copyLastButton(page, form.title).click();
    await expect(complaintInput(page)).toHaveValue("Headache");

    await page.getByRole("button", { name: "Undo", exact: true }).click();

    await expect(complaintInput(page)).toHaveValue("Typed by hand");
    await expect(painInput(page)).toHaveValue("");
    await expect(questionBlock(page, "Visit note")).toHaveCount(0);
  });

  test("clears what the last form left blank, but not questions added since", async ({
    page,
  }) => {
    const { ids, questions, answers } = buildForm({ withDefaults: true });
    const form = await createQuestionnaire(questions);
    // Severity was shown last time and left blank, its default deselected.
    await submitResponse(
      form.id,
      answers.filter(({ question_id }) => question_id !== ids.severity),
    );
    await serveQuestions(page, form.id, [
      ...questions,
      {
        id: crypto.randomUUID(),
        link_id: "follow_up",
        text: "Follow-up note",
        type: "string",
      },
    ]);

    await page.goto(fillUrl(form.id));
    const followUp = questionBlock(page, "Follow-up note").getByRole("textbox");
    await followUp.fill("Typed before copying");
    await expectChecked(page, "Severity", "Mild", true);
    await copyLastButton(page, form.title).click();

    await expect(complaintInput(page)).toHaveValue("Headache");
    await expectChecked(page, "Severity", "Mild", false);
    await expect(followUp).toHaveValue("Typed before copying");
  });

  test("leaves answers it cannot copy alone, and says how many", async ({
    page,
  }) => {
    const { ids, questions, answers } = buildForm();
    const form = await createQuestionnaire(questions);
    await submitResponse(form.id, answers);
    // Since then: Chief complaint became read-only, the chosen Severity
    // option was removed, and Patient stable was retyped (same id) to text.
    await serveQuestions(
      page,
      form.id,
      questions.map((question) =>
        question.id === ids.complaint
          ? { ...question, read_only: true }
          : question.id === ids.severity
            ? {
                ...question,
                answer_option: [{ value: "Mild" }, { value: "Severe" }],
              }
            : question.id === ids.stable
              ? { ...question, type: "string" }
              : question,
      ),
    );

    await page.goto(fillUrl(form.id));
    await copyLastButton(page, form.title).click();

    await expectToast(
      page,
      "3 answers weren't copied because their questions changed.",
    );
    await expect(painInput(page)).toHaveValue("6");
    await expect(complaintInput(page)).toHaveValue("");
    await expect(
      questionBlock(page, "Patient stable").getByRole("textbox"),
    ).toHaveValue("");
    await expectChecked(page, "Severity", "Mild", false);
    await expectChecked(page, "Severity", "Severe", false);
  });

  test("restores a coded option saved as its coding alone", async ({
    page,
  }) => {
    const { ids, questions, answers } = buildForm();
    const form = await createQuestionnaire(questions);
    await submitResponse(form.id, answers);
    const system = "https://example.com/severity";
    const moderate = { system, code: "moderate", display: "Moderate pain" };
    // The backend drops option codes, so the form is served with coded
    // options, and the lookup with the answer as the submit stores one.
    await serveQuestions(
      page,
      form.id,
      questions.map((question) =>
        question.id === ids.severity
          ? {
              ...question,
              answer_option: [
                {
                  value: "Mild",
                  code: { system, code: "mild", display: "Mild pain" },
                },
                { value: "Moderate", code: moderate },
                {
                  value: "Severe",
                  code: { system, code: "severe", display: "Severe pain" },
                },
              ],
            }
          : question,
      ),
    );
    await page.route(
      (url) => isLookup(url, form.id),
      guardRoute(async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        for (const result of body.results[0].responses as StoredResult[]) {
          if (result.question_id === ids.severity) {
            result.values = [{ coding: moderate }];
          }
        }
        await route.fulfill({ response, json: body });
      }),
    );
    let submitted: StoredResult[] = [];
    await page.route("**/api/v1/batch_requests/", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const batch = route.request().postDataJSON() as {
        requests: { url: string; body: { results?: StoredResult[] } }[];
      };
      submitted =
        batch.requests.find((request) => request.url.endsWith("/submit/"))?.body
          .results ?? [];
      await route.fulfill({ status: 200, json: { results: [] } });
    });

    await page.goto(fillUrl(form.id));
    await copyLastButton(page, form.title).click();

    await expectChecked(page, "Severity", "Moderate", true);
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expectToast(page, "Questionnaire submitted successfully");
    expect(byQuestion(submitted)[ids.severity]?.values).toEqual([
      { coding: moderate },
    ]);
  });

  test("names an earlier encounter as the source", async ({ page }) => {
    const { questions, answers } = buildForm();
    const form = await createQuestionnaire(questions);
    await submitResponse(form.id, answers);
    await page.route(
      (url) => isLookup(url, form.id),
      guardRoute(async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        body.results[0].encounter = crypto.randomUUID();
        await route.fulfill({ response, json: body });
      }),
    );

    await page.goto(fillUrl(form.id));
    await copyLastButton(page, form.title).click();

    await expectToast(page, /^Submitted by .+ in an earlier encounter\.$/);
    await expect(complaintInput(page)).toHaveValue("Headache");
  });

  test("a lookup the user may not make changes nothing", async ({ page }) => {
    const { questions, answers } = buildForm();
    const form = await createQuestionnaire(questions);
    await submitResponse(form.id, answers);
    await page.route(
      (url) => isLookup(url, form.id),
      (route) =>
        route.fulfill({
          status: 403,
          json: {
            detail:
              "You do not have permission to view questionnaire responses",
          },
        }),
    );

    await page.goto(fillUrl(form.id));
    await copyLastButton(page, form.title).click();

    await expectToast(
      page,
      "You do not have permission to view questionnaire responses",
    );
    await expect(complaintInput(page)).toHaveValue("");
  });

  test("keeps the form editable while it looks up, and leaving stays silent", async ({
    page,
  }) => {
    const { questions } = buildForm();
    const form = await createQuestionnaire(questions);
    // The lookup never answers.
    await page.route(
      (url) => isLookup(url, form.id),
      () => {},
    );

    await page.goto(fillUrl(form.id));
    await copyLastButton(page, form.title).click();
    await expect(copyLastButton(page, form.title)).toBeDisabled();
    await expect(complaintInput(page)).toBeEditable();

    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.waitForURL(`**/encounter/${getEncounterId()}/updates`);
    await expect(page.getByText(/Couldn't load the last/)).toHaveCount(0);
  });

  test("a copy still loading when Save starts never lands", async ({
    page,
  }) => {
    const { questions, answers } = buildForm();
    const form = await createQuestionnaire(questions);
    await submitResponse(form.id, answers);
    let answerLookup = () => {};
    const lookupHeld = new Promise<void>((resolve) => {
      answerLookup = resolve;
    });
    await page.route(
      (url) => isLookup(url, form.id),
      async (route) => {
        await lookupHeld;
        await route.continue().catch(() => {});
      },
    );
    let finishSave = () => {};
    const saveHeld = new Promise<void>((resolve) => {
      finishSave = resolve;
    });
    await page.route("**/api/v1/batch_requests/", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await saveHeld;
      await route.fulfill({ status: 200, json: { results: [] } });
    });

    await page.goto(fillUrl(form.id));
    await complaintInput(page).fill("Typed by hand");
    await copyLastButton(page, form.title).click();
    const lookupAborted = page.waitForEvent("requestfailed", (request) =>
      isLookup(new URL(request.url()), form.id),
    );
    await page.getByRole("button", { name: "Save Changes" }).click();

    await lookupAborted;
    answerLookup();
    await expect(complaintInput(page)).toHaveValue("Typed by hand");
    await expect(page.getByText(/^Copied .+ answers from/)).toHaveCount(0);
    finishSave();
    await expectToast(page, "Questionnaire submitted successfully");
  });

  test("gives up on a lookup that does not answer", async ({ page }) => {
    const { questions } = buildForm();
    const form = await createQuestionnaire(questions);
    await page.route(
      (url) => isLookup(url, form.id),
      () => {},
    );
    await page.clock.install();

    await page.goto(fillUrl(form.id));
    await copyLastButton(page, form.title).click();
    await page.clock.fastForward(10_000);

    await expectToast(
      page,
      `Couldn't load the last ${form.title} response. Try again.`,
    );
    await expect(copyLastButton(page, form.title)).toBeEnabled();
  });
});
