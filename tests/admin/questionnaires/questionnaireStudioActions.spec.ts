import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  selectBooleanOption,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  openStudioActions,
  pickActionInstruction,
  saveStudioChanges,
  showMessageStep,
  studioActionCard,
  studioQuestion,
  trackQuestionnaireUpdates,
  type StudioAction,
} from "tests/helper/questionnaireStudio";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

const FEVER_RULE = "Runs when “Fever” equals “Yes”";
const EVERY_SUBMISSION = "Runs on every submission";

/**
 * An encounter questionnaire whose actions can read a required Fever
 * (boolean, `q_fever`) and an optional Note (`q_note`), opened in the
 * studio's Actions panel.
 */
async function openActionsInStudio(
  page: Page,
  {
    actions = [],
    status = "draft",
  }: { actions?: StudioAction[]; status?: "active" | "draft" } = {},
) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const questionnaire = await createStudioQuestionnaire({
    title: `QV2 Studio Actions ${stamp}`,
    slug: `qv2-studio-actions-${stamp}`,
    status,
    questions: [
      studioQuestion("Fever", "boolean", {
        link_id: "fever",
        required: true,
      }),
      studioQuestion("Note", "string", { link_id: "note" }),
    ],
    actions,
  });
  await openQuestionnaireStudio(page, questionnaire.id);
  await openStudioActions(page);
  return { ...questionnaire, stamp };
}

/** The outline's Actions row; it shows how many actions there are. */
function actionsRow(page: Page) {
  return page.getByRole("button", { name: /^Actions\b/ });
}

/** The plain-words line under an action card's title. */
function actionSummary(page: Page, n: number) {
  return studioActionCard(page, n).getByRole("button", {
    name: `Action ${n}`,
    exact: true,
  });
}

/** Adds a step to action `n` and picks what it does. */
async function addStep(page: Page, n: number, name: string) {
  const card = studioActionCard(page, n);
  const pickers = card.getByRole("combobox", { name: "Instruction" });
  const count = await pickers.count();
  await card.getByRole("button", { name: "Add instruction" }).click();
  await pickActionInstruction(pickers.nth(count), name);
}

/**
 * The studio's Actions panel (`/admin/questionnaires/{id}/edit`): actions
 * run after a submission when their condition holds. Each test covers one
 * part of an action; the condition editor has its own spec.
 */
test.describe("Questionnaire v2 studio actions (admin)", () => {
  test("a saved action is removed only after confirming, and the rest renumber", async ({
    page,
  }) => {
    const questionnaire = await openActionsInStudio(page, {
      actions: [
        {
          condition: "q_fever == True",
          instructions: [showMessageStep("Fever alert")],
        },
        { condition: "True", instructions: [showMessageStep("Always shown")] },
      ],
    });
    const confirm = page.getByRole("alertdialog");

    await test.step("Both saved actions are listed in plain words", async () => {
      await expect(actionsRow(page)).toContainText("2");
      await expect(actionSummary(page, 1)).toContainText(
        `${FEVER_RULE} → Show a message`,
      );
      await expect(actionSummary(page, 2)).toContainText(
        `${EVERY_SUBMISSION} → Show a message`,
      );
    });

    await test.step("Cancel keeps the action", async () => {
      await page.getByRole("button", { name: "Remove action 1" }).click();
      await expect(
        confirm.getByRole("heading", { name: "Remove action 1?" }),
      ).toBeVisible();
      await expect(confirm).toContainText(
        "This removes the action from the list only. Click Save to apply the changes.",
      );
      await confirm.getByRole("button", { name: "Cancel" }).click();
      await expect(confirm).toBeHidden();
      await expect(actionSummary(page, 2)).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Save Changes/ }),
      ).toBeDisabled();
    });

    await test.step("Remove drops it from the list; the next one becomes Action 1", async () => {
      await page.getByRole("button", { name: "Remove action 1" }).click();
      await confirm.getByRole("button", { name: "Remove" }).click();
      await expect(studioActionCard(page, 2)).toHaveCount(0);
      await expect(actionSummary(page, 1)).toContainText(
        `${EVERY_SUBMISSION} → Show a message`,
      );
      await expect(actionsRow(page)).toContainText("1");
      // Nothing is saved until Save Changes.
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).actions,
      ).toHaveLength(2);
    });

    await test.step("Save keeps only the remaining action", async () => {
      await saveStudioChanges(page);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).actions,
      ).toEqual([
        { condition: "True", instructions: [showMessageStep("Always shown")] },
      ]);
    });

    await test.step("Removing the last one leaves the empty panel", async () => {
      await page.getByRole("button", { name: "Remove action 1" }).click();
      await confirm.getByRole("button", { name: "Remove" }).click();
      await expect(page.getByText("No actions yet")).toBeVisible();
      await expect(actionsRow(page)).toHaveText("Actions");
      await saveStudioChanges(page);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).actions,
      ).toEqual([]);
    });
  });

  test("an action's steps are added, filled in, removed and saved in order", async ({
    page,
  }) => {
    const questionnaire = await openActionsInStudio(page);
    const card = studioActionCard(page, 1);
    const fixButton = page.getByRole("button", { name: "1 to fix" });
    const message = card.getByRole("textbox", { name: "Message" });

    await test.step("A new action runs on every submission and needs a step", async () => {
      await expect(page.getByText("No actions yet")).toBeVisible();
      await page.getByRole("button", { name: "Add action" }).click();
      await expect(card.getByText(EVERY_SUBMISSION).first()).toBeVisible();
      await expect(actionSummary(page, 1)).toContainText(
        `${EVERY_SUBMISSION} → does nothing yet`,
      );
      await expect(
        card.getByText("An action needs at least one step"),
      ).toBeVisible();
      await expect(fixButton).toBeVisible();
    });

    await test.step("A step needs an instruction, then its required inputs", async () => {
      await card.getByRole("button", { name: "Add instruction" }).click();
      const picker = card.getByRole("combobox", { name: "Instruction" });
      await expect(picker).toHaveText("Choose what to do");
      await expect(
        card.getByText("Choose what each action step does"),
      ).toBeVisible();
      await pickActionInstruction(picker, "Show a message");
      await expect(message).toHaveValue("");
      await expect(
        card.getByText("Fill in the required inputs of the action's steps"),
      ).toBeVisible();
      await message.fill("Check the temperature");
      await expect(page.getByText("Ready to save")).toBeVisible();
    });

    await test.step("A second step sets the encounter priority", async () => {
      await addStep(page, 1, "Set encounter priority");
      // It acts on the encounter, not on the submission itself.
      await expect(card.getByText("Applies to: Encounter")).toBeVisible();
      await card.getByRole("combobox", { name: "Priority" }).click();
      await page.getByRole("option", { name: "Urgent", exact: true }).click();
      await expect(card.getByRole("combobox", { name: "Priority" })).toHaveText(
        "Urgent",
      );
    });

    await test.step("A third step can be removed again", async () => {
      await addStep(page, 1, "Tag the encounter");
      await expect(
        card.getByRole("combobox", { name: "Instruction" }),
      ).toHaveCount(3);
      await card.getByRole("button", { name: "Remove step" }).nth(2).click();
      await expect(
        card.getByRole("combobox", { name: "Instruction" }),
      ).toHaveText(["Show a message", "Set encounter priority"]);
      await expect(actionSummary(page, 1)).toContainText(
        `${EVERY_SUBMISSION} → Show a message, Set encounter priority`,
      );
    });

    await test.step("Save stores the steps in order", async () => {
      await saveStudioChanges(page);
      const [action] = (await fetchStudioQuestionnaire(questionnaire.id))
        .actions;
      expect(action.condition).toBe("True");
      expect(action.instructions).toMatchObject([
        showMessageStep("Check the temperature"),
        { slug: "set_encounter_priority", params: { priority: "urgent" } },
      ]);
    });

    await test.step("After a reload the action opens with its steps", async () => {
      await page.reload();
      await openStudioActions(page);
      await expect(actionSummary(page, 1)).toContainText(
        `${EVERY_SUBMISSION} → Show a message, Set encounter priority`,
      );
      await actionSummary(page, 1).click();
      await expect(message).toHaveValue("Check the temperature");
      await expect(card.getByRole("combobox", { name: "Priority" })).toHaveText(
        "Urgent",
      );
    });
  });

  test("several actions keep their own condition and steps; one is open at a time", async ({
    page,
  }) => {
    const questionnaire = await openActionsInStudio(page);
    const updates = trackQuestionnaireUpdates(page, questionnaire.id);

    await test.step("Action 1 runs when Fever is Yes", async () => {
      await page.getByRole("button", { name: "Add action" }).click();
      const card = studioActionCard(page, 1);
      await card.getByRole("button", { name: "Add a condition" }).click();
      await expect(
        card.getByRole("combobox", { name: "Condition 1 Field" }),
      ).toHaveText("Fever");
      await addStep(page, 1, "Show a message");
      await card.getByRole("textbox", { name: "Message" }).fill("Fever alert");
    });

    await test.step("Adding Action 2 opens it and closes Action 1", async () => {
      await page.getByRole("button", { name: "Add action" }).click();
      await expect(
        studioActionCard(page, 1).getByRole("button", {
          name: "Add a condition",
        }),
      ).toBeHidden();
      await expect(
        studioActionCard(page, 2).getByRole("button", {
          name: "Add a condition",
        }),
      ).toBeVisible();
      await addStep(page, 2, "Show a message");
    });

    await test.step("Action 2's missing message blocks Save and its issue opens Action 2", async () => {
      await page.getByRole("button", { name: /^Save Changes/ }).click();
      await expectToast(
        page,
        "Fill in the required inputs of the action's steps",
      );
      expect(updates).toHaveLength(0);
      await actionSummary(page, 1).click();
      await expect(
        studioActionCard(page, 2).getByRole("textbox", { name: "Message" }),
      ).toBeHidden();
      await page.getByRole("button", { name: "1 to fix" }).click();
      await page
        .getByRole("button", {
          name: /Fill in the required inputs of the action's steps/,
        })
        .filter({ hasText: "Action 2" })
        .click();
      const message = studioActionCard(page, 2).getByRole("textbox", {
        name: "Message",
      });
      await expect(message).toBeVisible();
      await message.fill("Always shown");
    });

    await test.step("A third action can be added and removed", async () => {
      await page.getByRole("button", { name: "Add action" }).click();
      await expect(actionsRow(page)).toContainText("3");
      await page.getByRole("button", { name: "Remove action 3" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Remove" })
        .click();
      await expect(actionsRow(page)).toContainText("2");
      await expect(actionSummary(page, 1)).toContainText(
        `${FEVER_RULE} → Show a message`,
      );
      await expect(actionSummary(page, 2)).toContainText(
        `${EVERY_SUBMISSION} → Show a message`,
      );
    });

    await test.step("Save stores both, in order", async () => {
      await saveStudioChanges(page);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).actions,
      ).toEqual([
        {
          condition: "q_fever == True",
          instructions: [showMessageStep("Fever alert")],
        },
        { condition: "True", instructions: [showMessageStep("Always shown")] },
      ]);
      await page.reload();
      await openStudioActions(page);
      await expect(actionSummary(page, 1)).toContainText(
        `${FEVER_RULE} → Show a message`,
      );
      await expect(actionSummary(page, 2)).toContainText(
        `${EVERY_SUBMISSION} → Show a message`,
      );
    });
  });

  test("an action authored in the studio runs on submission only when its condition holds", async ({
    page,
  }) => {
    const questionnaire = await openActionsInStudio(page, { status: "active" });
    const alert = `Fever alert ${questionnaire.stamp}`;
    const fillUrl = `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaire.id}`;
    const alertToast = page
      .locator("li[data-sonner-toast]")
      .filter({ hasText: alert });

    await test.step("Author: show a message when Fever is Yes", async () => {
      await page.getByRole("button", { name: "Add action" }).click();
      const card = studioActionCard(page, 1);
      await card.getByRole("button", { name: "Add a condition" }).click();
      await addStep(page, 1, "Show a message");
      await card.getByRole("textbox", { name: "Message" }).fill(alert);
      await saveStudioChanges(page);
    });

    await test.step("Fever No: the submission goes through without the message", async () => {
      await page.goto(fillUrl);
      await expect(questionBlock(page, "Fever")).toBeVisible();
      await selectBooleanOption(page, "Fever", "No");
      // Action results come back with the submission, so they would show
      // with its success toast.
      await submitAndExpectSuccess(page);
      await expect(alertToast).toHaveCount(0);
    });

    await test.step("Fever Yes: the submission shows the message", async () => {
      await page.goto(fillUrl);
      await selectBooleanOption(page, "Fever", "Yes");
      await submitAndExpectSuccess(page);
      await expect(alertToast).toContainText("Show a message");
    });
  });
});
