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

function buildQuestions() {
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
  };
  const questions = [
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
        { value: "Mild" },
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
  return { ids, questions };
}

async function createForm(questions: object[]) {
  const title = `Copy last ${Date.now()}`;
  const res = await fetch(`${apiBaseUrl()}/api/v1/questionnaire/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      title,
      slug: `copy-last-${crypto.randomUUID().slice(0, 8)}`,
      version: "1.0",
      status: "active",
      subject_type: "encounter",
      auth_context: "instance",
      organizations: [],
      questions,
    }),
  });
  if (!res.ok) {
    throw new Error(`questionnaire create: ${res.status} ${await res.text()}`);
  }
  const { id } = (await res.json()) as { id: string };
  return { id, title };
}

/** Submits a response the way the fill page does (values already formatted
 *  for the wire), so it becomes the questionnaire's latest response. */
async function submitResponse(
  questionnaireId: string,
  results: SubmitResult[],
) {
  const res = await fetch(
    `${apiBaseUrl()}/api/v1/questionnaire/${questionnaireId}/submit/`,
    {
      method: "POST",
      headers: adminApiHeaders(),
      body: JSON.stringify({
        resource_id: getEncounterId(),
        encounter: getEncounterId(),
        patient: getPatientId(),
        results,
      }),
    },
  );
  if (!res.ok) {
    throw new Error(`questionnaire submit: ${res.status} ${await res.text()}`);
  }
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

const copyLastButton = (page: Page) =>
  page.getByRole("button", { name: "Copy Last", exact: true });

/** The questionnaire's responses on the fixture patient, newest first, as
 *  the backend stored them. */
async function listResponses(questionnaireId: string) {
  const res = await fetch(
    `${apiBaseUrl()}/api/v1/patient/${getPatientId()}/questionnaire_response/?questionnaire=${questionnaireId}&limit=1`,
    { headers: adminApiHeaders() },
  );
  if (!res.ok) {
    throw new Error(`response list: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as {
    count: number;
    results: { responses: SubmitResult[] }[];
  };
}

/** Key the results by question so order does not matter. */
function byQuestion(results: SubmitResult[]) {
  return Object.fromEntries(
    results.map(({ question_id, ...rest }) => [question_id, rest]),
  );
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
    await copyLastButton(page).click();

    await test.step("every answer type lands in its input", async () => {
      await expectToast(
        page,
        new RegExp(
          `Copied answers from the last ${form.title} form, submitted`,
        ),
      );
      await expect(
        questionBlock(page, "Chief complaint").getByRole("textbox"),
      ).toHaveValue("Headache");
      await expect(
        questionBlock(page, "Pain score").getByRole("spinbutton"),
      ).toHaveValue("6");
      await expect(
        questionBlock(page, "Patient stable").getByRole("radio", {
          name: "Yes",
          exact: true,
        }),
      ).toHaveAttribute("aria-checked", "true");
      await expect(
        questionBlock(page, "Severity").getByRole("radio", {
          name: "Moderate",
          exact: true,
        }),
      ).toHaveAttribute("aria-checked", "true");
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

  test("reports answers the changed questionnaire can no longer take", async ({
    page,
  }) => {
    const { ids, questions } = buildQuestions();
    const form = await createForm(questions);
    await submitResponse(form.id, lastResults(ids));

    // "Moderate" was removed from Severity after the last submission.
    await page.route(`**/api/v1/questionnaire/${form.id}/`, async (route) => {
      const response = await route.fetch();
      const definition = await response.json();
      await route.fulfill({
        response,
        json: {
          ...definition,
          questions: questions.map((question) =>
            question.id === ids.severity
              ? {
                  ...question,
                  answer_option: [{ value: "Mild" }, { value: "Severe" }],
                }
              : question,
          ),
        },
      });
    });

    await page.goto(fillUrl(form.id));
    await copyLastButton(page).click();

    await expectToast(
      page,
      "1 answer was not copied because the questionnaire has changed since.",
    );
    await expect(
      questionBlock(page, "Chief complaint").getByRole("textbox"),
    ).toHaveValue("Headache");
    const severity = questionBlock(page, "Severity");
    for (const name of ["Mild", "Severe"]) {
      await expect(
        severity.getByRole("radio", { name, exact: true }),
      ).toHaveAttribute("aria-checked", "false");
    }
  });
});
