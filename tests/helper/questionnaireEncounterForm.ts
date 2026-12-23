import { faker } from "@faker-js/faker";
import { expect, type Page } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createStudioQuestionnaire,
  studioQuestion,
  type StudioQuestion,
} from "tests/helper/questionnaireStudio";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Helpers for specs that save a questionnaire, fill it on a real encounter
 * and read back what was submitted.
 */

/** One answer of a submitted question, or one row of a repeating group. */
export interface SubmittedResult {
  question_id: string;
  values?: { value?: string }[];
  sub_results?: SubmittedResult[][];
}

/** A question as created through the API, with the answer-source fields
 *  some types need. */
export type FormQuestion = StudioQuestion & {
  answer_value_set?: { slug: string };
  unit?: { system: string; code: string; display: string };
};

export function formQuestion(
  text: string,
  type: string,
  extra: Partial<FormQuestion> = {},
): FormQuestion {
  return { ...studioQuestion(text, type), ...extra };
}

/** A quantity's units: the 3-unit `e2e-dose-units` set, milligram by default. */
export const QUANTITY_EXTRA: Partial<FormQuestion> = {
  answer_value_set: { slug: "e2e-dose-units" },
  unit: {
    system: "http://unitsofmeasure.org",
    code: "mg",
    display: "milligram",
  },
};
export const DOSE_UNIT_COUNT = 3;

/**
 * An active questionnaire made of `questions`, and a fresh encounter to
 * fill it on, so each test's submissions stay its own.
 */
export async function setUpForm(
  questions: StudioQuestion[],
  titlePrefix = "QV2 Question Changes",
) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const title = `${titlePrefix} ${stamp}`;
  const questionnaire = await createStudioQuestionnaire({
    title,
    slug: `${titlePrefix.toLowerCase().replace(/\W+/g, "-")}-${stamp}`,
    status: "active",
    questions,
  });
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  return {
    id: questionnaire.id,
    title,
    fillPath: `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/${questionnaire.id}`,
  };
}

/** Records the answers of every submission of questionnaire `id`. */
export function trackSubmissions(page: Page, id: string): SubmittedResult[][] {
  const submissions: SubmittedResult[][] = [];
  page.on("request", (request) => {
    if (
      request.method() !== "POST" ||
      !request.url().includes("/api/v1/batch_requests/")
    )
      return;
    const { requests } = request.postDataJSON() as {
      requests: { url: string; body: { results?: SubmittedResult[] } }[];
    };
    const submit = requests.find(({ url }) =>
      url.includes(`/questionnaire/${id}/submit/`),
    );
    if (submit) submissions.push(submit.body.results ?? []);
  });
  return submissions;
}

/** The submitted values of `question`, or undefined when it was left out. */
export function submittedValues(
  results: SubmittedResult[] | undefined,
  question: StudioQuestion,
) {
  return results
    ?.find(({ question_id }) => question_id === question.id)
    ?.values?.map(({ value }) => value);
}

/** The submitted rows of repeating group `group`, or undefined when it has none. */
export function submittedRows(
  results: SubmittedResult[] | undefined,
  group: StudioQuestion,
) {
  return results?.find(({ question_id }) => question_id === group.id)
    ?.sub_results;
}

export async function openEncounterForm(
  page: Page,
  fillPath: string,
  question: StudioQuestion,
): Promise<void> {
  await page.goto(fillPath);
  await expect(questionBlock(page, question.text)).toHaveCount(1);
}

export async function expectSubmitted(page: Page): Promise<void> {
  await expectToast(page, "Questionnaire submitted successfully");
  await page.waitForURL(/\/updates$/);
}
