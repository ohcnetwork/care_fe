import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { atPath } from "tests/helper/history";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  openStudioActions,
  showMessageStep,
  studioActionCard,
  studioQuestion,
} from "tests/helper/questionnaireStudio";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

const LIST_PATH = "/admin/questionnaires";

/**
 * Form Settings' Clone Questionnaire in the studio
 * (`/admin/questionnaires/{id}/edit`). The clone dialog's own checks are
 * covered on the detail page; this is about what a studio clone carries.
 */
test.describe("Questionnaire v2 studio clone (admin)", () => {
  test("a clone copies the questions and actions, and its actions read the copy's questions", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const source = await createStudioQuestionnaire({
      title: `QV2 Studio Clone ${stamp}`,
      slug: `qv2-studio-clone-${stamp}`,
      questions: [
        studioQuestion("Fever", "boolean", {
          link_id: "fever",
          required: true,
        }),
        studioQuestion("Temperature", "decimal", {
          link_id: "temp",
          required: true,
        }),
      ],
      actions: [
        {
          condition: "q_fever == True and q_temp > 38",
          instructions: [showMessageStep('{{ f"Temperature {q_temp}" }}')],
        },
      ],
    });
    const dialog = page.getByRole("dialog", { name: "Clone Questionnaire" });
    let cloneId = "";

    await test.step("Clone Questionnaire in Form Settings proposes a copy", async () => {
      await openQuestionnaireStudio(page, source.id);
      await page
        .getByRole("button", { name: "Form Settings", exact: true })
        .click();
      await page.getByRole("button", { name: "Clone Questionnaire" }).click();
      await expect(
        dialog.getByRole("textbox", { name: /^Title\b/ }),
      ).toHaveValue(`${source.title} (Copy)`);
      await expect(
        dialog.getByRole("textbox", { name: /^Slug\b/ }),
      ).toHaveValue(`${source.slug}-copy`);
    });

    await test.step("Cloning opens the copy's detail page", async () => {
      await dialog.getByRole("button", { name: "Clone Questionnaire" }).click();
      await expectToast(page, "Questionnaire cloned successfully");
      await expect(page).toHaveURL(
        (url) =>
          url.pathname.startsWith(`${LIST_PATH}/`) &&
          !url.pathname.endsWith(source.id),
      );
      cloneId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
      await expect(page).toHaveURL(atPath(`${LIST_PATH}/${cloneId}`));
    });

    await test.step("The copy is a draft whose actions follow its new link IDs", async () => {
      const clone = await fetchStudioQuestionnaire(cloneId);
      expect(clone).toMatchObject({
        title: `${source.title} (Copy)`,
        slug: `${source.slug}-copy`,
        status: "draft",
      });
      expect(clone.questions.map(({ text }) => text)).toEqual([
        "Fever",
        "Temperature",
      ]);
      const [fever, temp] = clone.questions;
      expect(fever.id).not.toBe(source.questions[0].id);
      expect(fever.link_id).not.toBe("fever");
      expect(temp.link_id).not.toBe("temp");
      expect(clone.actions).toEqual([
        {
          condition: `q_${fever.link_id} == True and q_${temp.link_id} > 38`,
          instructions: [
            showMessageStep(`{{ f"Temperature {q_${temp.link_id}}" }}`),
          ],
        },
      ]);
      // The source keeps its own.
      expect(
        (await fetchStudioQuestionnaire(source.id)).actions[0].condition,
      ).toBe("q_fever == True and q_temp > 38");
    });

    await test.step("In the copy's studio the action reads its questions by name", async () => {
      await openQuestionnaireStudio(page, cloneId);
      await openStudioActions(page);
      await expect(
        studioActionCard(page, 1).getByRole("button", {
          name: "Action 1",
          exact: true,
        }),
      ).toContainText(
        "Runs when “Fever” equals “Yes” and “Temperature” greater than “38” → Show a message",
      );
      await expect(page.getByText("Ready to save")).toBeVisible();
    });
  });
});
