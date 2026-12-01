import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  openStudioActions,
  pickActionInstruction,
  saveStudioChanges,
  studioActionCard,
  studioHeaderBadges,
  studioQuestion,
} from "tests/helper/questionnaireStudio";

test.use({ storageState: "tests/.auth/user.json" });

/** An encounter draft with one boolean question, opened in the studio. */
async function openDraftInStudio(page: Page) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const questionnaire = await createStudioQuestionnaire({
    title: `QV2 Studio Versions ${stamp}`,
    slug: `qv2-studio-versions-${stamp}`,
    questions: [
      studioQuestion("Fever", "boolean", { link_id: "fever", required: true }),
    ],
  });
  await openQuestionnaireStudio(page, questionnaire.id);
  return questionnaire;
}

/** Moves the inspector to Form Settings and returns its Title box. */
async function formSettingsTitle(page: Page) {
  await page
    .getByRole("button", { name: "Form Settings", exact: true })
    .click();
  return page.getByRole("textbox", { name: /^Title\b/ });
}

/**
 * The studio's version (`internal_revision`): which saves create a new one,
 * and what the header and the Save Changes button say about it.
 */
test.describe("Questionnaire v2 studio versions (admin)", () => {
  test("only question changes create a new version; settings and actions saves keep it", async ({
    page,
  }) => {
    const questionnaire = await openDraftInStudio(page);
    const renamed = `${questionnaire.title} renamed`;

    await test.step("A new questionnaire is at v1", async () => {
      await expect(studioHeaderBadges(page, questionnaire.title)).toHaveText([
        "v1",
        "Draft",
      ]);
    });

    await test.step("Saving only Form Settings keeps v1", async () => {
      await (await formSettingsTitle(page)).fill(renamed);
      await saveStudioChanges(page);
      await expect(studioHeaderBadges(page, renamed)).toHaveText([
        "v1",
        "Draft",
      ]);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).internal_revision,
      ).toBe(1);
    });

    await test.step("Saving only an action keeps v1", async () => {
      await openStudioActions(page);
      await page.getByRole("button", { name: "Add action" }).click();
      const card = studioActionCard(page, 1);
      await card.getByRole("button", { name: "Add instruction" }).click();
      await pickActionInstruction(
        card.getByRole("combobox", { name: "Instruction" }),
        "Show a message",
      );
      await card.getByRole("textbox", { name: "Message" }).fill("Check");
      await saveStudioChanges(page);
      await expect(studioHeaderBadges(page, renamed)).toHaveText([
        "v1",
        "Draft",
      ]);
      const saved = await fetchStudioQuestionnaire(questionnaire.id);
      expect(saved.internal_revision).toBe(1);
      expect(saved.actions).toHaveLength(1);
    });

    await test.step("Saving a question change moves it to v2", async () => {
      await page
        .getByRole("navigation", { name: "Structure" })
        .getByRole("button", { name: "Fever", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Question Title" })
        .fill("Fever today");
      await saveStudioChanges(page);
      await expect(studioHeaderBadges(page, renamed)).toHaveText([
        "v2",
        "Draft",
      ]);
      expect(
        (await fetchStudioQuestionnaire(questionnaire.id)).internal_revision,
      ).toBe(2);
    });
  });

  // Bug: Save Changes always names the next version ("Save Changes v2"),
  // but only a change to the questions creates one. A save of Form
  // Settings or actions alone keeps the version, so the button promises a
  // version that never appears (StudioTopBar assumes every save snapshots).
  test.fixme("Save Changes promises a new version only when questions changed", async ({
    page,
  }) => {
    const questionnaire = await openDraftInStudio(page);
    const save = page.getByRole("button", { name: /^Save Changes/ });

    await (await formSettingsTitle(page)).fill(`${questionnaire.title} edit`);
    await expect(save).toBeEnabled();
    await expect(save).not.toContainText("v2");
  });
});
