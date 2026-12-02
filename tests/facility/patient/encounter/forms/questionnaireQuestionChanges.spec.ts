import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fillDraftCount } from "tests/helper/fillDrafts";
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

/** A question as created through the API, with the answer-source fields
 *  some types need. */
type FormQuestion = StudioQuestion & {
  answer_value_set?: { slug: string };
  unit?: { system: string; code: string; display: string };
};

function formQuestion(
  text: string,
  type: string,
  extra: Partial<FormQuestion> = {},
): FormQuestion {
  return { ...studioQuestion(text, type), ...extra };
}

/** One answer input kind on the encounter form. */
interface InputKind {
  type: string;
  extra?: Partial<FormQuestion>;
  /** Every control that takes this kind's answer. */
  controls: (block: Locator) => Locator;
  answer: (block: Locator, page: Page) => Promise<void>;
}

/** Picks today in the block's first empty date picker. */
async function pickToday(block: Locator, page: Page): Promise<void> {
  const emptyPickers = block.getByRole("button", {
    name: "Pick a date",
    exact: true,
  });
  const before = await emptyPickers.count();
  await emptyPickers.first().click();
  await page.locator('[role="gridcell"][data-today] button').click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("grid")).toHaveCount(0);
  await expect(emptyPickers).toHaveCount(before - 1);
}

/** Every input kind other than the String the other tests use. */
const INPUT_KINDS: InputKind[] = [
  {
    type: "boolean",
    controls: (block) => block.getByRole("radio"),
    answer: (block) =>
      block.getByRole("radio", { name: "Yes", exact: true }).click(),
  },
  {
    type: "choice",
    extra: { answer_option: [{ value: "Mild" }, { value: "Severe" }] },
    controls: (block) => block.getByRole("radio"),
    answer: (block) =>
      block.getByRole("radio", { name: "Mild", exact: true }).click(),
  },
  {
    type: "date",
    controls: (block) =>
      block.getByRole("button", { name: "Pick a date", exact: true }),
    answer: pickToday,
  },
  {
    type: "dateTime",
    controls: (block) =>
      block
        .getByRole("button", { name: "Pick a date", exact: true })
        .or(block.locator('input[type="time"]')),
    answer: async (block, page) => {
      await pickToday(block, page);
      await block.locator('input[type="time"]').fill("09:30");
    },
  },
  {
    type: "time",
    controls: (block) => block.locator('input[type="time"]'),
    answer: (block) => block.locator('input[type="time"]').fill("14:15"),
  },
  {
    type: "integer",
    controls: (block) => block.getByRole("spinbutton"),
    answer: (block) => block.getByRole("spinbutton").fill("42"),
  },
  {
    type: "decimal",
    controls: (block) => block.getByRole("spinbutton"),
    answer: (block) => block.getByRole("spinbutton").fill("37.5"),
  },
  {
    type: "quantity",
    extra: {
      answer_value_set: { slug: "e2e-dose-units" },
      unit: {
        system: "http://unitsofmeasure.org",
        code: "mg",
        display: "milligram",
      },
    },
    controls: (block) =>
      block.getByRole("spinbutton").or(block.getByRole("radio")),
    answer: (block) => block.getByRole("spinbutton").fill("250"),
  },
  {
    type: "text",
    controls: (block) => block.getByRole("textbox"),
    answer: (block) => block.getByRole("textbox").fill("Started yesterday"),
  },
  {
    type: "url",
    controls: (block) => block.getByRole("textbox"),
    answer: (block) =>
      block.getByRole("textbox").fill("https://example.org/report"),
  },
];

/** One question per input kind, titled by its type. */
function inputKindQuestions(stamp: string) {
  return INPUT_KINDS.map((kind) => ({
    kind,
    question: formQuestion(`${kind.type} ${stamp}`, kind.type, kind.extra),
  }));
}

async function expectAllDisabled(controls: Locator): Promise<void> {
  const count = await controls.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index++) {
    await expect(controls.nth(index)).toBeDisabled();
  }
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

/** Ticks `name` on each of `questions` in the studio, then saves once. */
async function setBehaviourOnEach(
  page: Page,
  id: string,
  questions: StudioQuestion[],
  name: "Required" | "Repeatable" | "Read only",
): Promise<void> {
  await openQuestionnaireStudio(page, id);
  for (const question of questions) {
    await studioOutline(page)
      .getByRole("button", { name: question.text, exact: true })
      .click();
    await expect(
      page.getByRole("textbox", { name: "Question Title" }),
    ).toHaveValue(question.text);
    await setBehaviour(page, name, true);
  }
  await saveStudioChanges(page);
}

/** Picks the selected question's type by its row in the type picker. */
async function pickType(page: Page, type: string, name: string) {
  const typePicker = page.getByRole("combobox", {
    name: "Question Type",
    exact: true,
  });
  await typePicker.click();
  await page
    .locator(`[data-slot="command-item"][data-value="${type}"]`)
    .click();
  await expect(typePicker).toContainText(name);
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

    await test.step("Encounter: the saved Choice question offers its options", async () => {
      await openEncounterForm(page, form.fillPath, target);
      await expect(targetBlock.getByRole("radio")).toHaveCount(2);
      await expect(targetBlock.getByText(helper)).toBeVisible();
    });

    await test.step("Studio: change it to Integer with a unit and save", async () => {
      await editInStudio(page, form.id, target);
      await pickType(page, "integer", "Integer");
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
      await pickType(page, "string", "String");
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

  test("Required on every other input kind blocks a blank submit, and each answer then submits", async ({
    page,
  }) => {
    test.slow();
    const kinds = inputKindQuestions(faker.string.alphanumeric(6));
    const questions = kinds.map(({ question }) => question);
    const form = await setUpForm(questions);
    const submissions = trackSubmissions(page, form.id);

    await test.step("Studio: tick Required on each question and save", async () => {
      await setBehaviourOnEach(page, form.id, questions, "Required");
    });

    await test.step("Encounter: submitting blank flags every question and sends nothing", async () => {
      await openEncounterForm(page, form.fillPath, questions[0]);
      await submitEncounterForm(page);
      for (const question of questions) {
        await expect(
          questionBlock(page, question.text).getByText(
            "This field is required",
            { exact: true },
          ),
          question.type,
        ).toBeVisible();
      }
      expect(submissions).toHaveLength(0);
    });

    await test.step("Encounter: answering each clears its error, and every answer is submitted", async () => {
      for (const { kind, question } of kinds) {
        const block = questionBlock(page, question.text);
        await kind.answer(block, page);
        await expect(
          block.getByText("This field is required", { exact: true }),
          question.type,
        ).toBeHidden();
      }
      await submitEncounterForm(page);
      await expectSubmitted(page);
      for (const question of questions) {
        expect(
          submittedValues(submissions.at(-1), question),
          question.type,
        ).toHaveLength(1);
      }
    });
  });

  test("Read only disables every other input kind, and none of them is submitted", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(6);
    const kinds = inputKindQuestions(stamp);
    const questions = kinds.map(({ question }) => question);
    const note = studioQuestion(`Visit note ${stamp}`);
    const form = await setUpForm([...questions, note]);
    const submissions = trackSubmissions(page, form.id);

    await test.step("Studio: tick Read only on each question and save", async () => {
      await setBehaviourOnEach(page, form.id, questions, "Read only");
    });

    await test.step("Encounter: every control of every locked question is disabled", async () => {
      await openEncounterForm(page, form.fillPath, questions[0]);
      for (const { kind, question } of kinds) {
        await expectAllDisabled(
          kind.controls(questionBlock(page, question.text)),
        );
      }
    });

    await test.step("Encounter: only the open question is submitted", async () => {
      await questionBlock(page, note.text)
        .getByRole("textbox")
        .fill("Seen today");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submissions.at(-1)?.map(({ question_id }) => question_id)).toEqual(
        [note.id],
      );
    });
  });

  test("Repeatable turns fixed Choice options into a multi-select and gives other kinds Add Another", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(6);
    const quantityExtra = INPUT_KINDS.find(
      ({ type }) => type === "quantity",
    )?.extra;
    const symptoms = formQuestion(`Symptoms ${stamp}`, "choice", {
      answer_option: [{ value: "Fever" }, { value: "Cough" }],
    });
    const episodes = formQuestion(`Episodes ${stamp}`, "integer");
    const doseTimes = formQuestion(`Dose times ${stamp}`, "time");
    const doses = formQuestion(`Doses ${stamp}`, "quantity", quantityExtra);
    const visits = formQuestion(`Visit dates ${stamp}`, "date");
    const questions = [symptoms, episodes, doseTimes, doses, visits];
    const form = await setUpForm(questions);
    const submissions = trackSubmissions(page, form.id);

    /** Adds a second entry to the question and returns its controls. */
    async function secondEntry(question: StudioQuestion, controls: string) {
      const block = questionBlock(page, question.text);
      const inputs = block.locator(controls);
      await expect(inputs).toHaveCount(1);
      await block
        .getByRole("button", { name: "Add Another", exact: true })
        .click();
      await expect(inputs).toHaveCount(2);
      return inputs;
    }

    await test.step("Studio: tick Repeatable on each question and save", async () => {
      await setBehaviourOnEach(page, form.id, questions, "Repeatable");
    });

    await test.step("Encounter: Choice options become checkboxes, so both can be picked", async () => {
      await openEncounterForm(page, form.fillPath, symptoms);
      const block = questionBlock(page, symptoms.text);
      await expect(block.getByRole("radio")).toHaveCount(0);
      await expect(
        block.getByRole("button", { name: "Add Another", exact: true }),
      ).toHaveCount(0);
      for (const name of ["Fever", "Cough"]) {
        await block.getByRole("checkbox", { name, exact: true }).click();
        await expect(
          block.getByRole("checkbox", { name, exact: true }),
        ).toBeChecked();
      }
    });

    await test.step("Encounter: Integer, Time, Quantity and Date each take a second entry", async () => {
      const counts = await secondEntry(episodes, 'input[type="number"]');
      await counts.nth(0).fill("1");
      await counts.nth(1).fill("2");
      const times = await secondEntry(doseTimes, 'input[type="time"]');
      await times.nth(0).fill("08:00");
      await times.nth(1).fill("20:00");
      const amounts = await secondEntry(doses, 'input[type="number"]');
      await amounts.nth(0).fill("100");
      await amounts.nth(1).fill("200");
      const visitBlock = questionBlock(page, visits.text);
      await secondEntry(visits, 'button:has-text("Pick a date")');
      await pickToday(visitBlock, page);
      await pickToday(visitBlock, page);
    });

    await test.step("Submit sends every entry", async () => {
      await submitEncounterForm(page);
      await expectSubmitted(page);
      const results = submissions.at(-1);
      expect(submittedValues(results, symptoms)).toEqual(["Fever", "Cough"]);
      expect(submittedValues(results, episodes)).toEqual(["1", "2"]);
      expect(submittedValues(results, doseTimes)).toEqual([
        "08:00:00",
        "20:00:00",
      ]);
      expect(submittedValues(results, doses)).toEqual(["100", "200"]);
      expect(submittedValues(results, visits)).toHaveLength(2);
    });
  });

  test("Required and Read only still apply on the encounter after the question's type changes", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(6);
    const rate = studioQuestion(`Breaths per minute ${stamp}`);
    const consent = studioQuestion(`Consent ${stamp}`);
    const note = studioQuestion(`Visit note ${stamp}`);
    const form = await setUpForm([rate, consent, note]);
    const submissions = trackSubmissions(page, form.id);
    const rateBlock = questionBlock(page, rate.text);

    await test.step("Studio: tick the flag first, then change the type, and save", async () => {
      await editInStudio(page, form.id, rate);
      await setBehaviour(page, "Required", true);
      await pickType(page, "integer", "Integer");
      await studioOutline(page)
        .getByRole("button", { name: consent.text, exact: true })
        .click();
      await setBehaviour(page, "Read only", true);
      await pickType(page, "choice", "Choice");
      const options = page.getByPlaceholder("Option Value");
      for (const [index, value] of ["Given", "Refused"].entries()) {
        await page.getByRole("button", { name: "Add Option" }).click();
        await options.nth(index).fill(value);
      }
      await saveStudioChanges(page);
    });

    await test.step("Encounter: the new Choice input is locked and the new Integer one is required", async () => {
      await openEncounterForm(page, form.fillPath, rate);
      await expect(
        questionBlock(page, consent.text).getByRole("radio"),
      ).toHaveCount(2);
      await expectAllDisabled(
        questionBlock(page, consent.text).getByRole("radio"),
      );
      await questionBlock(page, note.text)
        .getByRole("textbox")
        .fill("Seen today");
      await submitEncounterForm(page);
      await expect(
        rateBlock.getByText("This field is required", { exact: true }),
      ).toBeVisible();
      expect(submissions).toHaveLength(0);
    });

    await test.step("Encounter: answering the number submits it, and nothing for the locked choice", async () => {
      await rateBlock.getByRole("spinbutton").fill("18");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submittedValues(submissions.at(-1), rate)).toEqual(["18"]);
      expect(submittedValues(submissions.at(-1), consent)).toBeUndefined();
    });
  });

  test("a draft started before a type change restores the answers that still fit and names the one it drops", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(6);
    const pain = formQuestion(`Pain level ${stamp}`, "choice", {
      answer_option: [{ value: "Mild" }, { value: "Severe" }],
    });
    const side = formQuestion(`Side ${stamp}`, "choice", {
      answer_option: [{ value: "Left" }, { value: "Right" }],
    });
    const note = studioQuestion(`Visit note ${stamp}`);
    const form = await setUpForm([pain, side, note]);
    const submissions = trackSubmissions(page, form.id);

    await test.step("Encounter: answer all three without submitting, so a draft is kept", async () => {
      await openEncounterForm(page, form.fillPath, pain);
      await questionBlock(page, pain.text)
        .getByRole("radio", { name: "Mild", exact: true })
        .click();
      await questionBlock(page, side.text)
        .getByRole("radio", { name: "Left", exact: true })
        .click();
      await questionBlock(page, note.text)
        .getByRole("textbox")
        .fill("Seen today");
      await expect.poll(() => fillDraftCount(page)).toBe(1);
    });

    await test.step("Studio: change Pain level to Integer and Side to String, and save", async () => {
      await editInStudio(page, form.id, pain);
      await pickType(page, "integer", "Integer");
      await studioOutline(page)
        .getByRole("button", { name: side.text, exact: true })
        .click();
      await pickType(page, "string", "String");
      await saveStudioChanges(page);
    });

    await test.step("Encounter: the restore prompt names the answer whose type changed", async () => {
      await openEncounterForm(page, form.fillPath, pain);
      await expect(
        page.getByText(
          "1 answer couldn't be restored because the questionnaire changed:",
        ),
      ).toBeVisible();
      await expect(
        page.getByText(`${pain.text} — the question's type changed`),
      ).toBeVisible();
      await expect(page.getByText(`${side.text} —`)).toHaveCount(0);
    });

    await test.step("Resume keeps the choice that still fits as text, and the note", async () => {
      await page.getByRole("button", { name: "Resume", exact: true }).click();
      await expect(
        questionBlock(page, side.text).getByRole("textbox"),
      ).toHaveValue("Left");
      await expect(
        questionBlock(page, note.text).getByRole("textbox"),
      ).toHaveValue("Seen today");
      await expect(
        questionBlock(page, pain.text).getByRole("spinbutton"),
      ).toHaveValue("");
      await submitEncounterForm(page);
      await expectSubmitted(page);
      expect(submittedValues(submissions.at(-1), side)).toEqual(["Left"]);
      expect(submittedValues(submissions.at(-1), pain)).toBeUndefined();
    });
  });
});
