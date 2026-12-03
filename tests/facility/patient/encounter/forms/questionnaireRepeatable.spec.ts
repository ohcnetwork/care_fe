import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fillDraftCount } from "tests/helper/fillDrafts";
import { pickCalendarDay, submitForm } from "tests/helper/questionnaire";
import {
  expectSubmitted,
  formQuestion,
  QUANTITY_EXTRA,
  setUpForm,
  submittedRows,
  submittedValues,
  trackSubmissions,
  type FormQuestion,
  type SubmittedResult,
} from "tests/helper/questionnaireEncounterForm";
import {
  setBehaviourOnEach,
  setBehaviours,
  studioQuestion,
  type StudioQuestion,
} from "tests/helper/questionnaireStudio";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

/** How one answer is submitted, and how a response card shows it. */
interface Answer {
  submitted: string;
  shown: string | RegExp;
}

const CHOICES = [{ value: "Mild" }, { value: "Severe" }];

/** A quantity as a response card shows it: the amount, the unit code, then
 *  the unit's display. */
const quantityShown = (amount: string) =>
  new RegExp(`${amount}\\s*mg\\s*milligram`);

/** How a date picker is opened: a click, or Enter for one another control
 *  covers. */
type PickerOpen = "click" | "keyboard";

/** Picks a day in the block's first empty date picker and types a time into
 *  `time`: the typed 24-hour time, and how a card shows it. */
async function answerDateTime(
  block: Locator,
  page: Page,
  day: "today" | "other",
  time: Locator,
  [typed, shownTime]: [string, string],
  open: PickerOpen = "click",
): Promise<Answer> {
  const picked = await pickCalendarDay(block, page, day, open);
  await time.fill(typed);
  return {
    submitted: new Date(`${picked.iso}T${typed}:00`).toISOString(),
    shown: `${shownTime}; ${picked.shown}`,
  };
}

/** One answer type inside a group: `answer` fills the question with answer
 *  `variant`, so two rows can hold different answers. */
interface TypeCase {
  type: string;
  extra?: Partial<FormQuestion>;
  answer: (
    block: Locator,
    page: Page,
    variant: 0 | 1,
    open: PickerOpen,
  ) => Promise<Answer>;
}

function typedCase(
  type: string,
  role: "textbox" | "spinbutton",
  values: [string, string],
): TypeCase {
  return {
    type,
    answer: async (block, _page, variant) => {
      await block.getByRole(role).fill(values[variant]);
      return { submitted: values[variant], shown: values[variant] };
    },
  };
}

/** Every answer type a question can take; Display and Structured take none. */
const EVERY_TYPE: TypeCase[] = [
  typedCase("string", "textbox", ["Left forearm", "Right shin"]),
  typedCase("text", "textbox", ["Healing well", "Some redness"]),
  typedCase("url", "textbox", [
    "https://example.org/photo-1",
    "https://example.org/photo-2",
  ]),
  typedCase("integer", "spinbutton", ["2", "4"]),
  typedCase("decimal", "spinbutton", ["1.5", "3.25"]),
  {
    type: "boolean",
    answer: async (block, _page, variant) => {
      const name = variant === 0 ? "Yes" : "No";
      await block.getByRole("radio", { name, exact: true }).click();
      return { submitted: String(variant === 0), shown: name };
    },
  },
  {
    type: "date",
    answer: async (block, page, variant, open) => {
      const picked = await pickCalendarDay(
        block,
        page,
        variant === 0 ? "today" : "other",
        open,
      );
      return { submitted: picked.iso, shown: picked.shown };
    },
  },
  {
    type: "dateTime",
    answer: (block, page, variant, open) =>
      answerDateTime(
        block,
        page,
        variant === 0 ? "today" : "other",
        block.locator('input[type="time"]'),
        variant === 0 ? ["08:30", "08:30 AM"] : ["20:45", "08:45 PM"],
        open,
      ),
  },
  {
    type: "time",
    answer: async (block, _page, variant) => {
      const time = variant === 0 ? "09:15" : "21:40";
      await block.locator('input[type="time"]').fill(time);
      return { submitted: `${time}:00`, shown: time };
    },
  },
  {
    type: "choice",
    extra: { answer_option: CHOICES },
    answer: async (block, _page, variant) => {
      const { value } = CHOICES[variant];
      await block.getByRole("radio", { name: value, exact: true }).click();
      return { submitted: value, shown: value };
    },
  },
  {
    type: "quantity",
    extra: QUANTITY_EXTRA,
    answer: async (block, _page, variant) => {
      const amount = variant === 0 ? "100" : "250";
      await expect(
        block.getByRole("radio", { name: "milligram", exact: true }),
      ).toBeChecked();
      await block.getByRole("spinbutton").fill(amount);
      return { submitted: amount, shown: quantityShown(amount) };
    },
  },
];

/** One question per answer type, in `EVERY_TYPE` order, titled `${prefix} <type>`. */
function everyTypeQuestions(prefix: string): FormQuestion[] {
  return EVERY_TYPE.map(({ type, extra }) =>
    formQuestion(`${prefix} ${type}`, type, extra),
  );
}

/** Adds a second entry to a repeating question; `controls` matches one
 *  control per entry. */
async function addSecondEntry(block: Locator, controls: Locator) {
  await expect(controls).toHaveCount(1);
  await block.getByRole("button", { name: "Add Another", exact: true }).click();
  await expect(controls).toHaveCount(2);
  return controls;
}

/** A repeating question of one answer type, given two answers. */
interface RepeatCase {
  type: string;
  extra?: Partial<FormQuestion>;
  answerTwice: (block: Locator, page: Page) => Promise<Answer[]>;
}

function typedRepeatCase(
  type: string,
  role: "textbox" | "spinbutton",
  values: [string, string],
  shown: (value: string) => string | RegExp = (value) => value,
  extra?: Partial<FormQuestion>,
): RepeatCase {
  return {
    type,
    extra,
    answerTwice: async (block) => {
      const inputs = await addSecondEntry(block, block.getByRole(role));
      for (const [index, value] of values.entries()) {
        await inputs.nth(index).fill(value);
      }
      return values.map((value) => ({ submitted: value, shown: shown(value) }));
    },
  };
}

/** Every answer type the studio lets repeat: all but Boolean, Display and
 *  Structured. */
const REPEATABLE_TYPES: RepeatCase[] = [
  typedRepeatCase("string", "textbox", ["Fever", "Cough"]),
  typedRepeatCase("text", "textbox", ["Worse at night", "Eases with rest"]),
  typedRepeatCase("url", "textbox", [
    "https://example.org/scan-1",
    "https://example.org/scan-2",
  ]),
  typedRepeatCase("integer", "spinbutton", ["3", "5"]),
  typedRepeatCase("decimal", "spinbutton", ["37.5", "38.25"]),
  {
    type: "date",
    answerTwice: async (block, page) => {
      await addSecondEntry(
        block,
        block.getByRole("button", { name: "Pick a date", exact: true }),
      );
      const answers: Answer[] = [];
      for (const day of ["today", "other"] as const) {
        const picked = await pickCalendarDay(block, page, day);
        answers.push({ submitted: picked.iso, shown: picked.shown });
      }
      return answers;
    },
  },
  {
    type: "dateTime",
    answerTwice: async (block, page) => {
      const times = await addSecondEntry(
        block,
        block.locator('input[type="time"]'),
      );
      return [
        await answerDateTime(block, page, "today", times.nth(0), [
          "07:05",
          "07:05 AM",
        ]),
        await answerDateTime(block, page, "other", times.nth(1), [
          "19:50",
          "07:50 PM",
        ]),
      ];
    },
  },
  {
    type: "time",
    answerTwice: async (block) => {
      const times = await addSecondEntry(
        block,
        block.locator('input[type="time"]'),
      );
      const values = ["08:00", "20:30"];
      for (const [index, value] of values.entries()) {
        await times.nth(index).fill(value);
      }
      return values.map((value) => ({
        submitted: `${value}:00`,
        shown: value,
      }));
    },
  },
  {
    // Fixed options repeat as one multi-select instead of Add Another.
    type: "choice",
    extra: { answer_option: CHOICES },
    answerTwice: async (block) => {
      await expect(block.getByRole("checkbox")).toHaveCount(CHOICES.length);
      await expect(block.getByRole("radio")).toHaveCount(0);
      await expect(
        block.getByRole("button", { name: "Add Another", exact: true }),
      ).toHaveCount(0);
      for (const { value } of CHOICES) {
        await block.getByRole("checkbox", { name: value, exact: true }).click();
      }
      return CHOICES.map(({ value }) => ({ submitted: value, shown: value }));
    },
  },
  typedRepeatCase(
    "quantity",
    "spinbutton",
    ["100", "200"],
    quantityShown,
    QUANTITY_EXTRA,
  ),
];

/** The rows of a question's answers, as a card shows them: comma-separated. */
function joinedShown(answers: Answer[]): string | RegExp {
  if (answers.every(({ shown }) => typeof shown === "string")) {
    return answers.map(({ shown }) => shown).join(", ");
  }
  const parts = answers.map(({ shown }) =>
    typeof shown === "string"
      ? shown.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      : shown.source,
  );
  return new RegExp(`^${parts.join(",\\s*")}$`);
}

/** The repeating-group rows a fill-page block sits in, outermost first. */
type RowPath = readonly (readonly [group: StudioQuestion, row: number])[];

function pathAttribute(path: RowPath): string {
  return JSON.stringify(
    path.map(([group, rowIndex]) => ({ questionId: group.id, rowIndex })),
  );
}

/** A question's block on the fill page, in the rows of `path`. */
function questionAt(
  page: Page,
  question: StudioQuestion,
  path: RowPath,
): Locator {
  return page.locator(
    `[data-question-id="${question.id}"][data-response-path='${pathAttribute(path)}']`,
  );
}

/** A repeating group on the fill page, inside the rows of `path`. */
function repeatingGroupAt(
  page: Page,
  group: StudioQuestion,
  path: RowPath = [],
): Locator {
  return page.locator(
    `section[data-question-id="${group.id}"][data-response-path='${pathAttribute(path)}']`,
  );
}

/** A repeating group's own rows, without those of groups nested in them. */
function groupRows(group: Locator): Locator {
  return group.locator(":scope > [data-group-row]");
}

async function addGroupRows(group: Locator, count: number): Promise<void> {
  const addAnother = group
    .locator(":scope > button")
    .filter({ hasText: "Add Another" });
  for (let added = 0; added < count; added++) {
    const before = await groupRows(group).count();
    await addAnother.click();
    await expect(groupRows(group)).toHaveCount(before + 1);
  }
}

/** Answers every question of `everyTypeQuestions` in the rows of `path`. */
async function answerEveryType(
  page: Page,
  questions: FormQuestion[],
  path: RowPath,
  variant: 0 | 1,
  open: PickerOpen = "click",
): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (const [index, { answer }] of EVERY_TYPE.entries()) {
    const block = questionAt(page, questions[index], path);
    await block.scrollIntoViewIfNeeded();
    answers.push(await answer(block, page, variant, open));
  }
  return answers;
}

/** Each question of a submitted row holds exactly its one answer. */
function expectRowSubmitted(
  row: SubmittedResult[] | undefined,
  questions: FormQuestion[],
  answers: Answer[],
): void {
  for (const [index, question] of questions.entries()) {
    expect(submittedValues(row, question), question.text).toEqual([
      answers[index].submitted,
    ]);
  }
}

/** The questionnaire's card in the encounter overview's responses. */
function overviewCard(page: Page, title: string): Locator {
  return page
    .getByRole("region", { name: "Questionnaire Responses" })
    .locator('[data-slot="card"]')
    .filter({ hasText: title });
}

/** Opens the encounter's Responses tab and returns the questionnaire's
 *  full card (the tab also lists it beside the card). */
async function responsesTabCard(page: Page, title: string): Promise<Locator> {
  await page.getByRole("tab", { name: "Responses", exact: true }).click();
  const entries = page
    .getByRole("tabpanel", { name: "Responses" })
    .getByRole("region", { name: "Questionnaire Responses" })
    .getByRole("listitem")
    .filter({ hasText: title });
  await expect(entries).toHaveCount(2);
  const card = entries.filter({ has: page.getByRole("table") });
  await expect(card).toHaveCount(1);
  return card;
}

/** A group's section on a response card, found by its own heading; a
 *  repeating group's rows are sections headed `<title> (n)`. */
function responseSection(scope: Locator, title: string): Locator {
  return scope.locator(
    `xpath=.//section[./*[self::h3 or self::h4][normalize-space(.)=${JSON.stringify(title)}]]`,
  );
}

/** The answer rows directly in a response section, not in groups nested in
 *  it: table rows on the Responses tab, term/definition pairs elsewhere. */
function sectionAnswerRows(section: Locator): Locator {
  return section.locator("xpath=./div//tr | ./div/dl/div");
}

/** The row sections of a repeating group's response section. */
function sectionRows(section: Locator): Locator {
  return section.locator("xpath=./section");
}

/** `rows` show exactly these questions, in order, with these answers; a
 *  pattern must match an answer's whole text. */
async function expectAnswerRows(
  rows: Locator,
  expected: [label: string, shown: string | RegExp][],
): Promise<void> {
  await expect(rows.locator("xpath=./td[1] | ./dt")).toHaveText(
    expected.map(([label]) => label),
  );
  for (const [index, [label, shown]] of expected.entries()) {
    await expect(
      rows.nth(index).locator("xpath=./td[last()] | ./dd"),
      label,
    ).toHaveText(
      typeof shown === "string"
        ? shown
        : new RegExp(`^(?:${shown.source})$`, shown.flags),
    );
  }
}

function everyTypeRows(
  questions: FormQuestion[],
  answers: Answer[],
): [string, string | RegExp][] {
  return questions.map((question, index) => [
    question.text,
    answers[index].shown,
  ]);
}

/** Visit (repeats) › Reason, Doses (repeats) › Amount, created repeating
 *  through the API; the studio's Repeatable is covered by the other tests. */
function visitsWithDoses() {
  const reason = formQuestion("Reason", "string");
  const amount = formQuestion("Amount", "integer");
  const doses = studioQuestion("Doses", "group", {
    repeats: true,
    questions: [amount],
  });
  const visit = studioQuestion("Visit", "group", {
    repeats: true,
    questions: [reason, doses],
  });
  return { visit, reason, doses, amount };
}

type VisitsForm = ReturnType<typeof visitsWithDoses>;

/** Each visit's reason, and the amount of each of its doses. */
type VisitAnswers = { reason: string; amounts: string[] }[];

async function fillVisits(
  page: Page,
  form: VisitsForm,
  visits: VisitAnswers,
): Promise<void> {
  await addGroupRows(repeatingGroupAt(page, form.visit), visits.length);
  for (const [row, { reason, amounts }] of visits.entries()) {
    const path: RowPath = [[form.visit, row]];
    await questionAt(page, form.reason, path).getByRole("textbox").fill(reason);
    await addGroupRows(
      repeatingGroupAt(page, form.doses, path),
      amounts.length,
    );
    for (const [dose, amount] of amounts.entries()) {
      await questionAt(page, form.amount, [...path, [form.doses, dose]])
        .getByRole("spinbutton")
        .fill(amount);
    }
  }
}

/** The fill page holds exactly these visits and doses, each in its own row. */
async function expectVisitsFilled(
  page: Page,
  form: VisitsForm,
  visits: VisitAnswers,
): Promise<void> {
  await expect(groupRows(repeatingGroupAt(page, form.visit))).toHaveCount(
    visits.length,
  );
  for (const [row, { reason, amounts }] of visits.entries()) {
    const path: RowPath = [[form.visit, row]];
    await expect(
      questionAt(page, form.reason, path).getByRole("textbox"),
    ).toHaveValue(reason);
    await expect(
      groupRows(repeatingGroupAt(page, form.doses, path)),
    ).toHaveCount(amounts.length);
    for (const [dose, amount] of amounts.entries()) {
      await expect(
        questionAt(page, form.amount, [...path, [form.doses, dose]]).getByRole(
          "spinbutton",
        ),
      ).toHaveValue(amount);
    }
  }
}

function expectVisitsSubmitted(
  results: SubmittedResult[] | undefined,
  form: VisitsForm,
  visits: VisitAnswers,
): void {
  const rows = submittedRows(results, form.visit);
  expect(rows).toHaveLength(visits.length);
  for (const [row, { reason, amounts }] of visits.entries()) {
    expect(submittedValues(rows?.[row], form.reason)).toEqual([reason]);
    if (!amounts.length) {
      // A visit without doses sends no Doses entry at all.
      expect(
        rows?.[row]?.some(({ question_id }) => question_id === form.doses.id),
      ).toBe(false);
      continue;
    }
    expect(
      submittedRows(rows?.[row], form.doses)?.map((dose) =>
        submittedValues(dose, form.amount),
      ),
    ).toEqual(amounts.map((amount) => [amount]));
  }
}

async function expectVisitsShown(
  card: Locator,
  form: VisitsForm,
  visits: VisitAnswers,
): Promise<void> {
  const section = responseSection(card, form.visit.text);
  await expect(sectionRows(section)).toHaveCount(visits.length);
  for (const [row, { reason, amounts }] of visits.entries()) {
    const visit = responseSection(section, `${form.visit.text} (${row + 1})`);
    await expectAnswerRows(sectionAnswerRows(visit), [
      [form.reason.text, reason],
    ]);
    const doses = responseSection(visit, form.doses.text);
    if (!amounts.length) {
      await expect(doses).toHaveCount(0);
      continue;
    }
    await expect(sectionRows(doses)).toHaveCount(amounts.length);
    for (const [dose, amount] of amounts.entries()) {
      await expectAnswerRows(
        sectionAnswerRows(
          responseSection(doses, `${form.doses.text} (${dose + 1})`),
        ),
        [[form.amount.text, amount]],
      );
    }
  }
}

/** A tab of the encounter that `fillPath` fills. */
const encounterTabPath = (fillPath: string, tab: "updates" | "responses") =>
  fillPath.replace(/\/questionnaire\/[^/]+$/, `/${tab}`);

/**
 * Repeatable, set in the studio and filled on a real encounter: each answer
 * type taking several answers, repeating groups (holding every answer type,
 * nested, required, or inside a plain group), removing rows and entries,
 * Read only, unticking Repeatable, amending a response and restoring a
 * draft. Tests submit, then read the response back on the encounter
 * overview (and the Responses tab).
 */
test.describe("Questionnaire v2 repeatable questions and groups in encounters", () => {
  test("every repeatable answer type submits each of its answers and shows them all", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(6);
    const cases = REPEATABLE_TYPES.map((repeatCase) => ({
      repeatCase,
      question: formQuestion(
        `Repeated ${repeatCase.type} ${stamp}`,
        repeatCase.type,
        repeatCase.extra,
      ),
    }));
    const questions = cases.map(({ question }) => question);
    const form = await setUpForm(questions, "QV2 Repeatable");
    const submissions = trackSubmissions(page, form.id);
    const answers = new Map<string, Answer[]>();
    const expectedRows = () =>
      questions.map((question): [string, string | RegExp] => [
        question.text,
        joinedShown(answers.get(question.id) ?? []),
      ]);

    await test.step("Studio: tick Repeatable on every question and save", async () => {
      await setBehaviourOnEach(page, form.id, questions, "Repeatable");
    });

    await test.step("Encounter: each question takes two answers", async () => {
      await page.goto(form.fillPath);
      for (const { repeatCase, question } of cases) {
        const block = questionBlock(page, question.text);
        await block.scrollIntoViewIfNeeded();
        answers.set(question.id, await repeatCase.answerTwice(block, page));
      }
    });

    await test.step("Submit sends both answers of every question, in order", async () => {
      await submitForm(page);
      await expectSubmitted(page);
      const results = submissions.at(-1);
      for (const question of questions) {
        expect(submittedValues(results, question), question.text).toEqual(
          answers.get(question.id)?.map(({ submitted }) => submitted),
        );
      }
    });

    await test.step("The encounter overview shows both answers of every question", async () => {
      const card = overviewCard(page, form.title);
      await expect(card).toHaveCount(1);
      await expectAnswerRows(card.locator("tr, dl > div"), expectedRows());
    });

    await test.step("The Responses tab shows the same answers", async () => {
      const card = await responsesTabCard(page, form.title);
      await expectAnswerRows(card.locator("tr"), expectedRows());
    });
  });

  test("a repeating group with every answer type keeps each row's answers, including after a row is removed", async ({
    page,
  }) => {
    test.slow();
    const fields = everyTypeQuestions("Lesion");
    const lesion = studioQuestion("Lesion", "group", { questions: fields });
    const form = await setUpForm([lesion], "QV2 Repeatable");
    const submissions = trackSubmissions(page, form.id);
    const group = repeatingGroupAt(page, lesion);
    const stringField = fields[0];
    const rowAnswers: Answer[][] = [];

    await test.step("Studio: tick Repeatable on the group and save", async () => {
      await setBehaviourOnEach(page, form.id, [lesion], "Repeatable");
    });

    await test.step("Encounter: the group starts with no rows, and Add Another adds three", async () => {
      await page.goto(form.fillPath);
      await expect(group).toBeVisible();
      await expect(groupRows(group)).toHaveCount(0);
      await addGroupRows(group, 3);
      await expect(
        group.getByRole("heading", { name: "Lesion (3)", exact: true }),
      ).toBeVisible();
    });

    await test.step("Answer every type in the first and third rows, and one in the second", async () => {
      rowAnswers.push(await answerEveryType(page, fields, [[lesion, 0]], 0));
      await questionAt(page, stringField, [[lesion, 1]])
        .getByRole("textbox")
        .fill("Removed row");
      rowAnswers.push(await answerEveryType(page, fields, [[lesion, 2]], 1));
    });

    await test.step("Removing the second row keeps the third row's answers as the new second", async () => {
      await group
        .getByRole("button", { name: "Remove Lesion (2)", exact: true })
        .click();
      await expect(groupRows(group)).toHaveCount(2);
      await expect(
        questionAt(page, stringField, [[lesion, 0]]).getByRole("textbox"),
      ).toHaveValue("Left forearm");
      await expect(
        questionAt(page, stringField, [[lesion, 1]]).getByRole("textbox"),
      ).toHaveValue("Right shin");
    });

    await test.step("Submit sends two rows, each with only its own answers", async () => {
      await submitForm(page);
      await expectSubmitted(page);
      const results = submissions.at(-1);
      expect(JSON.stringify(results)).not.toContain("Removed row");
      const rows = submittedRows(results, lesion);
      expect(rows).toHaveLength(2);
      for (const [index, answers] of rowAnswers.entries()) {
        expectRowSubmitted(rows?.[index], fields, answers);
      }
    });

    const expectLesionCard = async (card: Locator) => {
      const section = responseSection(card, lesion.text);
      await expect(section).toHaveCount(1);
      await expect(sectionRows(section)).toHaveCount(2);
      for (const [index, answers] of rowAnswers.entries()) {
        await expectAnswerRows(
          sectionAnswerRows(
            responseSection(section, `${lesion.text} (${index + 1})`),
          ),
          everyTypeRows(fields, answers),
        );
      }
      await expect(card.getByText("Removed row")).toHaveCount(0);
    };

    await test.step("The encounter overview shows each row under its own heading", async () => {
      await expectLesionCard(overviewCard(page, form.title));
    });

    await test.step("The Responses tab shows the same rows", async () => {
      await expectLesionCard(await responsesTabCard(page, form.title));
    });
  });

  test("groups nested three deep, repeating and not, keep every row's answers apart", async ({
    page,
  }) => {
    test.slow();
    // Visit (repeats)
    //   Visit reason
    //   Examination (does not repeat)
    //     Pulse
    //     Findings (repeats): one question of every answer type
    //   Medications (repeats)
    //     Medicine (repeats)
    //     Doses (repeats)
    //       Dose, Given at
    const findingFields = everyTypeQuestions("Finding");
    const findings = studioQuestion("Findings", "group", {
      questions: findingFields,
    });
    const pulse = formQuestion("Pulse", "integer");
    const examination = studioQuestion("Examination", "group", {
      questions: [pulse, findings],
    });
    const dose = formQuestion("Dose", "quantity", QUANTITY_EXTRA);
    const givenAt = formQuestion("Given at", "dateTime");
    const doses = studioQuestion("Doses", "group", {
      questions: [dose, givenAt],
    });
    const medicine = formQuestion("Medicine", "string");
    const medications = studioQuestion("Medications", "group", {
      questions: [medicine, doses],
    });
    const reason = formQuestion("Visit reason", "string");
    const visit = studioQuestion("Visit", "group", {
      questions: [reason, examination, medications],
    });
    const form = await setUpForm([visit], "QV2 Repeatable");
    const submissions = trackSubmissions(page, form.id);

    const firstVisit: RowPath = [[visit, 0]];
    const secondVisit: RowPath = [[visit, 1]];
    const firstMedication: RowPath = [...firstVisit, [medications, 0]];
    const findingAnswers: Answer[][][] = [[], []];
    const doseAnswers: [Answer, Answer][] = [];
    // Three groups deep, a question's Add note button covers the next
    // question's date picker (the next test), so those pickers are opened
    // with the keyboard here.
    const deepPickers: PickerOpen = "keyboard";

    await test.step("Studio: tick Repeatable on the nested groups and on Medicine, and save", async () => {
      await setBehaviourOnEach(
        page,
        form.id,
        [visit, findings, medications, medicine, doses],
        "Repeatable",
      );
    });

    await test.step("Encounter: add two visits; each has its own empty nested groups", async () => {
      await page.goto(form.fillPath);
      const visits = repeatingGroupAt(page, visit);
      await expect(visits).toBeVisible();
      await addGroupRows(visits, 2);
      for (const path of [firstVisit, secondVisit]) {
        await expect(
          groupRows(repeatingGroupAt(page, findings, path)),
        ).toHaveCount(0);
        await expect(
          groupRows(repeatingGroupAt(page, medications, path)),
        ).toHaveCount(0);
      }
    });

    await test.step("First visit: answer its own questions and two Findings rows of every type", async () => {
      await questionAt(page, reason, firstVisit)
        .getByRole("textbox")
        .fill("Follow-up");
      await questionAt(page, pulse, firstVisit)
        .getByRole("spinbutton")
        .fill("72");
      await addGroupRows(repeatingGroupAt(page, findings, firstVisit), 2);
      for (const variant of [0, 1] as const) {
        findingAnswers[0].push(
          await answerEveryType(
            page,
            findingFields,
            [...firstVisit, [findings, variant]],
            variant,
            deepPickers,
          ),
        );
      }
    });

    await test.step("First visit: one medication with two names and two doses", async () => {
      await addGroupRows(repeatingGroupAt(page, medications, firstVisit), 1);
      const names = await addSecondEntry(
        questionAt(page, medicine, firstMedication),
        questionAt(page, medicine, firstMedication).getByRole("textbox"),
      );
      await names.nth(0).fill("Paracetamol");
      await names.nth(1).fill("Ibuprofen");

      await addGroupRows(repeatingGroupAt(page, doses, firstMedication), 2);
      const doseCases = [
        { amount: "500", day: "today", clock: ["08:00", "08:00 AM"] },
        { amount: "250", day: "other", clock: ["20:00", "08:00 PM"] },
      ] as const;
      for (const [row, { amount, day, clock }] of doseCases.entries()) {
        const path: RowPath = [...firstMedication, [doses, row]];
        await questionAt(page, dose, path).getByRole("spinbutton").fill(amount);
        const givenAtBlock = questionAt(page, givenAt, path);
        doseAnswers.push([
          { submitted: amount, shown: quantityShown(amount) },
          await answerDateTime(
            givenAtBlock,
            page,
            day,
            givenAtBlock.locator('input[type="time"]'),
            [...clock],
            deepPickers,
          ),
        ]);
      }
    });

    await test.step("Second visit: its own answers and one Findings row, with no medication", async () => {
      await questionAt(page, reason, secondVisit)
        .getByRole("textbox")
        .fill("Review");
      await questionAt(page, pulse, secondVisit)
        .getByRole("spinbutton")
        .fill("80");
      await addGroupRows(repeatingGroupAt(page, findings, secondVisit), 1);
      findingAnswers[1].push(
        await answerEveryType(
          page,
          findingFields,
          [...secondVisit, [findings, 0]],
          1,
          deepPickers,
        ),
      );
    });

    await test.step("The first visit's answers are untouched by the second's", async () => {
      await expect(
        questionAt(page, reason, firstVisit).getByRole("textbox"),
      ).toHaveValue("Follow-up");
      await expect(
        questionAt(page, pulse, firstVisit).getByRole("spinbutton"),
      ).toHaveValue("72");
      await expect(
        questionAt(page, findingFields[0], [
          ...firstVisit,
          [findings, 0],
        ]).getByRole("textbox"),
      ).toHaveValue("Left forearm");
    });

    await test.step("Submit nests every row under its own parent row", async () => {
      await submitForm(page);
      await expectSubmitted(page);
      const visits = submittedRows(submissions.at(-1), visit);
      expect(visits).toHaveLength(2);
      const [first, second] = visits ?? [];

      expect(submittedValues(first, reason)).toEqual(["Follow-up"]);
      expect(submittedValues(first, pulse)).toEqual(["72"]);
      const firstFindings = submittedRows(first, findings);
      expect(firstFindings).toHaveLength(2);
      for (const [row, answers] of findingAnswers[0].entries()) {
        expectRowSubmitted(firstFindings?.[row], findingFields, answers);
      }
      const firstMedications = submittedRows(first, medications);
      expect(firstMedications).toHaveLength(1);
      expect(submittedValues(firstMedications?.[0], medicine)).toEqual([
        "Paracetamol",
        "Ibuprofen",
      ]);
      const doseRows = submittedRows(firstMedications?.[0], doses);
      expect(doseRows).toHaveLength(2);
      for (const [row, answers] of doseAnswers.entries()) {
        expectRowSubmitted(doseRows?.[row], [dose, givenAt], answers);
      }

      expect(submittedValues(second, reason)).toEqual(["Review"]);
      expect(submittedValues(second, pulse)).toEqual(["80"]);
      const secondFindings = submittedRows(second, findings);
      expect(secondFindings).toHaveLength(1);
      expectRowSubmitted(
        secondFindings?.[0],
        findingFields,
        findingAnswers[1][0],
      );
      expect(submittedRows(second, medications)).toBeUndefined();
    });

    const expectVisitCard = async (card: Locator) => {
      const visits = responseSection(card, visit.text);
      await expect(visits).toHaveCount(1);
      await expect(sectionRows(visits)).toHaveCount(2);

      const first = responseSection(visits, `${visit.text} (1)`);
      await expectAnswerRows(sectionAnswerRows(first), [
        [reason.text, "Follow-up"],
      ]);
      const firstExam = responseSection(first, examination.text);
      await expectAnswerRows(sectionAnswerRows(firstExam), [
        [pulse.text, "72"],
      ]);
      const firstFindings = responseSection(firstExam, findings.text);
      await expect(sectionRows(firstFindings)).toHaveCount(2);
      for (const [row, answers] of findingAnswers[0].entries()) {
        await expectAnswerRows(
          sectionAnswerRows(
            responseSection(firstFindings, `${findings.text} (${row + 1})`),
          ),
          everyTypeRows(findingFields, answers),
        );
      }
      const firstMedications = responseSection(first, medications.text);
      await expect(sectionRows(firstMedications)).toHaveCount(1);
      const medication = responseSection(
        firstMedications,
        `${medications.text} (1)`,
      );
      await expectAnswerRows(sectionAnswerRows(medication), [
        [medicine.text, "Paracetamol, Ibuprofen"],
      ]);
      const doseSection = responseSection(medication, doses.text);
      await expect(sectionRows(doseSection)).toHaveCount(2);
      for (const [row, [doseAnswer, givenAtAnswer]] of doseAnswers.entries()) {
        await expectAnswerRows(
          sectionAnswerRows(
            responseSection(doseSection, `${doses.text} (${row + 1})`),
          ),
          [
            [dose.text, doseAnswer.shown],
            [givenAt.text, givenAtAnswer.shown],
          ],
        );
      }

      const second = responseSection(visits, `${visit.text} (2)`);
      await expectAnswerRows(sectionAnswerRows(second), [
        [reason.text, "Review"],
      ]);
      const secondExam = responseSection(second, examination.text);
      await expectAnswerRows(sectionAnswerRows(secondExam), [
        [pulse.text, "80"],
      ]);
      const secondFindings = responseSection(secondExam, findings.text);
      await expect(sectionRows(secondFindings)).toHaveCount(1);
      await expectAnswerRows(
        sectionAnswerRows(
          responseSection(secondFindings, `${findings.text} (1)`),
        ),
        everyTypeRows(findingFields, findingAnswers[1][0]),
      );
      await expect(responseSection(second, medications.text)).toHaveCount(0);
    };

    await test.step("The encounter overview shows each row under its own parent", async () => {
      await expectVisitCard(overviewCard(page, form.title));
    });

    await test.step("The Responses tab shows the same nesting", async () => {
      await expectVisitCard(await responsesTabCard(page, form.title));
    });
  });

  test("a date picker three groups deep opens with a mouse click", async ({
    page,
  }) => {
    const findingFields = everyTypeQuestions("Finding");
    const findings = studioQuestion("Findings", "group", {
      repeats: true,
      questions: findingFields,
    });
    const examination = studioQuestion("Examination", "group", {
      questions: [formQuestion("Pulse", "integer"), findings],
    });
    const visit = studioQuestion("Visit", "group", {
      repeats: true,
      questions: [formQuestion("Visit reason", "string"), examination],
    });
    const form = await setUpForm([visit], "QV2 Repeatable");
    const dateQuestion =
      findingFields[EVERY_TYPE.findIndex(({ type }) => type === "date")];
    const picker = questionAt(page, dateQuestion, [
      [visit, 0],
      [findings, 0],
    ]).getByRole("button", { name: "Pick a date", exact: true });

    await page.goto(form.fillPath);
    await addGroupRows(repeatingGroupAt(page, visit), 1);
    await addGroupRows(repeatingGroupAt(page, findings, [[visit, 0]]), 1);
    await picker.scrollIntoViewIfNeeded();
    await expect(picker).toBeVisible();

    // Marked only once the form is set up, so a setup failure still fails.
    test.fail(
      true,
      "Known bug: a group inside a group is laid out as one cell of its " +
        "parent's grid, so three levels down the previous question's Add " +
        "note button covers this picker. Remove once nested groups span " +
        "their parent's full width.",
    );
    await picker.click({ timeout: 5_000 });
    await expect(page.getByRole("grid")).toBeVisible();
  });

  test("Required on a repeating group needs a row, and a required question is checked in each row", async ({
    page,
  }) => {
    test.slow();
    const note = formQuestion("Visit note", "string");
    const allergen = formQuestion("Allergen", "string");
    const reaction = formQuestion("Reaction", "string");
    const allergy = studioQuestion("Allergy", "group", {
      questions: [allergen, reaction],
    });
    const form = await setUpForm([note, allergy], "QV2 Repeatable");
    const submissions = trackSubmissions(page, form.id);
    const group = repeatingGroupAt(page, allergy);
    const groupError = group.locator(':scope > [role="alert"]');
    const requiredError = (path: RowPath) =>
      questionAt(page, allergen, path).getByText("This field is required", {
        exact: true,
      });

    await test.step("Studio: make the group Repeatable and Required, and Allergen Required", async () => {
      await setBehaviours(page, form.id, [
        [allergy, { Repeatable: true, Required: true }],
        [allergen, { Required: true }],
      ]);
    });

    await test.step("Encounter: with no rows, the group's required error blocks the submit", async () => {
      await page.goto(form.fillPath);
      await questionBlock(page, note.text).getByRole("textbox").fill("Seen");
      await expect(groupRows(group)).toHaveCount(0);
      await submitForm(page);
      await expect(groupError).toHaveText("This field is required");
      expect(submissions).toHaveLength(0);
    });

    await test.step("Encounter: a row with Allergen blank shows the error in that row only", async () => {
      await addGroupRows(group, 2);
      await questionAt(page, allergen, [[allergy, 0]])
        .getByRole("textbox")
        .fill("Peanut");
      await questionAt(page, reaction, [[allergy, 1]])
        .getByRole("textbox")
        .fill("Rash");
      await submitForm(page);
      await expect(requiredError([[allergy, 1]])).toBeVisible();
      await expect(requiredError([[allergy, 0]])).toHaveCount(0);
      await expect(groupError).toHaveCount(0);
      expect(submissions).toHaveLength(0);
    });

    await test.step("Encounter: answering it submits both rows", async () => {
      await questionAt(page, allergen, [[allergy, 1]])
        .getByRole("textbox")
        .fill("Penicillin");
      await submitForm(page);
      await expectSubmitted(page);
      const rows = submittedRows(submissions.at(-1), allergy);
      expect(rows).toHaveLength(2);
      expect(submittedValues(rows?.[0], allergen)).toEqual(["Peanut"]);
      expect(submittedValues(rows?.[0], reaction)).toBeUndefined();
      expect(submittedValues(rows?.[1], allergen)).toEqual(["Penicillin"]);
      expect(submittedValues(rows?.[1], reaction)).toEqual(["Rash"]);
    });

    await test.step("The encounter overview shows each row with only its answers", async () => {
      const section = responseSection(
        overviewCard(page, form.title),
        allergy.text,
      );
      await expect(sectionRows(section)).toHaveCount(2);
      await expectAnswerRows(
        sectionAnswerRows(responseSection(section, `${allergy.text} (1)`)),
        [[allergen.text, "Peanut"]],
      );
      await expectAnswerRows(
        sectionAnswerRows(responseSection(section, `${allergy.text} (2)`)),
        [
          [allergen.text, "Penicillin"],
          [reaction.text, "Rash"],
        ],
      );
    });
  });

  test("a repeating question drops a removed or empty entry, and Read only locks every entry", async ({
    page,
  }) => {
    test.slow();
    const symptom = formQuestion("Symptom", "string");
    const allergy = formQuestion("Known allergy", "string");
    const form = await setUpForm([symptom, allergy], "QV2 Repeatable");
    const submissions = trackSubmissions(page, form.id);
    const symptomBlock = questionBlock(page, symptom.text);
    const symptomInputs = symptomBlock.getByRole("textbox");
    const addAnother = (block: Locator) =>
      block.getByRole("button", { name: "Add Another", exact: true });

    await test.step("Studio: tick Repeatable on both, and Read only on Known allergy", async () => {
      await setBehaviours(page, form.id, [
        [symptom, { Repeatable: true }],
        [allergy, { Repeatable: true, "Read only": true }],
      ]);
    });

    await test.step("Encounter: removing the middle entry keeps the others in order", async () => {
      await page.goto(form.fillPath);
      await addAnother(symptomBlock).click();
      await addAnother(symptomBlock).click();
      await expect(symptomInputs).toHaveCount(3);
      for (const [index, value] of ["Fever", "Cough", "Headache"].entries()) {
        await symptomInputs.nth(index).fill(value);
      }
      await symptomBlock
        .getByRole("button", { name: "Remove", exact: true })
        .nth(1)
        .click();
      await expect(symptomInputs).toHaveCount(2);
      await expect(symptomInputs.nth(0)).toHaveValue("Fever");
      await expect(symptomInputs.nth(1)).toHaveValue("Headache");
    });

    await test.step("Encounter: an extra entry is left empty", async () => {
      await addAnother(symptomBlock).click();
      await expect(symptomInputs).toHaveCount(3);
      await expect(symptomInputs.nth(2)).toHaveValue("");
    });

    await test.step("Encounter: the read-only question's entry and Add Another are disabled", async () => {
      const block = questionBlock(page, allergy.text);
      await expect(block.getByRole("textbox")).toHaveCount(1);
      await expect(block.getByRole("textbox")).toBeDisabled();
      await expect(addAnother(block)).toBeDisabled();
    });

    await test.step("Submit sends the two kept entries, and nothing empty or read-only", async () => {
      await submitForm(page);
      await expectSubmitted(page);
      const results = submissions.at(-1);
      expect(submittedValues(results, symptom)).toEqual(["Fever", "Headache"]);
      expect(submittedValues(results, allergy)).toBeUndefined();
    });

    await test.step("The encounter overview shows only the two kept entries", async () => {
      await expectAnswerRows(
        overviewCard(page, form.title).locator("tr, dl > div"),
        [[symptom.text, "Fever, Headache"]],
      );
    });
  });

  test("unticking Repeatable on a group shows a plain section and saves its answers without rows", async ({
    page,
  }) => {
    test.slow();
    const pulse = formQuestion("Pulse", "integer");
    const temperature = formQuestion("Temperature", "decimal");
    const vitals = studioQuestion("Vitals", "group", {
      repeats: true,
      questions: [pulse, temperature],
    });
    const form = await setUpForm([vitals], "QV2 Repeatable");
    const submissions = trackSubmissions(page, form.id);

    await test.step("Studio: untick Repeatable on the group and save", async () => {
      await setBehaviours(page, form.id, [[vitals, { Repeatable: false }]]);
    });

    await test.step("Encounter: the group shows its questions directly, with no Add Another", async () => {
      await page.goto(form.fillPath);
      await expect(questionBlock(page, pulse.text)).toHaveCount(1);
      const section = page.locator(`section[data-question-id="${vitals.id}"]`);
      await expect(section).toHaveCount(1);
      await expect(section.locator("[data-group-row]")).toHaveCount(0);
      await expect(
        section.getByRole("button", { name: "Add Another", exact: true }),
      ).toHaveCount(0);
      await questionBlock(page, pulse.text).getByRole("spinbutton").fill("72");
      await questionBlock(page, temperature.text)
        .getByRole("spinbutton")
        .fill("37.2");
    });

    await test.step("Submit sends the answers on their own, with no rows for the group", async () => {
      await submitForm(page);
      await expectSubmitted(page);
      const results = submissions.at(-1);
      expect(submittedRows(results, vitals)).toBeUndefined();
      expect(submittedValues(results, pulse)).toEqual(["72"]);
      expect(submittedValues(results, temperature)).toEqual(["37.2"]);
    });

    await test.step("The encounter overview shows the section without numbered rows", async () => {
      const section = responseSection(
        overviewCard(page, form.title),
        vitals.text,
      );
      await expectAnswerRows(sectionAnswerRows(section), [
        [pulse.text, "72"],
        [temperature.text, "37.2"],
      ]);
      await expect(sectionRows(section)).toHaveCount(0);
    });
  });

  test("a repeating group inside a plain group keeps its rows under that group", async ({
    page,
  }) => {
    test.slow();
    const smoker = formQuestion("Smoker", "boolean");
    const procedure = formQuestion("Procedure", "string");
    const doneOn = formQuestion("Done on", "date");
    const surgeries = studioQuestion("Surgeries", "group", {
      questions: [procedure, doneOn],
    });
    const history = studioQuestion("History", "group", {
      questions: [smoker, surgeries],
    });
    const form = await setUpForm([history], "QV2 Repeatable");
    const submissions = trackSubmissions(page, form.id);
    const surgeryRows: { procedure: string; doneOn: Answer }[] = [];

    await test.step("Studio: tick Repeatable on Surgeries only", async () => {
      await setBehaviourOnEach(page, form.id, [surgeries], "Repeatable");
    });

    await test.step("Encounter: answer the plain group's question and two surgeries", async () => {
      await page.goto(form.fillPath);
      await questionBlock(page, smoker.text)
        .getByRole("radio", { name: "Yes", exact: true })
        .click();
      await addGroupRows(repeatingGroupAt(page, surgeries), 2);
      for (const [row, [name, day]] of (
        [
          ["Appendectomy", "today"],
          ["Tonsillectomy", "other"],
        ] as const
      ).entries()) {
        const path: RowPath = [[surgeries, row]];
        await questionAt(page, procedure, path).getByRole("textbox").fill(name);
        const picked = await pickCalendarDay(
          questionAt(page, doneOn, path),
          page,
          day,
        );
        surgeryRows.push({
          procedure: name,
          doneOn: { submitted: picked.iso, shown: picked.shown },
        });
      }
    });

    await test.step("Submit sends the plain group's answer on its own and the surgeries as rows", async () => {
      await submitForm(page);
      await expectSubmitted(page);
      const results = submissions.at(-1);
      expect(submittedRows(results, history)).toBeUndefined();
      expect(submittedValues(results, smoker)).toEqual(["true"]);
      const rows = submittedRows(results, surgeries);
      expect(rows).toHaveLength(2);
      for (const [row, answers] of surgeryRows.entries()) {
        expect(submittedValues(rows?.[row], procedure)).toEqual([
          answers.procedure,
        ]);
        expect(submittedValues(rows?.[row], doneOn)).toEqual([
          answers.doneOn.submitted,
        ]);
      }
    });

    await test.step("The encounter overview shows the surgeries' rows inside the plain group", async () => {
      const section = responseSection(
        overviewCard(page, form.title),
        history.text,
      );
      await expectAnswerRows(sectionAnswerRows(section), [
        [smoker.text, "Yes"],
      ]);
      await expect(sectionRows(section)).toHaveCount(1);
      const surgerySection = responseSection(section, surgeries.text);
      await expect(sectionRows(surgerySection)).toHaveCount(2);
      for (const [row, answers] of surgeryRows.entries()) {
        await expectAnswerRows(
          sectionAnswerRows(
            responseSection(surgerySection, `${surgeries.text} (${row + 1})`),
          ),
          [
            [procedure.text, answers.procedure],
            [doneOn.text, answers.doneOn.shown],
          ],
        );
      }
    });
  });

  test("amending a response reopens every nested row in place, and the overview shows the change", async ({
    page,
  }) => {
    test.slow();
    const visits = visitsWithDoses();
    const form = await setUpForm([visits.visit], "QV2 Repeatable");
    const original: VisitAnswers = [
      { reason: "Follow-up", amounts: ["10", "20"] },
      { reason: "Review", amounts: ["30"] },
    ];
    const amended: VisitAnswers = [
      { reason: "Follow-up", amounts: ["10", "25"] },
      { reason: "Annual review", amounts: ["30"] },
    ];
    let originalId = "";

    await test.step("Encounter: submit two visits with their doses", async () => {
      await page.goto(form.fillPath);
      await fillVisits(page, visits, original);
      await submitForm(page);
      await expectSubmitted(page);
      await expectVisitsShown(overviewCard(page, form.title), visits, original);
    });

    await test.step("Amend response opens the form with every row filled in place", async () => {
      const card = await responsesTabCard(page, form.title);
      await card.getByRole("button", { name: "More Actions" }).click();
      await page
        .getByRole("menuitem", { name: "Amend response", exact: true })
        .click();
      await expect(page).toHaveURL(/edit_response=/);
      originalId = new URL(page.url()).searchParams.get("edit_response") ?? "";
      expect(originalId).not.toBe("");
      await expect(
        page.getByText("Amending a submitted response"),
      ).toBeVisible();
      await expectVisitsFilled(page, visits, original);
    });

    await test.step("Change a dose in the first visit and the second visit's reason, and save", async () => {
      await questionAt(page, visits.amount, [
        [visits.visit, 0],
        [visits.doses, 1],
      ])
        .getByRole("spinbutton")
        .fill("25");
      await questionAt(page, visits.reason, [[visits.visit, 1]])
        .getByRole("textbox")
        .fill("Annual review");
      await page
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expectToast(page, "Response amended");
    });

    await test.step("The encounter overview shows the amended rows", async () => {
      await page.goto(encounterTabPath(form.fillPath, "updates"));
      const card = overviewCard(page, form.title).filter({
        hasText: "Annual review",
      });
      await expect(card).toHaveCount(1);
      await expectVisitsShown(card, visits, amended);
    });

    await test.step("The Responses tab marks the original response Entered in Error", async () => {
      await page.goto(encounterTabPath(form.fillPath, "responses"));
      const replaced = page
        .locator(`#response-${originalId}`)
        .filter({ hasText: form.title });
      await expect(replaced.getByText("Entered in Error")).toBeVisible();
      await expect(
        replaced.getByText(visits.reason.text, { exact: true }),
      ).toHaveCount(0);
    });
  });

  test("a draft of nested repeating rows comes back in place after a reload", async ({
    page,
  }) => {
    test.slow();
    const visits = visitsWithDoses();
    const form = await setUpForm([visits.visit], "QV2 Repeatable");
    const submissions = trackSubmissions(page, form.id);
    const answers: VisitAnswers = [
      { reason: "Follow-up", amounts: ["10", "20"] },
      { reason: "Review", amounts: [] },
      { reason: "Discharge", amounts: ["5"] },
    ];

    await test.step("Encounter: fill three visits without submitting, so a draft is kept", async () => {
      await page.goto(form.fillPath);
      await fillVisits(page, visits, answers);
      await expect.poll(() => fillDraftCount(page)).toBe(1);
    });

    await test.step("Reload and Resume: every visit and dose is back in its row", async () => {
      await page.reload();
      await page.getByRole("button", { name: "Resume", exact: true }).click();
      await expectVisitsFilled(page, visits, answers);
    });

    await test.step("Submit sends the restored rows as they were, and the overview shows them", async () => {
      await submitForm(page);
      await expectSubmitted(page);
      expectVisitsSubmitted(submissions.at(-1), visits, answers);
      await expectVisitsShown(overviewCard(page, form.title), visits, answers);
    });
  });
});
