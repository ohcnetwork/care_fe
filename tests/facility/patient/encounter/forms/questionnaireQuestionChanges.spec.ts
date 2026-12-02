import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createStudioQuestionnaire,
  openQuestionnaireStudio,
  saveStudioChanges,
  studioOutline,
  studioQuestion,
  type StudioQuestion,
} from "tests/helper/questionnaireStudio";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast, selectFromValueSet } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

interface SubmittedResult {
  question_id: string;
  values: { value?: string }[];
}

/**
 * An active questionnaire made of `questions`, and a fresh encounter to
 * fill it on, so each test's submissions stay its own.
 */
async function setUpForm(questions: StudioQuestion[]) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const questionnaire = await createStudioQuestionnaire({
    title: `QV2 Question Changes ${stamp}`,
    slug: `qv2-question-changes-${stamp}`,
    status: "active",
    questions,
  });
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  return {
    id: questionnaire.id,
    fillPath: `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/${questionnaire.id}`,
  };
}

/** Records the answers of every submission of questionnaire `id`. */
function trackSubmissions(page: Page, id: string): SubmittedResult[][] {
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
function submittedValues(
  results: SubmittedResult[] | undefined,
  question: StudioQuestion,
) {
  return results
    ?.find(({ question_id }) => question_id === question.id)
    ?.values.map(({ value }) => value);
}

/** Opens `question` in the studio of questionnaire `id`. */
async function editInStudio(
  page: Page,
  id: string,
  question: StudioQuestion,
): Promise<void> {
  await openQuestionnaireStudio(page, id);
  await studioOutline(page)
    .getByRole("button", { name: question.text, exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Question Title" }),
  ).toHaveValue(question.text);
}

async function setBehaviour(
  page: Page,
  name: "Required" | "Repeatable" | "Read only",
  checked: boolean,
): Promise<void> {
  const toggle = page.getByRole("checkbox", { name, exact: true });
  await toggle.setChecked(checked);
  await expect(toggle).toHaveAttribute("aria-checked", String(checked));
}

async function openEncounterForm(
  page: Page,
  fillPath: string,
  question: StudioQuestion,
): Promise<void> {
  await page.goto(fillPath);
  await expect(questionBlock(page, question.text)).toHaveCount(1);
}

async function submitEncounterForm(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
}

async function expectSubmitted(page: Page): Promise<void> {
  await expectToast(page, "Questionnaire submitted successfully");
  await page.waitForURL(/\/updates$/);
}

/**
 * What a question change saved in the studio does to the encounter form
 * that fills it: each setting is saved, then the form is filled and
 * submitted on a real encounter. The studio's Preview can't show this —
 * required answers are only checked when an encounter form is submitted.
 */
test.describe("Questionnaire v2 question changes in encounters", () => {
  test("Required blocks submitting the question blank, and unticking it lets the form submit", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(6);
    const target = studioQuestion(`Allergy check ${stamp}`);
    const note = studioQuestion(`Visit note ${stamp}`);
    const form = await setUpForm([target, note]);
    const submissions = trackSubmissions(page, form.id);
    const targetBlock = questionBlock(page, target.text);

    await test.step("Studio: tick Required and save", async () => {
      await editInStudio(page, form.id, target);
      await setBehaviour(page, "Required", true);
      await saveStudioChanges(page);
    });

    await test.step("Encounter: submitting it blank shows the required error and sends nothing", async () => {
      await openEncounterForm(page, form.fillPath, target);
      await questionBlock(page, note.text)
        .getByRole("textbox")
        .fill("Seen today");
      await submitEncounterForm(page);
      await expect(
        targetBlock.getByText("This field is required", { exact: true }),
      ).toBeVisible();
      expect(submissions).toHaveLength(0);
    });

    await test.step("Encounter: answering it submits the answer", async () => {
      await targetBlock.getByRole("textbox").fill("No known allergies");
      await expect(
        targetBlock.getByText("This field is required", { exact: true }),
      ).toBeHidden();
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submittedValues(submissions.at(-1), target)).toEqual([
        "No known allergies",
      ]);
    });

    await test.step("Studio: untick Required and save", async () => {
      await editInStudio(page, form.id, target);
      await setBehaviour(page, "Required", false);
      await saveStudioChanges(page);
    });

    await test.step("Encounter: the same blank question no longer blocks the submit", async () => {
      await openEncounterForm(page, form.fillPath, target);
      await questionBlock(page, note.text)
        .getByRole("textbox")
        .fill("Seen again");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submissions).toHaveLength(2);
      expect(submittedValues(submissions.at(-1), target)).toBeUndefined();
      expect(submittedValues(submissions.at(-1), note)).toEqual(["Seen again"]);
    });
  });

  test("Read only locks the question on the encounter form, and unticking it makes it answerable", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(6);
    const target = studioQuestion(`Triage category ${stamp}`);
    const note = studioQuestion(`Visit note ${stamp}`);
    const form = await setUpForm([target, note]);
    const submissions = trackSubmissions(page, form.id);
    const targetInput = questionBlock(page, target.text).getByRole("textbox");

    await test.step("Studio: tick Read only and save", async () => {
      await editInStudio(page, form.id, target);
      await setBehaviour(page, "Read only", true);
      await saveStudioChanges(page);
    });

    await test.step("Encounter: the question is shown but can't be answered", async () => {
      await openEncounterForm(page, form.fillPath, target);
      await expect(targetInput).toBeVisible();
      await expect(targetInput).toBeDisabled();
      await questionBlock(page, note.text)
        .getByRole("textbox")
        .fill("Seen today");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submittedValues(submissions.at(-1), target)).toBeUndefined();
    });

    await test.step("Studio: untick Read only and save", async () => {
      await editInStudio(page, form.id, target);
      await setBehaviour(page, "Read only", false);
      await saveStudioChanges(page);
    });

    await test.step("Encounter: the question takes an answer, which is submitted", async () => {
      await openEncounterForm(page, form.fillPath, target);
      await expect(targetInput).toBeEnabled();
      await targetInput.fill("Urgent");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submittedValues(submissions.at(-1), target)).toEqual(["Urgent"]);
    });
  });

  test("Repeatable lets the encounter form submit several answers, and unticking it takes that away", async ({
    page,
  }) => {
    test.slow();
    const target = studioQuestion(
      `Presenting complaint ${faker.string.alphanumeric(6)}`,
    );
    const form = await setUpForm([target]);
    const submissions = trackSubmissions(page, form.id);
    const targetBlock = questionBlock(page, target.text);
    const addAnother = targetBlock.getByRole("button", {
      name: "Add Another",
      exact: true,
    });

    await test.step("Studio: tick Repeatable and save", async () => {
      await editInStudio(page, form.id, target);
      await setBehaviour(page, "Repeatable", true);
      await saveStudioChanges(page);
    });

    await test.step("Encounter: Add Another adds a second answer and both are submitted", async () => {
      await openEncounterForm(page, form.fillPath, target);
      const inputs = targetBlock.getByRole("textbox");
      await expect(inputs).toHaveCount(1);
      await addAnother.click();
      await expect(inputs).toHaveCount(2);
      await inputs.nth(0).fill("Fever");
      await inputs.nth(1).fill("Cough");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submittedValues(submissions.at(-1), target)).toEqual([
        "Fever",
        "Cough",
      ]);
    });

    await test.step("Studio: untick Repeatable and save", async () => {
      await editInStudio(page, form.id, target);
      await setBehaviour(page, "Repeatable", false);
      await saveStudioChanges(page);
    });

    await test.step("Encounter: only one answer can be given", async () => {
      await openEncounterForm(page, form.fillPath, target);
      await expect(targetBlock.getByRole("textbox")).toHaveCount(1);
      await expect(addAnother).toHaveCount(0);
      await targetBlock.getByRole("textbox").fill("Headache");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submittedValues(submissions.at(-1), target)).toEqual(["Headache"]);
    });
  });

  test("a type change shows the new type's input with nothing left from the old one, keeping the title and helper text", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(6);
    const helper = `Ask the patient ${stamp}`;
    const target = studioQuestion(`Pain level ${stamp}`, "choice", {
      description: helper,
      answer_option: [{ value: "Mild" }, { value: "Severe" }],
    });
    const form = await setUpForm([target]);
    const submissions = trackSubmissions(page, form.id);
    const targetBlock = questionBlock(page, target.text);
    const typePicker = page.getByRole("combobox", {
      name: "Question Type",
      exact: true,
    });

    async function pickType(type: string, name: string): Promise<void> {
      await typePicker.click();
      await page
        .locator(`[data-slot="command-item"][data-value="${type}"]`)
        .click();
      await expect(typePicker).toContainText(name);
    }

    await test.step("Encounter: the saved Choice question offers its options", async () => {
      await openEncounterForm(page, form.fillPath, target);
      await expect(targetBlock.getByRole("radio")).toHaveCount(2);
      await expect(targetBlock.getByText(helper)).toBeVisible();
    });

    await test.step("Studio: change it to Integer with a unit and save", async () => {
      await editInStudio(page, form.id, target);
      await pickType("integer", "Integer");
      const unit = page.getByRole("combobox", { name: "Unit", exact: true });
      await selectFromValueSet(page, unit, { search: "milligram" });
      await expect(unit).toContainText("milligram");
      await saveStudioChanges(page);
    });

    await test.step("Encounter: a number input with the unit replaces the options", async () => {
      await openEncounterForm(page, form.fillPath, target);
      await expect(targetBlock.getByRole("spinbutton")).toHaveCount(1);
      await expect(targetBlock.getByRole("radio")).toHaveCount(0);
      await expect(targetBlock.getByText("(mg)")).toBeVisible();
      await expect(targetBlock.getByText(helper)).toBeVisible();
      await targetBlock.getByRole("spinbutton").fill("7");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submittedValues(submissions.at(-1), target)).toEqual(["7"]);
    });

    await test.step("Studio: change it to String and save", async () => {
      await editInStudio(page, form.id, target);
      await pickType("string", "String");
      await saveStudioChanges(page);
    });

    await test.step("Encounter: a text input without the unit replaces the number", async () => {
      await openEncounterForm(page, form.fillPath, target);
      await expect(targetBlock.getByRole("textbox")).toHaveCount(1);
      await expect(targetBlock.getByRole("spinbutton")).toHaveCount(0);
      await expect(targetBlock.getByRole("radio")).toHaveCount(0);
      await expect(targetBlock.getByText("(mg)")).toHaveCount(0);
      await expect(targetBlock.getByText(helper)).toBeVisible();
      await targetBlock.getByRole("textbox").fill("Dull ache");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submittedValues(submissions.at(-1), target)).toEqual([
        "Dull ache",
      ]);
    });
  });
});
