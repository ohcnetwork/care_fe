import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  openStudioActions,
  pickActionInstruction,
  saveStudioChanges,
  showMessageStep,
  type StudioAction,
  studioActionCard,
  studioOutline,
  studioQuestion,
  type StudioQuestion,
  trackQuestionnaireUpdates,
} from "tests/helper/questionnaireStudio";
import { dismissToasts, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

/** Required Fever (boolean), Temperature (decimal) and Triage (Low/High), and an optional Note. */
function answerQuestions(): StudioQuestion[] {
  return [
    studioQuestion("Fever", "boolean", {
      link_id: "fever",
      required: true,
    }),
    studioQuestion("Temperature", "decimal", {
      link_id: "temp",
      required: true,
    }),
    studioQuestion("Triage", "choice", {
      link_id: "triage",
      required: true,
      answer_option: [{ value: "Low" }, { value: "High" }],
    }),
    studioQuestion("Note", "string", { link_id: "note" }),
  ];
}

/** An encounter draft with `questions` and `actions`, opened in the studio. */
async function openInStudio(
  page: Page,
  questions: StudioQuestion[],
  actions: StudioAction[] = [],
) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const questionnaire = await createStudioQuestionnaire({
    title: `QV2 Studio Conditions ${stamp}`,
    slug: `qv2-studio-conditions-${stamp}`,
    questions,
    actions,
  });
  await openQuestionnaireStudio(page, questionnaire.id);
  return questionnaire;
}

/** Adds Action 1 with a "Show a message" step, so only its condition is left to author. */
async function addMessageAction(page: Page) {
  await openStudioActions(page);
  await page.getByRole("button", { name: "Add action" }).click();
  const card = studioActionCard(page, 1);
  await card.getByRole("button", { name: "Add instruction" }).click();
  await pickActionInstruction(
    card.getByRole("combobox", { name: "Instruction" }),
    "Show a message",
  );
  await card.getByRole("textbox", { name: "Message" }).fill("Check");
  return card;
}

/** Picks `option` in a condition row's Field, Operator or Value select. */
async function choose(page: Page, select: string, option: string) {
  await page.getByRole("combobox", { name: select, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** The Delete button of condition row `n`. */
function deleteCondition(page: Page, n: number) {
  return studioActionCard(page, 1)
    .getByText(`Condition ${n}`, { exact: true })
    .locator("..")
    .getByRole("button", { name: "Delete" });
}

/** Action 1's plain-words line. */
function actionSummary(page: Page) {
  return studioActionCard(page, 1).getByRole("button", {
    name: "Action 1",
    exact: true,
  });
}

/**
 * The "When" half of a studio action (`/admin/questionnaires/{id}/edit`):
 * condition rows, the expression editor, and how the conditions follow the
 * questionnaire's questions as they are picked, moved and deleted.
 */
test.describe("Questionnaire v2 studio action conditions (admin)", () => {
  test("conditions are added, joined with AND or OR, retargeted and deleted", async ({
    page,
  }) => {
    const questionnaire = await openInStudio(page, answerQuestions());
    const card = await addMessageAction(page);
    const runWhen = card.getByRole("radiogroup", { name: "Run when" });

    await test.step("A first condition starts on the first answer", async () => {
      await card.getByRole("button", { name: "Add a condition" }).click();
      await expect(
        card.getByRole("combobox", { name: "Condition 1 Field" }),
      ).toHaveText("Fever");
      await expect(
        card.getByRole("combobox", { name: "Condition 1 Operator" }),
      ).toHaveText("Equals");
      await expect(
        card.getByRole("combobox", { name: "Condition 1 Value" }),
      ).toHaveText("Yes");
      await expect(runWhen).toBeHidden();
    });

    await test.step("A second condition joins with AND, and can compare a number", async () => {
      await card.getByRole("button", { name: "Add a condition" }).click();
      await expect(
        runWhen.getByRole("radio", { name: "All conditions are true (AND)" }),
      ).toBeChecked();
      await choose(page, "Condition 2 Field", "Temperature");
      await choose(page, "Condition 2 Operator", "Greater Than");
      await card
        .getByRole("spinbutton", { name: "Condition 2 Value" })
        .fill("38");
    });

    await test.step("A third condition picks one of a choice's options", async () => {
      await card.getByRole("button", { name: "Add a condition" }).click();
      await choose(page, "Condition 3 Field", "Triage");
      await choose(page, "Condition 3 Value", "High");
    });

    await test.step("OR joins them all", async () => {
      await runWhen
        .getByRole("radio", { name: "Any condition is true (OR)" })
        .check();
      await expect(actionSummary(page)).toContainText(
        "Runs when “Fever” equals “Yes” or “Temperature” greater than “38” or “Triage” equals “High” → Show a message",
      );
    });

    await test.step("Deleting the first condition renumbers the rest", async () => {
      await deleteCondition(page, 1).click();
      await expect(
        card.getByRole("combobox", { name: "Condition 1 Field" }),
      ).toHaveText("Temperature");
      await expect(
        card.getByRole("combobox", { name: "Condition 2 Field" }),
      ).toHaveText("Triage");
      await expect(
        card.getByRole("combobox", { name: "Condition 3 Field" }),
      ).toHaveCount(0);
      await saveStudioChanges(page);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).actions[0].condition,
      ).toBe('q_temp > 38 or q_triage == "High"');
    });

    await test.step("Deleting every condition runs it on every submission again", async () => {
      await deleteCondition(page, 2).click();
      await deleteCondition(page, 1).click();
      await expect(card.getByText("Runs on every submission")).toHaveCount(2);
      await expect(runWhen).toBeHidden();
      await saveStudioChanges(page);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).actions[0].condition,
      ).toBe("True");
    });
  });

  test("an edited expression saves when valid and blocks Save while broken", async ({
    page,
  }) => {
    const questionnaire = await openInStudio(page, answerQuestions());
    const updates = trackQuestionnaireUpdates(page, questionnaire.id);
    const card = await addMessageAction(page);
    const expression = card.getByRole("textbox", { name: "Expression" });
    const custom = "(q_temp > 38) or q_fever == True";

    await test.step("Edit as expression shows the conditions as text", async () => {
      await card.getByRole("button", { name: "Add a condition" }).click();
      await card.getByRole("button", { name: "Edit as expression" }).click();
      await expect(expression).toHaveValue("q_fever == True");
    });

    const broken = [
      ["q_temp > 38 and (", "The action's expression has a syntax error"],
      [
        "patient.age > 60",
        'Write patient["age"], not patient.age, in the action\'s expression',
      ],
      [
        "",
        "An action needs a condition — use “Runs on every submission” to run it always",
      ],
    ] as const;
    for (const [text, problem] of broken) {
      await test.step(`"${text}" is flagged and can't be saved`, async () => {
        await expression.fill(text);
        await expect(expression).toHaveAttribute("aria-invalid", "true");
        await expect(card.getByText(problem)).toBeVisible();
        await expect(
          page.getByRole("button", { name: "1 to fix" }),
        ).toBeVisible();
        await page.getByRole("button", { name: /^Save Changes/ }).click();
        await expectToast(page, problem);
        expect(updates).toHaveLength(0);
        // Close the error toast so it can't cover the next Save click.
        await dismissToasts(page);
      });
    }

    await test.step("A chip inserts a patient detail at the caret", async () => {
      await expression.fill("q_temp > 38 or ");
      await card.getByRole("button", { name: "Patient › Age" }).click();
      await expect(expression).toHaveValue('q_temp > 38 or patient["age"]');
      await expression.press("End");
      await expression.pressSequentially(" > 60");
      await expect(expression).toHaveAttribute("aria-invalid", "false");
    });

    await test.step("Back to conditions turns it into rows", async () => {
      await card.getByRole("button", { name: "Back to conditions" }).click();
      await expect(
        card.getByRole("combobox", { name: "Condition 1 Field" }),
      ).toHaveText("Temperature");
      await expect(
        card.getByRole("spinbutton", { name: "Condition 1 Value" }),
      ).toHaveValue("38");
      await expect(
        card.getByRole("combobox", { name: "Condition 2 Field" }),
      ).toHaveText("Patient › Age");
      await expect(
        card.getByRole("combobox", { name: "Condition 2 Operator" }),
      ).toHaveText("Greater Than");
      await expect(
        card.getByRole("radio", { name: "Any condition is true (OR)" }),
      ).toBeChecked();
    });

    await test.step("An expression rows can't show is replaced by the last rows on request", async () => {
      await card.getByRole("button", { name: "Edit as expression" }).click();
      await expression.fill(custom);
      await card.getByRole("button", { name: "Back to conditions" }).click();
      await expect(
        card.getByText(/This expression can't be shown as conditions/),
      ).toBeVisible();
      await card
        .getByRole("button", { name: "Replace with conditions" })
        .click();
      await expect(
        card.getByRole("combobox", { name: "Condition 1 Field" }),
      ).toHaveText("Temperature");
      await expect(
        card.getByRole("combobox", { name: "Condition 2 Field" }),
      ).toHaveText("Patient › Age");
    });

    await test.step("A valid custom expression saves as written", async () => {
      await card.getByRole("button", { name: "Edit as expression" }).click();
      await expression.fill(custom);
      await expect(actionSummary(page)).toContainText(
        `Runs when ${custom} → Show a message`,
      );
      await saveStudioChanges(page);
      expect(updates).toHaveLength(1);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).actions[0].condition,
      ).toBe(custom);
    });

    await test.step("After a reload it opens as an expression", async () => {
      await page.reload();
      await openStudioActions(page);
      await actionSummary(page).click();
      await expect(expression).toHaveValue(custom);
      await expect(
        card.getByText(
          "This condition was written as an expression — edit it as text.",
        ),
      ).toBeVisible();
    });
  });

  test("the field picker offers only questions an action can read, and fixes what a pick needs", async ({
    page,
  }) => {
    const note = studioQuestion("Note", "string", { link_id: "note" });
    const pain = studioQuestion("Pain score", "string", {
      // Saved by an older builder: a hyphen can't be named in an expression.
      link_id: "pain-score",
      required: true,
    });
    const questionnaire = await openInStudio(page, [
      studioQuestion("Fever", "boolean", {
        link_id: "fever",
        required: true,
      }),
      note,
      studioQuestion("Summary", "display"),
      studioQuestion("Readings", "group", {
        repeats: true,
        questions: [studioQuestion("Reading", "decimal")],
      }),
      studioQuestion("Allergy", "string", {
        link_id: "allergy",
        enable_when: [{ question: "fever", operator: "exists", answer: true }],
      }),
      pain,
    ]);
    const card = await addMessageAction(page);

    await test.step("Questions without a single answer are listed but can't be picked", async () => {
      await card.getByRole("button", { name: "Add a condition" }).click();
      await card.getByRole("combobox", { name: "Condition 1 Field" }).click();
      for (const name of ["Fever", "Note", "Allergy", "Pain score"]) {
        await expect(
          page.getByRole("option", { name, exact: true }),
        ).toBeEnabled();
      }
      for (const [name, reason] of [
        ["Summary", "no answer"],
        ["Readings", "no answer"],
        ["Reading", "inside a repeating section"],
      ]) {
        await expect(
          page.getByRole("option", { name: `${name} · ${reason}` }),
        ).toBeDisabled();
      }
      await expect(page.getByText("Patient details")).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("An optional question gets a warning and a one-click Required", async () => {
      await choose(page, "Condition 1 Field", "Note");
      await card
        .getByRole("textbox", { name: "Condition 1 Value" })
        .fill("none");
      const hazard = card.getByText(
        "“Note” must be answered in every submission that runs this action — if it is left blank, the submission fails.",
      );
      await expect(hazard).toBeVisible();
      await card.getByRole("button", { name: "Mark “Note” required" }).click();
      await expect(hazard).toBeHidden();
    });

    await test.step("A conditionally shown question can't be used", async () => {
      await card.getByRole("button", { name: "Add a condition" }).click();
      await choose(page, "Condition 2 Field", "Allergy");
      await expect(
        card.getByText(
          "“Allergy” is only shown in some cases, so an action can't depend on it — it would fail every submission where the question is hidden.",
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "1 to fix" }),
      ).toBeVisible();
      await deleteCondition(page, 2).click();
      await expect(page.getByText("Ready to save")).toBeVisible();
    });

    await test.step("A question with an old-style link ID can be picked", async () => {
      await card.getByRole("button", { name: "Add a condition" }).click();
      await choose(page, "Condition 2 Field", "Pain score");
      await card
        .getByRole("textbox", { name: "Condition 2 Value" })
        .fill("high");
    });

    await test.step("Save renames that link ID and marks Note required", async () => {
      await saveStudioChanges(page);
      const saved = await fetchStudioQuestionnaire(questionnaire.id);
      const savedNote = saved.questions.find(({ id }) => id === note.id);
      const savedPain = saved.questions.find(({ id }) => id === pain.id);
      expect(savedNote?.required).toBe(true);
      expect(savedPain?.link_id).toMatch(/^[A-Za-z0-9_]+$/);
      expect(saved.actions[0].condition).toBe(
        `q_note == "none" and q_${savedPain?.link_id} == "high"`,
      );
    });
  });

  test("moving or deleting a question an action reads blocks Save until it is undone", async ({
    page,
  }) => {
    const questionnaire = await openInStudio(
      page,
      [
        studioQuestion("Vitals", "group", {
          questions: [
            studioQuestion("Temperature", "decimal", {
              link_id: "temp",
              required: true,
            }),
            studioQuestion("Pulse", "integer"),
          ],
        }),
        studioQuestion("Readings", "group", {
          repeats: true,
          questions: [studioQuestion("Reading", "decimal")],
        }),
      ],
      [
        {
          condition: "q_temp > 38",
          instructions: [showMessageStep("High temperature")],
        },
      ],
    );
    const updates = trackQuestionnaireUpdates(page, questionnaire.id);
    const ready = page.getByText("Ready to save");
    const fixButton = page.getByRole("button", { name: "1 to fix" });

    /** Moves Temperature from `from` into the group `to`. */
    const moveTemperature = async (from: string, to: string) => {
      await studioOutline(page)
        .getByRole("button", { name: from, exact: true })
        .click();
      await page.getByRole("checkbox", { name: "Temperature" }).check();
      await page.getByRole("button", { name: "Move 1 question" }).click();
      const dialog = page.getByRole("dialog", { name: "Move 1 question" });
      await dialog.getByRole("combobox", { name: "Group" }).click();
      await page.getByRole("option", { name: to, exact: true }).click();
      await dialog.getByRole("button", { name: "Move", exact: true }).click();
      await expect(dialog).toBeHidden();
    };

    await test.step("The saved action reads Temperature in a plain group", async () => {
      await expect(ready).toBeVisible();
      await openStudioActions(page);
      await expect(actionSummary(page)).toContainText(
        "Runs when “Temperature” greater than “38” → Show a message",
      );
    });

    await test.step("Moving Temperature into a repeating group flags the action", async () => {
      await moveTemperature("Vitals", "Readings");
      await expect(fixButton).toBeVisible();
      await page.getByRole("button", { name: /^Save Changes/ }).click();
      await expectToast(
        page,
        "Actions can't reference a repeating group's child as a single answer",
      );
      expect(updates).toHaveLength(0);
      // The error toast sits over the "1 to fix" button; close it.
      await dismissToasts(page);
    });

    await test.step("The issue opens the action it belongs to", async () => {
      await fixButton.click();
      await page
        .getByRole("button", {
          name: /Actions can't reference a repeating group's child/,
        })
        .click();
      await expect(
        page.getByRole("heading", { level: 2, name: "Actions", exact: true }),
      ).toBeVisible();
      await expect(
        studioActionCard(page, 1).getByText(
          "Actions can't reference a repeating group's child as a single answer",
        ),
      ).toBeVisible();
    });

    await test.step("Moving it back clears the issue", async () => {
      await moveTemperature("Readings", "Vitals");
      await expect(ready).toBeVisible();
    });

    await test.step("Deleting Temperature leaves the condition pointing at nothing", async () => {
      await studioOutline(page)
        .getByRole("button", { name: "Temperature", exact: true })
        .click();
      await page.getByRole("button", { name: "More options" }).click();
      await page.getByRole("menuitem", { name: "Delete question" }).click();
      await fixButton.click();
      await page
        .getByRole("button", {
          name: /An action refers to a question that no longer exists/,
        })
        .click();
      const field = studioActionCard(page, 1).getByRole("combobox", {
        name: "Condition 1 Field",
      });
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(field).toHaveText("q_temp");
      await page.getByRole("button", { name: /^Save Changes/ }).click();
      await expectToast(
        page,
        "An action refers to a question that no longer exists",
      );
      expect(updates).toHaveLength(0);
      // The error toast can sit over the header's Discard button.
      await dismissToasts(page);
    });

    await test.step("Discard brings the question back and nothing was saved", async () => {
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      await expect(
        studioOutline(page).getByRole("button", {
          name: "Temperature",
          exact: true,
        }),
      ).toBeVisible();
      await expect(ready).toBeVisible();
      const saved = await fetchStudioQuestionnaire(questionnaire.id);
      expect(saved.actions[0].condition).toBe("q_temp > 38");
      expect(saved.questions[0].questions?.map(({ text }) => text)).toEqual([
        "Temperature",
        "Pulse",
      ]);
    });
  });
});
