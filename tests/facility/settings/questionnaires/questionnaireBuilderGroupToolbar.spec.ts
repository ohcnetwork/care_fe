import { expect, test, type Page, type Response } from "@playwright/test";
import {
  clickCanvasQuestionLabel,
  createQuestionnaireAndOpenBuilder,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

interface SavedQuestion {
  id: string;
  link_id: string;
  text: string;
  questions?: SavedQuestion[];
}

/** Imports a question tree into the freshly-opened builder. */
async function importQuestions(page: Page, questions: object[]): Promise<void> {
  await page.getByRole("button", { name: "Import Questions" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "scaffold.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ questions })),
  });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expectToast(page, "Questionnaire Imported Successfully");
}

/** Intro, a two-question group, then Outro — all titled with `stamp`. */
function scaffold(stamp: number) {
  const titles = {
    intro: `Intro ${stamp}`,
    group: `Vitals ${stamp}`,
    first: `Pulse ${stamp}`,
    second: `BP ${stamp}`,
    outro: `Outro ${stamp}`,
  };
  const questions = [
    { text: titles.intro, type: "string", link_id: "intro" },
    {
      text: titles.group,
      type: "group",
      link_id: "vitals",
      questions: [
        { text: titles.first, type: "string", link_id: "vitals_pulse" },
        { text: titles.second, type: "string", link_id: "vitals_bp" },
      ],
    },
    { text: titles.outro, type: "string", link_id: "outro" },
  ];
  return { titles, questions };
}

function formCanvas(page: Page) {
  return page.getByRole("region", { name: "Form canvas" });
}

/** A top-level group's section on the edit canvas. */
function groupSection(page: Page, title: string) {
  return formCanvas(page)
    .locator("section[data-question-id]")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
}

/** Selects a top-level group by clicking its heading on the canvas. */
async function selectGroup(page: Page, title: string): Promise<void> {
  await groupSection(page, title)
    .getByRole("heading", { name: title, exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Question Title" }),
  ).toHaveValue(title);
}

/** The outline's question rows, in order, among `titles`. */
function outlineRows(page: Page, titles: string[]) {
  const escaped = titles.map((title) =>
    title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  return page
    .getByRole("navigation")
    .getByRole("button")
    .filter({ hasText: new RegExp(`^(${escaped.join("|")})$`) });
}

function toolbarButton(page: Page, name: string) {
  return formCanvas(page).getByRole("button", { name, exact: true });
}

/** Saves and returns the stored top-level questions from the PUT reply. */
async function saveQuestions(page: Page): Promise<SavedQuestion[]> {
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
  return ((await response.json()) as { questions: SavedQuestion[] }).questions;
}

test.describe("Questionnaire v2 builder group toolbar", () => {
  test("a group's toolbar moves, copies and deletes the group with its sub-questions", async ({
    page,
  }) => {
    const stamp = Date.now();
    const { titles, questions } = scaffold(stamp);
    const copyTitle = `${titles.group} (Copy)`;
    const allTitles = [...Object.values(titles), copyTitle];

    await createQuestionnaireAndOpenBuilder(page, {
      basePath: `/facility/${getFacilityId()}/settings/questionnaires`,
      title: `QV2 Group Toolbar ${stamp}`,
    });
    await importQuestions(page, questions);

    await test.step("Clicking the group's heading selects the whole group", async () => {
      await selectGroup(page, titles.group);
      await expect(toolbarButton(page, "Move question up")).toBeEnabled();
      await expect(toolbarButton(page, "Move question down")).toBeEnabled();
    });

    await test.step("Move up takes the group, sub-questions included, to the top", async () => {
      await toolbarButton(page, "Move question up").click();
      await expect(outlineRows(page, allTitles)).toHaveText([
        titles.group,
        titles.first,
        titles.second,
        titles.intro,
        titles.outro,
      ]);
      await expect(toolbarButton(page, "Move question up")).toBeDisabled();
    });

    await test.step("Move down twice takes it to the bottom", async () => {
      await toolbarButton(page, "Move question down").click();
      await toolbarButton(page, "Move question down").click();
      await expect(outlineRows(page, allTitles)).toHaveText([
        titles.intro,
        titles.outro,
        titles.group,
        titles.first,
        titles.second,
      ]);
      await expect(toolbarButton(page, "Move question down")).toBeDisabled();
      await expect(
        groupSection(page, titles.group).locator("label"),
      ).toHaveText([titles.first, titles.second]);
    });

    await test.step("Duplicate adds a selected copy of the group and its sub-questions", async () => {
      await toolbarButton(page, "Duplicate question").click();
      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue(copyTitle);
      await expect(groupSection(page, copyTitle).locator("label")).toHaveText([
        titles.first,
        titles.second,
      ]);
      // Repeated sub-question titles get link-id suffixes in the outline, so
      // only the top-level rows are compared there.
      await expect(
        outlineRows(page, [
          titles.intro,
          titles.outro,
          titles.group,
          copyTitle,
        ]),
      ).toHaveText([titles.intro, titles.outro, titles.group, copyTitle]);
    });

    await test.step("The copy saves with ids and link ids of its own", async () => {
      const saved = await saveQuestions(page);
      expect(saved.map((question) => question.text)).toEqual([
        titles.intro,
        titles.outro,
        titles.group,
        copyTitle,
      ]);
      const [original, copy] = saved.slice(2);
      expect(copy.questions?.map((question) => question.text)).toEqual([
        titles.first,
        titles.second,
      ]);
      const originalIds = [original, ...(original.questions ?? [])];
      const copyIds = [copy, ...(copy.questions ?? [])];
      for (const key of ["id", "link_id"] as const) {
        const originalValues = new Set(originalIds.map((q) => q[key]));
        for (const question of copyIds) {
          expect(originalValues.has(question[key])).toBe(false);
        }
      }
    });

    await test.step("After a reload, deleting the copy removes its sub-questions too", async () => {
      await page.reload();
      await selectGroup(page, copyTitle);
      await toolbarButton(page, "Delete question").click();
      await expect(groupSection(page, copyTitle)).toHaveCount(0);
      await expect(outlineRows(page, allTitles)).toHaveText([
        titles.intro,
        titles.outro,
        titles.group,
        titles.first,
        titles.second,
      ]);
    });

    await test.step("The delete saves and leaves the original group whole", async () => {
      const saved = await saveQuestions(page);
      expect(saved.map((question) => question.text)).toEqual([
        titles.intro,
        titles.outro,
        titles.group,
      ]);
      expect(saved[2].questions?.map((question) => question.text)).toEqual([
        titles.first,
        titles.second,
      ]);
    });
  });

  test("a sub-question's toolbar moves, copies and deletes it inside its group only", async ({
    page,
  }) => {
    const stamp = Date.now();
    const { titles, questions } = scaffold(stamp);
    const copyTitle = `${titles.first} (Copy)`;
    const group = () => groupSection(page, titles.group);

    await createQuestionnaireAndOpenBuilder(page, {
      basePath: `/facility/${getFacilityId()}/settings/questionnaires`,
      title: `QV2 Sub Toolbar ${stamp}`,
    });
    await importQuestions(page, questions);

    await test.step("The first sub-question can't move up out of its group", async () => {
      await clickCanvasQuestionLabel(questionBlock(page, titles.first));
      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue(titles.first);
      await expect(toolbarButton(page, "Move question up")).toBeDisabled();
      await expect(toolbarButton(page, "Move question down")).toBeEnabled();
    });

    await test.step("Move down swaps it with its sibling, then stops at the group's end", async () => {
      await toolbarButton(page, "Move question down").click();
      await expect(group().locator("label")).toHaveText([
        titles.second,
        titles.first,
      ]);
      await expect(toolbarButton(page, "Move question up")).toBeEnabled();
      // Outro follows the group, but a sub-question never leaves it.
      await expect(toolbarButton(page, "Move question down")).toBeDisabled();
    });

    await test.step("Duplicate places the copy right after it, inside the group", async () => {
      await toolbarButton(page, "Duplicate question").click();
      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue(copyTitle);
      await expect(group().locator("label")).toHaveText([
        titles.second,
        titles.first,
        copyTitle,
      ]);
    });

    await test.step("Delete removes only the selected sub-question", async () => {
      await clickCanvasQuestionLabel(questionBlock(page, titles.second));
      await toolbarButton(page, "Delete question").click();
      await expect(group().locator("label")).toHaveText([
        titles.first,
        copyTitle,
      ]);
    });

    await test.step("The group's new order saves and survives a reload", async () => {
      const saved = await saveQuestions(page);
      expect(saved.map((question) => question.text)).toEqual([
        titles.intro,
        titles.group,
        titles.outro,
      ]);
      expect(saved[1].questions?.map((question) => question.text)).toEqual([
        titles.first,
        copyTitle,
      ]);
      await page.reload();
      await expect(group().locator("label")).toHaveText([
        titles.first,
        copyTitle,
      ]);
    });
  });

  test("group and sub-question cards show their save issue until it is fixed", async ({
    page,
  }) => {
    const stamp = Date.now();
    const groupTitle = `Vitals ${stamp}`;
    const childTitle = `Pulse ${stamp}`;
    const emptyGroupIssue =
      "Group questions must contain at least one sub-question";
    const untitledIssue = "Every question needs a title";
    const group = () => groupSection(page, groupTitle);

    await createQuestionnaireAndOpenBuilder(page, {
      basePath: `/facility/${getFacilityId()}/settings/questionnaires`,
      title: `QV2 Group Issues ${stamp}`,
    });
    await importQuestions(page, [
      {
        text: groupTitle,
        type: "group",
        link_id: "vitals",
        questions: [{ text: childTitle, type: "string", link_id: "pulse" }],
      },
    ]);

    await test.step("A group with a titled sub-question shows no issue", async () => {
      await expect(group()).toHaveCount(1);
      await expect(group().getByText(emptyGroupIssue)).toHaveCount(0);
      await expect(page.getByText("Ready to save")).toBeVisible();
    });

    await test.step("Deleting its only sub-question flags the group's card", async () => {
      await clickCanvasQuestionLabel(questionBlock(page, childTitle));
      await toolbarButton(page, "Delete question").click();
      await expect(group().getByText(emptyGroupIssue)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "1 to fix" }),
      ).toBeVisible();
    });

    await test.step("An untitled sub-question clears the group's issue and shows its own", async () => {
      await group().getByRole("button", { name: "Add question here" }).click();
      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue("");
      await expect(group().getByText(emptyGroupIssue)).toHaveCount(0);
      await expect(group().getByText(untitledIssue)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "1 to fix" }),
      ).toBeVisible();
    });

    await test.step("Titling the sub-question clears the last issue", async () => {
      await page
        .getByRole("textbox", { name: "Question Title" })
        .pressSequentially(childTitle);
      await expect(group().getByText(untitledIssue)).toHaveCount(0);
      await expect(page.getByText("Ready to save")).toBeVisible();
      const saved = await saveQuestions(page);
      expect(saved[0].questions?.map((question) => question.text)).toEqual([
        childTitle,
      ]);
    });
  });
});
