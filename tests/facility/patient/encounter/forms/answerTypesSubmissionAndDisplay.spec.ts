import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { format, parseISO } from "date-fns";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import {
  expectAnswerInput,
  type AnswerType,
} from "tests/helper/questionnaireAnswerTypes";
import {
  adminApiHeaders,
  apiBaseUrl,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const UCUM_MG = {
  system: "http://unitsofmeasure.org",
  code: "mg",
  display: "milligram",
};
const CHOICES = ["Mild", "Moderate", "Severe"];
/** The e2e-dose-units value set's units, shown as chips on quantity questions. */
const DOSE_UNIT_COUNT = 3;
const GROUP_TITLE = "Examination";
const EMPTY_GROUP_TITLE = "Unanswered section";
const DISPLAY_TEXT = "Answer what applies; leave the rest blank.";
const SKIPPED_TOP = "Skipped note";
const SKIPPED_GROUPED = "Skipped grouped count";
const SKIPPED_IN_EMPTY_GROUP = "Unanswered sub-question";

interface AnswerCase {
  type: AnswerType;
  label: string;
  /** Answers the question; a calendar pick returns the day it picked. */
  fill: (block: Locator, page: Page) => Promise<string | void>;
  /** How the submitted answer reads on a response card. A function gets the
   *  day the calendar picked, as a card shows it (`dd/MM/yyyy`). */
  shown: string | RegExp | ((pickedDay: string) => string);
}

interface Answers {
  string: string;
  text: string;
  url: string;
  integer: string;
  decimal: string;
  boolean: "Yes" | "No";
  /** 24-hour time typed into the date-time question, and how it reads. */
  dateTime: [typed: string, shown: string];
  time: string;
  choice: string;
  quantity: string;
}

/**
 * Picks today in the question's calendar, then closes the calendar. Returns
 * the picked day as a response card shows it (`dd/MM/yyyy`). The day comes
 * from the calendar itself, so a run that crosses midnight still expects
 * the day that was picked.
 */
async function pickToday(block: Locator, page: Page): Promise<string> {
  await block.getByRole("button", { name: "Pick a date", exact: true }).click();
  const isoDay = await page
    .locator('[role="gridcell"][data-today]')
    .getAttribute("data-day");
  if (!isoDay) throw new Error("The calendar marks no day as today");
  await page.locator(`[role="gridcell"][data-day="${isoDay}"] button`).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("grid")).toHaveCount(0);
  await expect(
    block.getByRole("button", { name: "Pick a date", exact: true }),
  ).toHaveCount(0);
  return format(parseISO(isoDay), "dd/MM/yyyy");
}

/** One question of every answer type, labelled `${scope} <type>`. */
function answerCases(scope: string, answers: Answers): AnswerCase[] {
  return [
    {
      type: "string",
      label: `${scope} string`,
      fill: (block) => block.getByRole("textbox").fill(answers.string),
      shown: answers.string,
    },
    {
      type: "text",
      label: `${scope} text`,
      fill: (block) => block.getByRole("textbox").fill(answers.text),
      shown: answers.text.replace(/\s+/g, " "),
    },
    {
      type: "url",
      label: `${scope} url`,
      fill: (block) => block.getByRole("textbox").fill(answers.url),
      shown: answers.url,
    },
    {
      type: "integer",
      label: `${scope} integer`,
      fill: (block) => block.getByRole("spinbutton").fill(answers.integer),
      shown: answers.integer,
    },
    {
      type: "decimal",
      label: `${scope} decimal`,
      fill: (block) => block.getByRole("spinbutton").fill(answers.decimal),
      shown: answers.decimal,
    },
    {
      type: "boolean",
      label: `${scope} boolean`,
      fill: (block) =>
        block
          .getByRole("radio", { name: answers.boolean, exact: true })
          .click(),
      shown: answers.boolean,
    },
    {
      type: "date",
      label: `${scope} date`,
      fill: pickToday,
      shown: (pickedDay) => pickedDay,
    },
    {
      type: "dateTime",
      label: `${scope} date time`,
      fill: async (block, page) => {
        const pickedDay = await pickToday(block, page);
        await block.locator('input[type="time"]').fill(answers.dateTime[0]);
        return pickedDay;
      },
      shown: (pickedDay) => `${answers.dateTime[1]}; ${pickedDay}`,
    },
    {
      type: "time",
      label: `${scope} time`,
      fill: (block) => block.locator('input[type="time"]').fill(answers.time),
      shown: answers.time,
    },
    {
      type: "choice",
      label: `${scope} choice`,
      fill: (block) =>
        block.getByRole("radio", { name: answers.choice, exact: true }).click(),
      shown: answers.choice,
    },
    {
      type: "quantity",
      label: `${scope} quantity`,
      fill: async (block) => {
        await expect(
          block.getByRole("radio", { name: UCUM_MG.display, exact: true }),
        ).toBeChecked();
        await block.getByRole("spinbutton").fill(answers.quantity);
      },
      // The value, then its unit code. The unit's coding display follows
      // ("250 mg milligram"); that repeat is left unpinned.
      shown: new RegExp(`^${answers.quantity}\\s*${UCUM_MG.code}`),
    },
  ];
}

const TOP_LEVEL = answerCases("Top", {
  string: "Headache",
  text: "Started two days ago.\nWorse at night.",
  url: "https://example.org/report",
  integer: "7",
  decimal: "37.5",
  boolean: "Yes",
  dateTime: ["14:30", "02:30 PM"],
  time: "08:15",
  choice: "Moderate",
  quantity: "250",
});

const GROUPED = answerCases("Grouped", {
  string: "Neck stiffness",
  text: "Mild tenderness\nover the right side.",
  url: "https://example.org/exam",
  integer: "4",
  decimal: "98.6",
  boolean: "No",
  dateTime: ["09:05", "09:05 AM"],
  time: "21:40",
  choice: "Severe",
  quantity: "500",
});

function question(type: string, text: string, extra: object = {}) {
  return {
    id: crypto.randomUUID(),
    link_id: `q_${crypto.randomUUID().slice(0, 8)}`,
    type,
    text,
    ...extra,
  };
}

function questionFor({ type, label }: AnswerCase) {
  if (type === "choice") {
    return question(type, label, {
      answer_option: CHOICES.map((value) => ({ value })),
    });
  }
  if (type === "quantity") {
    return question(type, label, {
      answer_value_set: { slug: "e2e-dose-units" },
      unit: UCUM_MG,
    });
  }
  return question(type, label);
}

/** Creates an active encounter questionnaire with every answer type, at the
 *  top level and inside a group, plus questions left unanswered. */
async function createAnswerTypesQuestionnaire(title: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/questionnaire/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      title,
      slug: `answer-types-${crypto.randomUUID().slice(0, 8)}`,
      version: "1.0",
      status: "active",
      subject_type: "encounter",
      auth_context: "instance",
      organizations: [],
      questions: [
        question("display", DISPLAY_TEXT),
        ...TOP_LEVEL.map(questionFor),
        question("string", SKIPPED_TOP),
        question("group", GROUP_TITLE, {
          questions: [
            ...GROUPED.map(questionFor),
            question("integer", SKIPPED_GROUPED),
          ],
        }),
        question("group", EMPTY_GROUP_TITLE, {
          questions: [question("string", SKIPPED_IN_EMPTY_GROUP)],
        }),
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(
      `questionnaire create: ${response.status} ${await response.text()}`,
    );
  }
}

/** A top-level group's section on a response card, or on the fill canvas
 *  (where the renderer stamps it with `data-question-id`). */
function groupSection(
  scope: Locator,
  page: Page,
  title: string,
  selector = "section",
) {
  return scope
    .locator(selector)
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
}

/**
 * Checks one response card: every answered question shows as a row with
 * its formatted answer, grouped answers sit under the group's heading, and
 * nothing unanswered (questions, the empty group, display text) shows.
 * Rows are table rows on the Responses tab and term/definition pairs on
 * the updates page. `pickedDays` holds the day each calendar question was
 * answered with, by label.
 */
async function expectResponseCard(
  page: Page,
  card: Locator,
  pickedDays: ReadonlyMap<string, string>,
): Promise<void> {
  const rowLabels = (scope: Locator) =>
    scope.locator("tr > td:first-child, dl > div > dt");
  const group = groupSection(card, page, GROUP_TITLE);

  await expect(rowLabels(card)).toHaveText(
    [...TOP_LEVEL, ...GROUPED].map(({ label }) => label),
  );
  await expect(rowLabels(group)).toHaveText(GROUPED.map(({ label }) => label));

  for (const { label, shown } of [...TOP_LEVEL, ...GROUPED]) {
    const row = card
      .locator("tr, dl > div")
      .filter({ has: page.getByText(label, { exact: true }) });
    await expect(row).toHaveCount(1);
    if (typeof shown === "function") {
      const pickedDay = pickedDays.get(label);
      if (pickedDay === undefined) {
        throw new Error(`No day was picked for "${label}"`);
      }
      await expect(row.locator("td, dd").last()).toHaveText(shown(pickedDay));
    } else {
      await expect(row.locator("td, dd").last()).toHaveText(shown);
    }
  }

  for (const absent of [
    SKIPPED_TOP,
    SKIPPED_GROUPED,
    EMPTY_GROUP_TITLE,
    SKIPPED_IN_EMPTY_GROUP,
    DISPLAY_TEXT,
  ]) {
    await expect(card.getByText(absent, { exact: true })).toHaveCount(0);
  }
}

test.describe("Every answer type from encounter form to response", () => {
  test("each answer type fills at the top level and in a group, and the response shows only the answers", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const title = `Answer types ${faker.string.alphanumeric({ length: 10, casing: "lower" })}`;
    await createAnswerTypesQuestionnaire(title);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const encounterPath = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;

    await test.step("The encounter's Forms list offers the questionnaire", async () => {
      await page.goto(`${encounterPath}/updates`);
      await page.getByRole("button", { name: "Forms" }).click();
      const search = page.locator("[cmdk-input]");
      await search.waitFor({ state: "visible" });
      await search.fill(title);
      await page.getByRole("option", { name: title }).click();
      await page.waitForURL(/\/questionnaire\//);
    });

    const canvas = page.getByRole("region", { name: "Form canvas" });
    const pickedDays = new Map<string, string>();

    await test.step("Every question renders the input of its answer type", async () => {
      await expect(
        canvas.getByText(DISPLAY_TEXT, { exact: true }),
      ).toBeVisible();
      for (const { type, label } of [...TOP_LEVEL, ...GROUPED]) {
        await expectAnswerInput(questionBlock(page, label), type, {
          optionCount: type === "quantity" ? DOSE_UNIT_COUNT : CHOICES.length,
        });
      }
    });

    await test.step("Grouped questions render inside their group's section", async () => {
      const group = groupSection(
        canvas,
        page,
        GROUP_TITLE,
        "section[data-question-id]",
      );
      await expect(group).toHaveCount(1);
      for (const { label } of GROUPED) {
        await expect(group.getByText(label, { exact: true })).toHaveCount(1);
      }
      for (const { label } of TOP_LEVEL) {
        await expect(group.getByText(label, { exact: true })).toHaveCount(0);
      }
      await expect(
        groupSection(
          canvas,
          page,
          EMPTY_GROUP_TITLE,
          "section[data-question-id]",
        ).getByText(SKIPPED_IN_EMPTY_GROUP, { exact: true }),
      ).toBeVisible();
    });

    await test.step("Answer every type, leaving the skipped questions blank", async () => {
      for (const { label, fill } of [...TOP_LEVEL, ...GROUPED]) {
        const block = questionBlock(page, label);
        await block.scrollIntoViewIfNeeded();
        const pickedDay = await fill(block, page);
        if (pickedDay) pickedDays.set(label, pickedDay);
      }
      await submitAndExpectSuccess(page);
      await page.waitForURL(/\/encounter\/[^/]+\/updates/);
    });

    await test.step("The encounter's updates page shows the answers in layout", async () => {
      const card = page
        .getByRole("region", { name: "Questionnaire Responses" })
        .locator('[data-slot="card"]')
        .filter({ hasText: title });
      await expect(card).toHaveCount(1);
      await expectResponseCard(page, card, pickedDays);
    });

    await test.step("The encounter's Responses tab shows the same response", async () => {
      await page.getByRole("tab", { name: "Responses", exact: true }).click();
      // The tab lists responses beside the selected one's full card, so the
      // card is the entry that holds the answer table.
      const entries = page
        .getByRole("tabpanel", { name: "Responses" })
        .getByRole("region", { name: "Questionnaire Responses" })
        .getByRole("listitem")
        .filter({ hasText: title });
      await expect(entries).toHaveCount(2);
      const card = entries.filter({ has: page.getByRole("table") });
      await expect(card).toHaveCount(1);
      await expectResponseCard(page, card, pickedDays);
    });
  });
});
