import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { atPath } from "tests/helper/history";
import {
  addTopLevelQuestion,
  adminApiHeaders,
  apiBaseUrl,
  createQuestionnaire,
  createQuestionnaireViaApi,
  fetchQuestionnaireViaApi,
  questionnaireHeaderBadges,
  stringQuestion,
} from "tests/helper/questionnaireV2";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

const LIST_PATH = "/admin/questionnaires";

/** The question overview's top-level rows, in display order. */
function questionRows(page: Page) {
  return page
    .getByRole("tabpanel", { name: "Questions", exact: true })
    .locator("[draggable]");
}

/** Opens the More options menu of the overview row showing `text`. */
async function openRowMenu(page: Page, text: string) {
  await questionRows(page)
    .filter({ hasText: text })
    .getByRole("button", { name: "More options" })
    .click();
}

/** An instance draft with two string questions, opened on its detail page. */
async function openTwoQuestionDraft(page: Page) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const first = `First question ${stamp}`;
  const second = `Second question ${stamp}`;
  const questionnaire = await createQuestionnaireViaApi({
    title: `QV2 Overview ${stamp}`,
    slug: `qv2-overview-${stamp}`,
    questions: [stringQuestion(first), stringQuestion(second)],
  });
  const detailPath = `${LIST_PATH}/${questionnaire.id}`;
  await page.goto(detailPath);
  await expect(questionRows(page)).toHaveCount(2);
  return { ...questionnaire, first, second, detailPath };
}

/**
 * The instance detail page's question overview: its links into the studio,
 * reordering, and the Versions tab that records each change of questions.
 */
test.describe("Questionnaire v2 detail questions (admin)", () => {
  test("Add First Question opens the studio, and the saved question shows in the overview", async ({
    page,
  }) => {
    const title = `QV2 First Question ${faker.string.alphanumeric(8)}`;
    const question = `Question ${faker.string.alphanumeric(8)}`;
    const detailUrl = await createQuestionnaire(page, {
      basePath: LIST_PATH,
      title,
    });
    const detailPath = new URL(detailUrl).pathname;

    await test.step("The empty overview's Add First Question opens the studio", async () => {
      await expect(page.getByText("No questions added yet!")).toBeVisible();
      await page.getByRole("button", { name: "Add First Question" }).click();
      await expect(page).toHaveURL(atPath(`${detailPath}/edit`));
    });

    await test.step("Add and save a question there", async () => {
      await addTopLevelQuestion(page, question);
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire updated successfully");
    });

    await test.step("Back on the detail page, the overview lists it", async () => {
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page).toHaveURL(atPath(detailPath));
      await expect(questionRows(page)).toHaveCount(1);
      await expect(questionRows(page).first()).toContainText(`1.${question}`);
      await expect(page.getByText("No questions added yet!")).toBeHidden();
    });
  });

  test("a row's Edit opens the studio on that question; Add Question opens it on the first", async ({
    page,
  }) => {
    const { first, second, detailPath } = await openTwoQuestionDraft(page);
    const questionTitle = page.getByRole("textbox", {
      name: "Question Title",
    });

    await test.step("Edit on the second row selects the second question", async () => {
      await openRowMenu(page, second);
      await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
      // The studio drops ?question= once it has opened that question.
      await expect(page).toHaveURL(atPath(`${detailPath}/edit`));
      await expect(questionTitle).toHaveValue(second);
    });

    await test.step("Add Question opens the studio on the first question", async () => {
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page).toHaveURL(atPath(detailPath));
      await page
        .getByRole("button", { name: "Add Question", exact: true })
        .click();
      await expect(page).toHaveURL(atPath(`${detailPath}/edit`));
      await expect(questionTitle).toHaveValue(first);
    });
  });

  test("reordering stops at the ends and saves each new order as a version", async ({
    page,
  }) => {
    const { title, first, second, detailPath } =
      await openTwoQuestionDraft(page);
    const rows = questionRows(page);
    const badges = questionnaireHeaderBadges(page, title);
    const moveUp = page.getByRole("menuitem", { name: "Move Up" });
    const moveDown = page.getByRole("menuitem", { name: "Move Down" });

    await test.step("The first row can't move up and the last can't move down", async () => {
      await openRowMenu(page, first);
      await expect(moveUp).toBeDisabled();
      await expect(moveDown).toBeEnabled();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await openRowMenu(page, second);
      await expect(moveDown).toBeDisabled();
      await expect(moveUp).toBeEnabled();
    });

    await test.step("Moving the last question up saves v2", async () => {
      await moveUp.click();
      await expectAndDismissToast(page, "Questionnaire updated successfully");
      await expect(rows.nth(0)).toContainText(second);
      await expect(rows.nth(1)).toContainText(first);
      await expect(badges).toHaveText(["Instance", "Draft", "v2"]);
    });

    await test.step("Dragging the first row onto the second swaps them back as v3", async () => {
      await rows.nth(0).dragTo(rows.nth(1));
      await expectAndDismissToast(page, "Questionnaire updated successfully");
      await expect(rows.nth(0)).toContainText(first);
      await expect(rows.nth(1)).toContainText(second);
      await expect(badges).toHaveText(["Instance", "Draft", "v3"]);
    });

    await test.step("The order and both earlier versions survive a reload", async () => {
      await page.reload();
      await expect(rows.nth(0)).toContainText(first);
      await page.getByRole("tab", { name: "Versions" }).click();
      await expect(page).toHaveURL(`${detailPath}?tab=versions`);
      const panel = page.getByRole("tabpanel", { name: "Versions" });
      for (const version of ["v3", "v2", "v1"]) {
        await expect(panel.getByText(version, { exact: true })).toBeVisible();
      }
      await expect(panel.getByRole("button", { name: "Open" })).toHaveCount(2);
    });
  });

  test("sub-questions can't be moved on their own; their group moves and opens in the studio as one row", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const plain = `Plain question ${stamp}`;
    const group = `Vitals group ${stamp}`;
    const subQuestions = [`Pulse ${stamp}`, `Temperature ${stamp}`];
    const questionnaire = await createQuestionnaireViaApi({
      title: `QV2 Group Rows ${stamp}`,
      slug: `qv2-group-rows-${stamp}`,
      questions: [
        stringQuestion(plain),
        {
          ...stringQuestion(group),
          type: "group",
          questions: subQuestions.map((text) => stringQuestion(text)),
        },
      ],
    });
    const detailPath = `${LIST_PATH}/${questionnaire.id}`;
    const panel = page.getByRole("tabpanel", {
      name: "Questions",
      exact: true,
    });
    const rows = questionRows(page);
    const groupRow = rows.filter({ hasText: group });
    const badges = questionnaireHeaderBadges(page, questionnaire.title);

    await page.goto(detailPath);

    await test.step("Expanded sub-questions get no drag handle or menu of their own", async () => {
      await groupRow
        .getByRole("button", { name: "Toggle sub-questions" })
        .click();
      for (const text of subQuestions) {
        await expect(groupRow.getByText(text, { exact: true })).toBeVisible();
      }
      // Only the two top-level rows are draggable and have a menu.
      await expect(rows).toHaveCount(2);
      await expect(
        panel.getByRole("button", { name: "More options" }),
      ).toHaveCount(2);
    });

    // The group is still the second row here, so selecting the first
    // question can't pass for opening the group.
    await test.step("The group's Edit opens the studio on the group", async () => {
      await openRowMenu(page, group);
      await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
      await expect(page).toHaveURL(atPath(`${detailPath}/edit`));
      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue(group);
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page).toHaveURL(atPath(detailPath));
    });

    await test.step("Moving the group up carries its sub-questions, in order", async () => {
      await openRowMenu(page, group);
      await page.getByRole("menuitem", { name: "Move Up" }).click();
      await expectAndDismissToast(page, "Questionnaire updated successfully");
      await expect(rows.nth(0)).toContainText(group);
      await expect(rows.nth(1)).toContainText(plain);
      await expect(badges).toHaveText(["Instance", "Draft", "v2"]);
      const saved = await fetchQuestionnaireViaApi(questionnaire.id);
      expect(saved.questions.map(({ text }) => text)).toEqual([group, plain]);
      expect(saved.questions[0].questions?.map(({ text }) => text)).toEqual(
        subQuestions,
      );
    });
  });

  test("a new questionnaire's Versions tab has no history and Continue Editing opens the studio", async ({
    page,
  }) => {
    const title = `QV2 No History ${faker.string.alphanumeric(8)}`;
    const detailUrl = await createQuestionnaire(page, {
      basePath: LIST_PATH,
      title,
    });
    const detailPath = new URL(detailUrl).pathname;
    const me = (await (
      await fetch(`${apiBaseUrl()}/api/v1/users/getcurrentuser/`, {
        headers: adminApiHeaders(),
      })
    ).json()) as { username: string };
    const panel = page.getByRole("tabpanel", { name: "Versions" });

    await page.getByRole("tab", { name: "Versions" }).click();

    await test.step("Only the current version is listed, with its author", async () => {
      await expect(panel.getByText("v1", { exact: true })).toBeVisible();
      await expect(panel.getByText("Draft", { exact: true })).toBeVisible();
      await expect(panel).toContainText(`Created By: ${me.username}`);
      await expect(panel.getByText("No previous versions yet")).toBeVisible();
      await expect(panel.getByRole("button", { name: "Open" })).toHaveCount(0);
    });

    await test.step("Continue Editing opens the studio", async () => {
      await panel.getByRole("button", { name: "Continue Editing" }).click();
      await expect(page).toHaveURL(atPath(`${detailPath}/edit`));
      await expect(
        page.getByRole("button", { name: "Save Changes" }),
      ).toBeVisible();
    });
  });
});
