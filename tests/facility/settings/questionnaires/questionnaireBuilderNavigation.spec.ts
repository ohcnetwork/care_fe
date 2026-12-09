import { expect, test, type Page } from "@playwright/test";
import {
  clickCanvasQuestionLabel,
  createQuestionnaireAndOpenBuilder,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** Imports flat string questions into the freshly-opened builder. */
async function importStringQuestions(
  page: Page,
  titles: string[],
): Promise<void> {
  await page.getByRole("button", { name: "Import Questions" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "scaffold.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        questions: titles.map((text, index) => ({
          text,
          type: "string",
          link_id: `q-${index}`,
        })),
      }),
    ),
  });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expectToast(page, "Questionnaire Imported Successfully");
}

test.describe("Questionnaire v2 builder navigation", () => {
  test("canvas click selects a question; the floating toolbar reorders, duplicates and deletes", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const stamp = Date.now();
    const titles = [`Q One ${stamp}`, `Q Two ${stamp}`, `Q Three ${stamp}`];
    const titleInput = page.getByRole("textbox", { name: "Question Title" });
    const nav = page.getByRole("navigation");

    await createQuestionnaireAndOpenBuilder(page, {
      basePath: `/facility/${facilityId}/settings/questionnaires`,
      title: `QV2 Canvas ${stamp}`,
    });
    await importStringQuestions(page, titles);

    await test.step("Import lands on question 1", async () => {
      await expect(titleInput).toHaveValue(titles[0]);
    });

    await test.step("Clicking a question card on the canvas selects it", async () => {
      await clickCanvasQuestionLabel(questionBlock(page, titles[1]));
      await expect(titleInput).toHaveValue(titles[1]);
    });

    await test.step("Move question up via the floating toolbar", async () => {
      await page.getByRole("button", { name: "Move question up" }).click();
      await expect(
        nav
          .getByRole("button")
          .filter({ hasText: new RegExp(titles.join("|")) }),
      ).toHaveText([titles[1], titles[0], titles[2]]);
    });

    await test.step("Move question down restores the order", async () => {
      await page.getByRole("button", { name: "Move question down" }).click();
      await expect(
        nav
          .getByRole("button")
          .filter({ hasText: new RegExp(titles.join("|")) }),
      ).toHaveText(titles);
    });

    await test.step("Duplicate creates a selected copy right after", async () => {
      await page.getByRole("button", { name: "Duplicate question" }).click();
      await expect(titleInput).toHaveValue(`${titles[1]} (Copy)`);
      await expect(
        nav
          .getByRole("button")
          .filter({ hasText: new RegExp(titles.join("|")) }),
      ).toHaveText([titles[0], titles[1], `${titles[1]} (Copy)`, titles[2]]);
    });

    await test.step("The duplicate persists through save and reload", async () => {
      // Pins cloneSubtree's id/link_id regeneration server-side: a copy
      // reusing the source's ids would be rejected or collapse on save.
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire updated successfully");
      await page.reload();
      await expect(
        nav
          .getByRole("button")
          .filter({ hasText: new RegExp(titles.join("|")) }),
      ).toHaveText([titles[0], titles[1], `${titles[1]} (Copy)`, titles[2]]);
    });

    await test.step("Delete removes the copy via the toolbar", async () => {
      await clickCanvasQuestionLabel(
        questionBlock(page, `${titles[1]} (Copy)`),
      );
      await page.getByRole("button", { name: "Delete question" }).click();
      await expect(
        nav.getByRole("button", { name: `${titles[1]} (Copy)` }),
      ).toBeHidden();
    });

    await test.step("The delete persists through save and reload", async () => {
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire updated successfully");
      await page.reload();
      await expect(
        nav
          .getByRole("button")
          .filter({ hasText: new RegExp(titles.join("|")) }),
      ).toHaveText(titles);
    });
  });

  test("the floating toolbar can't move the first question up or the last one down", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const stamp = Date.now();
    const titles = [`Top ${stamp}`, `Middle ${stamp}`, `Bottom ${stamp}`];
    const titleInput = page.getByRole("textbox", { name: "Question Title" });
    const moveUp = page.getByRole("button", { name: "Move question up" });
    const moveDown = page.getByRole("button", { name: "Move question down" });

    await createQuestionnaireAndOpenBuilder(page, {
      basePath: `/facility/${facilityId}/settings/questionnaires`,
      title: `QV2 Toolbar Ends ${stamp}`,
    });
    await importStringQuestions(page, titles);

    await test.step("The first question can only move down", async () => {
      await clickCanvasQuestionLabel(questionBlock(page, titles[0]));
      await expect(titleInput).toHaveValue(titles[0]);
      await expect(moveUp).toBeDisabled();
      await expect(moveDown).toBeEnabled();
    });

    await test.step("A middle question can move both ways", async () => {
      await clickCanvasQuestionLabel(questionBlock(page, titles[1]));
      await expect(titleInput).toHaveValue(titles[1]);
      await expect(moveUp).toBeEnabled();
      await expect(moveDown).toBeEnabled();
    });

    await test.step("The last question can only move up", async () => {
      await clickCanvasQuestionLabel(questionBlock(page, titles[2]));
      await expect(titleInput).toHaveValue(titles[2]);
      await expect(moveUp).toBeEnabled();
      await expect(moveDown).toBeDisabled();
    });

    await test.step("Moving the middle question down makes it the last", async () => {
      await clickCanvasQuestionLabel(questionBlock(page, titles[1]));
      await moveDown.click();
      await expect(
        page
          .getByRole("navigation")
          .getByRole("button")
          .filter({ hasText: new RegExp(titles.join("|")) }),
      ).toHaveText([titles[0], titles[2], titles[1]]);
      await expect(moveDown).toBeDisabled();
      await expect(moveUp).toBeEnabled();
    });
  });

  test("each untitled question's card shows the missing-title issue until it is titled", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const stamp = Date.now();
    const titled = `Titled ${stamp}`;
    const fixedTitles = [`Fixed A ${stamp}`, `Fixed B ${stamp}`];
    const issue = "Every question needs a title";
    const canvas = page.getByRole("region", { name: "Form canvas" });
    const titleInput = page.getByRole("textbox", { name: "Question Title" });

    await createQuestionnaireAndOpenBuilder(page, {
      basePath: `/facility/${facilityId}/settings/questionnaires`,
      title: `QV2 Card Issues ${stamp}`,
    });
    await importStringQuestions(page, [titled]);

    await test.step("A titled question's card shows no issue", async () => {
      await expect(questionBlock(page, titled)).toHaveCount(1);
      await expect(canvas.getByText(issue)).toHaveCount(0);
      await expect(page.getByText("Ready to save")).toBeVisible();
    });

    await test.step("Two untitled questions each show the issue on their card", async () => {
      const addQuestion = canvas.getByRole("button", {
        name: "Add new question",
      });
      await addQuestion.click();
      await expect(titleInput).toHaveValue("");
      await addQuestion.click();
      await expect(canvas.getByText(issue)).toHaveCount(2);
      await expect(questionBlock(page, titled).getByText(issue)).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "2 to fix" }),
      ).toBeVisible();
    });

    await test.step("Titling one clears only its card", async () => {
      // The second untitled question is the one selected after adding it.
      await titleInput.pressSequentially(fixedTitles[1]);
      await expect(questionBlock(page, fixedTitles[1])).toHaveCount(1);
      await expect(
        questionBlock(page, fixedTitles[1]).getByText(issue),
      ).toHaveCount(0);
      await expect(canvas.getByText(issue)).toHaveCount(1);
      await expect(
        page.getByRole("button", { name: "1 to fix" }),
      ).toBeVisible();
    });

    await test.step("Titling the other clears the last issue and the form saves", async () => {
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "Untitled Question" })
        .click();
      await expect(titleInput).toHaveValue("");
      await titleInput.pressSequentially(fixedTitles[0]);
      await expect(canvas.getByText(issue)).toHaveCount(0);
      await expect(page.getByText("Ready to save")).toBeVisible();
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire updated successfully");
    });
  });

  test("tree nav selects rows and the separator inserts a question between", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const stamp = Date.now();
    const titles = [`First ${stamp}`, `Last ${stamp}`];
    const nav = page.getByRole("navigation");
    const titleInput = page.getByRole("textbox", { name: "Question Title" });

    await createQuestionnaireAndOpenBuilder(page, {
      basePath: `/facility/${facilityId}/settings/questionnaires`,
      title: `QV2 TreeNav ${stamp}`,
    });
    await importStringQuestions(page, titles);

    await test.step("Clicking a nav row selects that question", async () => {
      await nav.getByRole("button", { name: titles[1] }).click();
      await expect(titleInput).toHaveValue(titles[1]);
      await nav.getByRole("button", { name: titles[0] }).click();
      await expect(titleInput).toHaveValue(titles[0]);
    });

    await test.step("The separator + inserts an untitled question between", async () => {
      // Inside the nav, separator "+" buttons come before the footer link —
      // with two questions there is exactly one separator, and it is first.
      await nav
        .getByRole("button", { name: "Add new question" })
        .first()
        .click();
      await expect(titleInput).toHaveValue("");
      const inserted = nav.getByRole("button", { name: "Untitled Question" });
      await expect(inserted).toBeVisible();
      await expect(
        nav.getByRole("button").filter({
          hasText: new RegExp(`${titles.join("|")}|Untitled Question`),
        }),
      ).toHaveText([titles[0], "Untitled Question", titles[1]]);
    });
  });

  test("a top-level question deletes via the editor kebab", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const stamp = Date.now();
    const titles = [`Keep me ${stamp}`, `Delete me ${stamp}`];
    const nav = page.getByRole("navigation");

    await createQuestionnaireAndOpenBuilder(page, {
      basePath: `/facility/${facilityId}/settings/questionnaires`,
      title: `QV2 Delete ${stamp}`,
    });
    await importStringQuestions(page, titles);

    await test.step("Delete the second question", async () => {
      await nav.getByRole("button", { name: titles[1] }).click();
      await page.getByRole("button", { name: "More options" }).click();
      await page.getByRole("menuitem", { name: "Delete question" }).click();
      await expect(nav.getByRole("button", { name: titles[1] })).toBeHidden();
    });

    await test.step("The survivor remains and the delete persists on save", async () => {
      await expect(
        nav.getByRole("button", { name: titles[0], exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire updated successfully");
      await page.reload();
      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue(titles[0]);
      await expect(nav.getByRole("button", { name: titles[1] })).toBeHidden();
    });
  });
});
