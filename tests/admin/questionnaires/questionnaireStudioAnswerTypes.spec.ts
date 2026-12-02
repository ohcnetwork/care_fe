import { faker } from "@faker-js/faker";
import { expect, test, type Page, type Response } from "@playwright/test";
import {
  expectAnswerInput,
  type AnswerType,
} from "tests/helper/questionnaireAnswerTypes";
import {
  addTopLevelQuestion,
  createQuestionnaireAndOpenBuilder,
  pickValuesetFromAutocomplete,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

/** Each answer type with its name in the Question Type picker. */
const ANSWER_TYPES: [AnswerType, string][] = [
  ["string", "String"],
  ["text", "Text"],
  ["url", "URL"],
  ["integer", "Integer"],
  ["decimal", "Decimal"],
  ["boolean", "Boolean"],
  ["date", "Date"],
  ["dateTime", "Date Time"],
  ["time", "Time"],
  ["choice", "Choice"],
  ["quantity", "Quantity"],
];
const CHOICES = ["Mild", "Moderate", "Severe"];
/** The e2e-dose-units value set's units, shown as chips on quantity questions. */
const DOSE_UNIT_COUNT = 3;
const GROUP_TITLE = "Examination";

interface SavedQuestion {
  text: string;
  type: string;
  answer_option?: { value: string }[];
  answer_value_set?: { slug?: string } | string;
  questions?: SavedQuestion[];
}

function formCanvas(page: Page) {
  return page.getByRole("region", { name: "Form canvas" });
}

function groupSection(page: Page) {
  return formCanvas(page)
    .locator("section[data-question-id]")
    .filter({
      has: page.getByRole("heading", { name: GROUP_TITLE, exact: true }),
    });
}

/** Picks an answer type for the selected question in the inspector. */
async function pickAnswerType(page: Page, typeName: string): Promise<void> {
  await page
    .getByRole("combobox", { name: "Question Type", exact: true })
    .click();
  await page
    .getByRole("option")
    .filter({ has: page.getByText(typeName, { exact: true }) })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Question Type", exact: true }),
  ).toContainText(typeName);
}

/** Sets the type of the selected question, plus what that type needs to save. */
async function configureAnswerType(
  page: Page,
  type: AnswerType | "display",
  typeName: string,
): Promise<void> {
  await pickAnswerType(page, typeName);
  if (type === "choice") {
    for (const [index, value] of CHOICES.entries()) {
      await page.getByRole("button", { name: "Add Option" }).click();
      await page.getByPlaceholder("Option Value").nth(index).fill(value);
    }
  }
  if (type === "quantity") {
    await pickValuesetFromAutocomplete(page, {
      search: "E2E Dose",
      optionName: "E2E Dose Units",
    });
  }
}

/** Titles the selected question. */
async function titleQuestion(page: Page, title: string): Promise<void> {
  await page
    .getByRole("textbox", { name: "Question Title" })
    .pressSequentially(title);
}

/** Asserts every answer question renders its input on the edit canvas. */
async function expectCanvasInputs(page: Page): Promise<void> {
  for (const scope of ["Top", "Grouped"]) {
    for (const [type, typeName] of ANSWER_TYPES) {
      await expectAnswerInput(
        questionBlock(page, `${scope} ${typeName}`),
        type,
        {
          optionCount: type === "quantity" ? DOSE_UNIT_COUNT : CHOICES.length,
        },
      );
    }
    await expect(
      formCanvas(page).getByText(`${scope} Display`, { exact: true }),
    ).toHaveCount(1);
  }
  const group = groupSection(page);
  await expect(group).toHaveCount(1);
  for (const [, typeName] of ANSWER_TYPES) {
    await expect(
      group.getByText(`Grouped ${typeName}`, { exact: true }),
    ).toHaveCount(1);
    await expect(
      group.getByText(`Top ${typeName}`, { exact: true }),
    ).toHaveCount(0);
  }
}

function expectSavedTypes(questions: SavedQuestion[], scope: string): void {
  expect(questions.map(({ text, type }) => [text, type])).toEqual([
    ...ANSWER_TYPES.map(([type, typeName]) => [`${scope} ${typeName}`, type]),
    [`${scope} Display`, "display"],
  ]);
  const choice = questions.find(({ type }) => type === "choice");
  expect(choice?.answer_option?.map(({ value }) => value)).toEqual(CHOICES);
  const quantity = questions.find(({ type }) => type === "quantity");
  expect(quantity?.answer_value_set).toBeTruthy();
}

test.describe("Questionnaire v2 studio answer types (admin)", () => {
  test("every answer type can be picked for a top-level question and a sub-question, and saves", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await createQuestionnaireAndOpenBuilder(page, {
      basePath: "/admin/questionnaires",
      title: `QV2 Answer Types ${faker.string.alphanumeric({ length: 10, casing: "lower" })}`,
    });

    await test.step("Add a top-level question of every type", async () => {
      for (const [type, typeName] of [
        ...ANSWER_TYPES,
        ["display", "Display"] as const,
      ]) {
        await addTopLevelQuestion(page, `Top ${typeName}`);
        await configureAnswerType(page, type, typeName);
      }
    });

    await test.step("Add a section with a sub-question of every type", async () => {
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "Add Section", exact: true })
        .click();
      await titleQuestion(page, GROUP_TITLE);
      for (const [type, typeName] of [
        ...ANSWER_TYPES,
        ["display", "Display"] as const,
      ]) {
        await groupSection(page)
          .getByRole("button", { name: "Add question here" })
          .click();
        await titleQuestion(page, `Grouped ${typeName}`);
        await configureAnswerType(page, type, typeName);
      }
    });

    await test.step("The canvas shows each type's input, grouped ones inside the section", async () => {
      await expect(page.getByText("Ready to save")).toBeVisible();
      await expectCanvasInputs(page);
    });

    await test.step("Save stores each type at the top level and in the group", async () => {
      const saved = page.waitForResponse(
        (response: Response) =>
          response.request().method() === "PUT" &&
          /\/api\/v1\/questionnaire\/[^/]+\/$/.test(
            new URL(response.url()).pathname,
          ),
      );
      await page.getByRole("button", { name: /^Save Changes/ }).click();
      const response = await saved;
      expect(response.ok()).toBe(true);
      await expectToast(page, "Questionnaire updated successfully");
      const { questions } = (await response.json()) as {
        questions: SavedQuestion[];
      };
      const group = questions.at(-1);
      expect(group?.text).toBe(GROUP_TITLE);
      expect(group?.type).toBe("group");
      expectSavedTypes(questions.slice(0, -1), "Top");
      expectSavedTypes(group?.questions ?? [], "Grouped");
    });

    await test.step("After a reload every input still renders in place", async () => {
      await page.reload();
      await expectCanvasInputs(page);
    });
  });
});
