import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  openStudioActions,
  pickActionInstruction,
  saveStudioChanges,
  showMessageStep,
  studioActionCard,
  studioQuestion,
  type StudioAction,
  type StudioQuestionnaire,
} from "tests/helper/questionnaireStudio";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";

test.use({ storageState: "tests/.auth/user.json" });

/** An instance draft of `subjectType` with one boolean question, opened in the studio. */
async function openSubjectInStudio(
  page: Page,
  subjectType: "patient" | "location",
  actions: StudioAction[] = [],
): Promise<StudioQuestionnaire> {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const response = await fetch(`${apiBaseUrl()}/api/v1/questionnaire/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      title: `QV2 Studio ${subjectType} actions ${stamp}`,
      slug: `qv2-studio-${subjectType}-actions-${stamp}`,
      description: "",
      version: "1.0",
      status: "draft",
      subject_type: subjectType,
      auth_context: "instance",
      organizations: [],
      questions: [
        studioQuestion("Smoker", "boolean", {
          link_id: "smoker",
          required: true,
        }),
      ],
      actions,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to create questionnaire: ${response.status} — ${await response.text()}`,
    );
  }
  const questionnaire = (await response.json()) as StudioQuestionnaire;
  await openQuestionnaireStudio(page, questionnaire.id);
  return questionnaire;
}

/** The outline's Actions row. */
function actionsRow(page: Page) {
  return page.getByRole("button", { name: /^Actions\b/ });
}

/**
 * Which questionnaires the studio's Actions panel serves: actions run for
 * encounter and patient forms only, and a patient form has no encounter
 * for encounter steps to act on.
 */
test.describe("Questionnaire v2 studio actions by subject (admin)", () => {
  test("a patient form offers only the steps that can run on a patient", async ({
    page,
  }) => {
    const questionnaire = await openSubjectInStudio(page, "patient");

    await test.step("The Actions row and panel are there", async () => {
      await openStudioActions(page);
      await page.getByRole("button", { name: "Add action" }).click();
    });

    await test.step("Encounter steps aren't offered", async () => {
      const card = studioActionCard(page, 1);
      await card.getByRole("button", { name: "Add instruction" }).click();
      await card.getByRole("combobox", { name: "Instruction" }).click();
      const picker = page
        .getByRole("dialog")
        .filter({ has: page.locator("input:focus") });
      for (const name of ["Show a message", "Tag the patient"]) {
        await expect(
          picker
            .getByRole("option")
            .filter({ has: page.getByText(name, { exact: true }) }),
        ).toHaveCount(1);
      }
      for (const name of ["Set encounter priority", "Tag the encounter"]) {
        await expect(
          picker
            .getByRole("option")
            .filter({ has: page.getByText(name, { exact: true }) }),
        ).toHaveCount(0);
      }
      await page.keyboard.press("Escape");
    });

    await test.step("A condition can read the answer and patient details", async () => {
      const card = studioActionCard(page, 1);
      await pickActionInstruction(
        card.getByRole("combobox", { name: "Instruction" }),
        "Show a message",
      );
      await card.getByRole("textbox", { name: "Message" }).fill("Smoker");
      await card.getByRole("button", { name: "Add a condition" }).click();
      await expect(
        card.getByRole("combobox", { name: "Condition 1 Field" }),
      ).toHaveText("Smoker");
      await card.getByRole("combobox", { name: "Condition 1 Field" }).click();
      await expect(page.getByText("Patient details")).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("It saves", async () => {
      await saveStudioChanges(page);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).actions,
      ).toEqual([
        {
          condition: "q_smoker == True",
          instructions: [showMessageStep("Smoker")],
        },
      ]);
    });
  });

  test("a form whose subject can't run actions has no Actions row", async ({
    page,
  }) => {
    await openSubjectInStudio(page, "location");

    await expect(
      page.getByRole("button", { name: "Form Settings", exact: true }),
    ).toBeVisible();
    await expect(actionsRow(page)).toHaveCount(0);
  });

  test("an action stored on such a form can only be removed", async ({
    page,
  }) => {
    const questionnaire = await openSubjectInStudio(page, "location", [
      { condition: "True", instructions: [showMessageStep("Never runs")] },
    ]);

    await test.step("The panel explains, and offers no way to add", async () => {
      await expect(actionsRow(page)).toContainText("1");
      await openStudioActions(page);
      await expect(
        page.getByText("Actions run only for patient and encounter forms."),
      ).toBeVisible();
      await expect(
        studioActionCard(page, 1).getByRole("button", {
          name: "Action 1",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Add action" }),
      ).toHaveCount(0);
    });

    await test.step("Removing it and saving clears it", async () => {
      await page.getByRole("button", { name: "Remove action 1" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Remove" })
        .click();
      await expect(studioActionCard(page, 1)).toHaveCount(0);
      await saveStudioChanges(page);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).actions,
      ).toEqual([]);
    });
  });
});
