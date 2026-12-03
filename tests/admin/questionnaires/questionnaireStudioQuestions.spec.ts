import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  saveStudioChanges,
  studioOutline,
  studioQuestion,
  studioTopLevelRows,
  trackQuestionnaireUpdates,
  type StudioQuestion,
} from "tests/helper/questionnaireStudio";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * A saved draft with a string, a choice and a group of two numbers, opened
 * in the studio:
 *
 *   Chief complaint · Pain level (Mild, Severe) · Vitals [Pulse, Temperature]
 */
async function openSavedQuestionsInStudio(page: Page) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const complaint = studioQuestion("Chief complaint", "string");
  const pain = studioQuestion("Pain level", "choice", {
    answer_option: [{ value: "Mild" }, { value: "Severe" }],
  });
  const pulse = studioQuestion("Pulse", "integer");
  const temperature = studioQuestion("Temperature", "decimal");
  const vitals = studioQuestion("Vitals", "group", {
    questions: [pulse, temperature],
  });
  const questionnaire = await createStudioQuestionnaire({
    title: `QV2 Studio Questions ${stamp}`,
    slug: `qv2-studio-questions-${stamp}`,
    questions: [complaint, pain, vitals],
  });
  await openQuestionnaireStudio(page, questionnaire.id);
  return { id: questionnaire.id, complaint, pain, vitals, pulse, temperature };
}

/** The outline row of the question titled `text`, at any depth. */
function outlineRow(page: Page, text: string) {
  return studioOutline(page).getByRole("button", { name: text, exact: true });
}

/** The fields a save must not change on a question nobody edited. */
function identity({ id, link_id, text, type }: StudioQuestion) {
  return { id, link_id, text, type };
}

/**
 * Editing a questionnaire that already has saved questions in the studio
 * (`/admin/questionnaires/{id}/edit`), and where the outline's Add new
 * question and Add Section put what they add.
 */
test.describe("Questionnaire v2 studio saved questions (admin)", () => {
  test("a saved question opens from the outline and its edits save in place", async ({
    page,
  }) => {
    const saved = await openSavedQuestionsInStudio(page);
    const titleBox = page.getByRole("textbox", { name: "Question Title" });
    const options = page.getByPlaceholder("Option Value");

    await test.step("The studio opens on the first saved question", async () => {
      await expect(outlineRow(page, "Chief complaint")).toHaveAttribute(
        "aria-current",
        "true",
      );
      await expect(titleBox).toHaveValue("Chief complaint");
    });

    await test.step("The outline opens another saved question with what it stores", async () => {
      await outlineRow(page, "Pain level").click();
      await expect(outlineRow(page, "Pain level")).toHaveAttribute(
        "aria-current",
        "true",
      );
      await expect(titleBox).toHaveValue("Pain level");
      // The picker shows the type's name followed by its description.
      await expect(
        page.getByRole("combobox", { name: "Question Type" }),
      ).toHaveText(/^Choice/);
      await expect(options).toHaveCount(2);
      await expect(options.nth(0)).toHaveValue("Mild");
      await expect(options.nth(1)).toHaveValue("Severe");
    });

    await test.step("Its title, helper text, required flag and options change", async () => {
      await titleBox.fill("Pain severity");
      await page
        .getByRole("textbox", { name: /^Helper text/ })
        .fill("Ask the patient to pick one");
      await page.getByRole("checkbox", { name: "Required" }).check();
      await page.getByRole("button", { name: "Add Option" }).click();
      await options.nth(2).fill("Moderate");
      // The canvas and the outline follow the edits before anything is saved.
      await expect(questionBlock(page, "Pain severity")).toBeVisible();
      await expect(outlineRow(page, "Pain severity")).toBeVisible();
    });

    await test.step("Save keeps the question's identity and leaves the others alone", async () => {
      await saveStudioChanges(page);
      const { questions } = await fetchStudioQuestionnaire(saved.id);
      expect(questions).toHaveLength(3);
      expect(questions[1]).toMatchObject({
        id: saved.pain.id,
        link_id: saved.pain.link_id,
        text: "Pain severity",
        description: "Ask the patient to pick one",
        type: "choice",
        required: true,
      });
      expect(questions[1].answer_option?.map(({ value }) => value)).toEqual([
        "Mild",
        "Severe",
        "Moderate",
      ]);
      expect(identity(questions[0])).toEqual(identity(saved.complaint));
      expect(identity(questions[2])).toEqual(identity(saved.vitals));
      expect(questions[2].questions?.map(identity)).toEqual(
        [saved.pulse, saved.temperature].map(identity),
      );
    });

    await test.step("After a reload the question opens with the saved edits", async () => {
      await page.reload();
      await outlineRow(page, "Pain severity").click();
      await expect(titleBox).toHaveValue("Pain severity");
      await expect(
        page.getByRole("textbox", { name: /^Helper text/ }),
      ).toHaveValue("Ask the patient to pick one");
      await expect(
        page.getByRole("checkbox", { name: "Required" }),
      ).toBeChecked();
      await expect(options).toHaveCount(3);
      await expect(options.nth(2)).toHaveValue("Moderate");
    });
  });

  test("a saved sub-question is edited inside its group and stays there", async ({
    page,
  }) => {
    const saved = await openSavedQuestionsInStudio(page);
    const titleBox = page.getByRole("textbox", { name: "Question Title" });
    const typePicker = page.getByRole("combobox", { name: "Question Type" });

    await test.step("The outline reaches the sub-question under its group", async () => {
      await expect(studioTopLevelRows(page)).toHaveText([
        "Chief complaint",
        "Pain level",
        "Vitals",
      ]);
      await outlineRow(page, "Temperature").click();
      await expect(page.getByText("Subquestion of Vitals")).toBeVisible();
      await expect(titleBox).toHaveValue("Temperature");
      await expect(typePicker).toHaveText(/^Decimal/);
    });

    await test.step("Its title, type and required flag change", async () => {
      await titleBox.fill("Body temperature");
      await typePicker.click();
      await page
        .locator('[data-slot="command-item"][data-value="integer"]')
        .click();
      await expect(typePicker).toHaveText(/^Integer/);
      await page.getByRole("checkbox", { name: "Required" }).check();
    });

    await test.step("Save keeps it in its group, in its place", async () => {
      await saveStudioChanges(page);
      const { questions } = await fetchStudioQuestionnaire(saved.id);
      expect(questions.map(identity)).toEqual(
        [saved.complaint, saved.pain, saved.vitals].map(identity),
      );
      const [pulse, temperature] = questions[2].questions ?? [];
      expect(identity(pulse)).toEqual(identity(saved.pulse));
      expect(temperature).toMatchObject({
        id: saved.temperature.id,
        link_id: saved.temperature.link_id,
        text: "Body temperature",
        type: "integer",
        required: true,
      });
      await expect(studioTopLevelRows(page)).toHaveText([
        "Chief complaint",
        "Pain level",
        "Vitals",
      ]);
      await expect(outlineRow(page, "Body temperature")).toBeVisible();
    });
  });

  test("Add new question adds a top-level question even while a sub-question is selected", async ({
    page,
  }) => {
    const saved = await openSavedQuestionsInStudio(page);
    const titleBox = page.getByRole("textbox", { name: "Question Title" });

    await test.step("With Pulse selected, the outline's Add new question adds after Vitals", async () => {
      await outlineRow(page, "Pulse").click();
      await expect(page.getByText("Subquestion of Vitals")).toBeVisible();
      // The insert-between "+" buttons share the name; only the footer link
      // shows it as text.
      await studioOutline(page)
        .getByRole("button", { name: "Add new question" })
        .filter({ hasText: "Add new question" })
        .click();
      await expect(titleBox).toHaveValue("");
      await expect(titleBox).toBeFocused();
      await expect(page.getByText(/^Subquestion of/)).toBeHidden();
      await expect(studioTopLevelRows(page)).toHaveText([
        "Chief complaint",
        "Pain level",
        "Vitals",
        "Untitled Question",
      ]);
    });

    await test.step("It saves as a top-level question; the group keeps its two", async () => {
      await titleBox.fill("Follow-up notes");
      await saveStudioChanges(page);
      const { questions } = await fetchStudioQuestionnaire(saved.id);
      expect(questions).toHaveLength(4);
      expect(questions[3]).toMatchObject({
        text: "Follow-up notes",
        type: "string",
      });
      expect(questions[3].questions ?? []).toEqual([]);
      expect(questions[2].questions?.map(identity)).toEqual(
        [saved.pulse, saved.temperature].map(identity),
      );
    });
  });

  test("Add Section adds a top-level group, which saves once it has a sub-question", async ({
    page,
  }) => {
    const saved = await openSavedQuestionsInStudio(page);
    const updates = trackQuestionnaireUpdates(page, saved.id);
    const titleBox = page.getByRole("textbox", { name: "Question Title" });

    await test.step("With Pulse selected, Add Section adds a group after Vitals", async () => {
      await outlineRow(page, "Pulse").click();
      await page
        .getByRole("button", { name: "Add Section", exact: true })
        .click();
      await expect(titleBox).toHaveValue("");
      await expect(page.getByText(/^Subquestion of/)).toBeHidden();
      await expect(
        page.getByRole("combobox", { name: "Question Type" }),
      ).toHaveText(/^Simple Group/);
      await expect(studioTopLevelRows(page)).toHaveText([
        "Chief complaint",
        "Pain level",
        "Vitals",
        "Untitled Question",
      ]);
      await titleBox.fill("Discharge");
    });

    await test.step("An empty section can't be saved", async () => {
      await page.getByRole("button", { name: /^Save Changes/ }).click();
      await expectToast(
        page,
        "Group questions must contain at least one sub-question",
      );
      expect(updates).toHaveLength(0);
    });

    await test.step("Add Sub-Question fills it, and it saves as a top-level group", async () => {
      await page.getByRole("button", { name: "Add Sub-Question" }).click();
      await expect(page.getByText("Subquestion of Discharge")).toBeVisible();
      await titleBox.fill("Discharge advice");
      await saveStudioChanges(page);
      const { questions } = await fetchStudioQuestionnaire(saved.id);
      expect(questions.map(({ text }) => text)).toEqual([
        "Chief complaint",
        "Pain level",
        "Vitals",
        "Discharge",
      ]);
      expect(questions[3]).toMatchObject({ type: "group" });
      expect(
        questions[3].questions?.map(({ text, type }) => ({ text, type })),
      ).toEqual([{ text: "Discharge advice", type: "string" }]);
      expect(questions[2].questions).toHaveLength(2);
      await expect(studioTopLevelRows(page)).toHaveText([
        "Chief complaint",
        "Pain level",
        "Vitals",
        "Discharge",
      ]);
      await expect(outlineRow(page, "Discharge advice")).toBeVisible();
    });
  });
});
