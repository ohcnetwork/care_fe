import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  saveStudioChanges,
  studioOutline,
  studioQuestion,
  studioTopLevelRows,
  type StudioQuestion,
} from "tests/helper/questionnaireStudio";
import { questionBlock } from "tests/helper/questionnaireV2";

test.use({ storageState: "tests/.auth/user.json" });

/** "Question 01" … "Question {count}", zero-padded so they sort as shown. */
function numberedTitles(prefix: string, count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `${prefix} ${String(index + 1).padStart(2, "0")}`,
  );
}

/** A draft with `questions`, opened in the studio. */
async function openInStudio(page: Page, questions: StudioQuestion[]) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const questionnaire = await createStudioQuestionnaire({
    title: `QV2 Studio Outline ${stamp}`,
    slug: `qv2-studio-outline-${stamp}`,
    questions,
  });
  await openQuestionnaireStudio(page, questionnaire.id);
  return questionnaire;
}

/** The outline row of the question titled `text`, at any depth. */
function outlineRow(page: Page, text: string) {
  return studioOutline(page).getByRole("button", { name: text, exact: true });
}

/** The rows listed directly under the group row titled `group`. */
function childRows(page: Page, group: string) {
  return outlineRow(page, group)
    .locator("xpath=following-sibling::div[1]")
    .locator(":scope > button");
}

/** How far a row is indented: its left edge on screen. */
async function leftEdge(row: Locator): Promise<number> {
  const box = await row.boundingBox();
  if (!box) throw new Error("The outline row is not rendered");
  return box.x;
}

/** Selects `text` in the outline and checks the inspector and canvas follow. */
async function selectInOutline(page: Page, text: string) {
  const row = outlineRow(page, text);
  await row.click();
  await expect(row).toBeInViewport();
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(
    page.getByRole("textbox", { name: "Question Title" }),
  ).toHaveValue(text);
}

/**
 * The studio outline (`/admin/questionnaires/{id}/edit`) with more
 * questions than fit on screen, and with groups nested four deep.
 */
test.describe("Questionnaire v2 studio outline (admin)", () => {
  test("25 top-level questions are all listed and each one can be reached", async ({
    page,
  }) => {
    const titles = numberedTitles("Question", 25);
    const questionnaire = await openInStudio(
      page,
      titles.map((title) => studioQuestion(title)),
    );
    const rows = studioTopLevelRows(page);

    await test.step("Every question has its own row, in order", async () => {
      await expect(rows).toHaveText(titles);
      await expect(
        studioOutline(page).locator("xpath=..").getByText("25 questions"),
      ).toBeVisible();
      // More rows than the screen holds: the last one starts out of view.
      await expect(outlineRow(page, "Question 25")).not.toBeInViewport();
    });

    await test.step("The 21st and the last row open their question", async () => {
      for (const title of ["Question 21", "Question 25"]) {
        await selectInOutline(page, title);
        // The canvas scrolls to the question the outline opened.
        await expect(questionBlock(page, title)).toBeInViewport();
      }
    });

    await test.step("Below the last row, Add new question still adds one at the end", async () => {
      await studioOutline(page)
        .getByRole("button", { name: "Add new question" })
        .filter({ hasText: "Add new question" })
        .click();
      await page
        .getByRole("textbox", { name: "Question Title" })
        .fill("Question 26");
      await expect(rows).toHaveCount(26);
      await expect(rows.last()).toHaveText("Question 26");
      await expect(rows.last()).toBeInViewport();
      await saveStudioChanges(page);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).questions.map(
          ({ text }) => text,
        ),
      ).toEqual([...titles, "Question 26"]);
    });
  });

  test("a group with 22 sub-questions lists them all under it", async ({
    page,
  }) => {
    const items = numberedTitles("Item", 22);
    await openInStudio(page, [
      studioQuestion("Long section", "group", {
        questions: items.map((title) => studioQuestion(title)),
      }),
      studioQuestion("After section"),
    ]);

    await test.step("All 22 rows sit under the group, indented one level", async () => {
      await expect(studioTopLevelRows(page)).toHaveText([
        "Long section",
        "After section",
      ]);
      await expect(childRows(page, "Long section")).toHaveText(items);
      const groupEdge = await leftEdge(outlineRow(page, "Long section"));
      const [first, last] = await Promise.all([
        leftEdge(outlineRow(page, "Item 01")),
        leftEdge(outlineRow(page, "Item 22")),
      ]);
      expect(first).toBeGreaterThan(groupEdge);
      expect(last).toBe(first);
      await expect(
        studioOutline(page).locator("xpath=..").getByText("23 questions"),
      ).toBeVisible();
    });

    await test.step("The last sub-question and the question after the group can be reached", async () => {
      await expect(outlineRow(page, "After section")).not.toBeInViewport();
      await selectInOutline(page, "Item 22");
      await expect(page.getByText("Subquestion of Long section")).toBeVisible();
      await expect(questionBlock(page, "Item 22")).toBeInViewport();
      await selectInOutline(page, "After section");
      await expect(page.getByText(/^Subquestion of/)).toBeHidden();
    });
  });

  test("groups nested four deep show under their parents and save edits in place", async ({
    page,
  }) => {
    const levels = ["Level 1", "Level 2", "Level 3", "Level 4"];
    const deepest = studioQuestion("Deepest question");
    // Level 1 › Level 2 › Level 3 › Level 4 › Deepest question, and a note
    // beside each nested group so every level holds more than one row.
    const tree = levels.reduceRight<StudioQuestion>(
      (child, level, index) =>
        studioQuestion(level, "group", {
          questions:
            index === levels.length - 1
              ? [child]
              : [child, studioQuestion(`${levels[index + 1]} note`)],
        }),
      deepest,
    );
    const questionnaire = await openInStudio(page, [tree]);

    await test.step("Each level lists its own rows", async () => {
      await expect(studioTopLevelRows(page)).toHaveText(["Level 1"]);
      await expect(childRows(page, "Level 1")).toHaveText([
        "Level 2",
        "Level 2 note",
      ]);
      await expect(childRows(page, "Level 2")).toHaveText([
        "Level 3",
        "Level 3 note",
      ]);
      await expect(childRows(page, "Level 3")).toHaveText([
        "Level 4",
        "Level 4 note",
      ]);
      await expect(childRows(page, "Level 4")).toHaveText(["Deepest question"]);
    });

    await test.step("Each level is indented further than its parent", async () => {
      const edges = await Promise.all(
        [...levels, "Deepest question"].map((text) =>
          leftEdge(outlineRow(page, text)),
        ),
      );
      for (let depth = 1; depth < edges.length; depth += 1) {
        expect(edges[depth]).toBeGreaterThan(edges[depth - 1]);
      }
      // A note sits level with the group beside it.
      expect(await leftEdge(outlineRow(page, "Level 3 note"))).toBe(edges[2]);
    });

    await test.step("Each level opens with its parent named", async () => {
      for (const [index, level] of levels.entries()) {
        await selectInOutline(page, level);
        if (index > 0) {
          await expect(
            page.getByText(`Subgroup of ${levels[index - 1]}`),
          ).toBeVisible();
        }
      }
      await selectInOutline(page, "Deepest question");
      await expect(page.getByText("Subquestion of Level 4")).toBeVisible();
      await expect(questionBlock(page, "Deepest question")).toBeInViewport();
    });

    await test.step("An edit at the deepest level saves in place", async () => {
      await page
        .getByRole("textbox", { name: "Question Title" })
        .fill("Deepest question edited");
      await expect(childRows(page, "Level 4")).toHaveText([
        "Deepest question edited",
      ]);
      await saveStudioChanges(page);
      const { questions } = await fetchStudioQuestionnaire(questionnaire.id);
      expect(questions).toHaveLength(1);
      let node = questions[0];
      for (const level of levels) {
        expect(node).toMatchObject({ text: level, type: "group" });
        node = node.questions?.[0] as StudioQuestion;
      }
      expect(node).toMatchObject({
        id: deepest.id,
        text: "Deepest question edited",
      });
    });
  });
});
