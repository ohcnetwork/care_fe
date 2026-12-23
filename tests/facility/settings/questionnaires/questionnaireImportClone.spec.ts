import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import fs from "fs";
import os from "os";
import path from "path";
import {
  QUESTIONNAIRE_DETAIL_URL,
  createFacilityQuestionnaireViaApi,
  createQuestionnaire,
  isQuestionnaireCreateRequest,
  openQuestionBuilder,
  questionnaireHeaderBadges,
  stringQuestion,
} from "tests/helper/questionnaireV2";
import { apiRequest } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Questionnaire v2 import and clone", () => {
  test("importing JSON replaces the draft and cloning copies it to a new questionnaire", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const title = `QV2 Import ${Date.now()}`;
    const importedQuestionOneText = `${faker.word.words(2)} One ${Date.now()}`;
    const importedQuestionTwoText = `${faker.word.words(2)} Two ${Date.now()}`;

    const importPayload = {
      questions: [
        {
          text: importedQuestionOneText,
          type: "string",
          link_id: `Q-${faker.string.alphanumeric(8)}`,
        },
        {
          text: importedQuestionTwoText,
          type: "boolean",
          link_id: `Q-${faker.string.alphanumeric(8)}`,
        },
      ],
    };

    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "care-fe-questionnaire-import-"),
    );
    const importFilePath = path.join(tmpDir, "questionnaire-import.json");
    fs.writeFileSync(importFilePath, JSON.stringify(importPayload));

    let detailUrl = "";

    await test.step("Create a questionnaire", async () => {
      detailUrl = await createQuestionnaire(page, {
        basePath: `/facility/${facilityId}/settings/questionnaires`,
        title,
      });
    });

    await test.step("Import the JSON file via the file dropzone", async () => {
      await openQuestionBuilder(page);

      await page.getByRole("button", { name: "Import Questions" }).click();
      await expect(
        page.getByRole("dialog", { name: "Import Questionnaire" }),
      ).toBeVisible();

      await page.locator('input[type="file"]').setInputFiles(importFilePath);

      await expect(page.getByText("Question count: 2")).toBeVisible();
      await expect(page.getByText("Warning", { exact: true })).toBeVisible();
      await expect(
        page.getByText("All existing data will be replaced"),
      ).toBeVisible();
    });

    await test.step("Confirm the import", async () => {
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await expectToast(page, "Questionnaire Imported Successfully");

      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue(importedQuestionOneText);
      await expect(
        page.getByRole("navigation").getByText(importedQuestionTwoText),
      ).toBeVisible();
    });

    await test.step("Save the imported questions", async () => {
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire updated successfully");
    });

    await test.step("Reloading the builder shows the imported questions persisted", async () => {
      await page.reload();
      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue(importedQuestionOneText);
      await expect(
        page.getByRole("navigation").getByText(importedQuestionTwoText),
      ).toBeVisible();
    });

    await test.step("Clone the questionnaire from its detail page", async () => {
      // The studio's Back is a real link (middle-click / new-tab support).
      await page.getByRole("link", { name: "Back" }).click();
      await page.waitForURL(/\/settings\/questionnaires\/[0-9a-f-]+$/);

      await page.getByRole("button", { name: "Clone Questionnaire" }).click();
      const dialog = page.getByRole("dialog", { name: "Clone Questionnaire" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
        `${title} (Copy)`,
      );

      await dialog.getByRole("button", { name: "Clone Questionnaire" }).click();
      await expectToast(page, "Questionnaire cloned successfully");
      // The source detail URL already matches the generic detail pattern, so
      // a plain regex wait would resolve immediately without ever navigating
      // — wait for the URL to actually change to a different (new) detail id.
      await page.waitForURL(
        (url) =>
          url.toString() !== detailUrl &&
          /\/settings\/questionnaires\/[0-9a-f-]+$/.test(url.pathname),
      );
    });

    await test.step("The clone landed on a new detail page with the copied title and questions", async () => {
      expect(page.url()).not.toBe(detailUrl);
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        `${title} (Copy)`,
      );
      await expect(
        page
          .getByRole("radiogroup", { name: "Status" })
          .getByRole("radio", { name: "Draft" }),
      ).toHaveAttribute("aria-checked", "true");
      await expect(page.getByText(importedQuestionOneText)).toBeVisible();
      await expect(page.getByText(importedQuestionTwoText)).toBeVisible();
    });

    await test.step("The source questionnaire is unchanged", async () => {
      await page.goto(detailUrl);
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        title,
      );
      await expect(
        page
          .getByRole("radiogroup", { name: "Status" })
          .getByRole("radio", { name: "Draft" }),
      ).toHaveAttribute("aria-checked", "true");
      await expect(page.getByText(importedQuestionOneText)).toBeVisible();
      await expect(page.getByText(importedQuestionTwoText)).toBeVisible();
    });
  });

  test("a clone starts again at v1 with no earlier versions, and a slug already in use is refused", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const title = `QV2 Clone Versions ${stamp}`;
    const slug = `e2e-clone-${stamp}`;
    const revised = `Revised wording ${stamp}`;
    const source = await createFacilityQuestionnaireViaApi({
      facilityId,
      title,
      slug,
      questions: [stringQuestion(`Original wording ${stamp}`)],
    });
    // Changing the questions once puts the source at v2.
    await apiRequest(`/api/v1/questionnaire/${source.id}/`, {
      method: "PUT",
      body: {
        title,
        slug,
        description: "",
        status: "active",
        version: "1.0",
        styling_metadata: {},
        actions: [],
        questions: [{ ...source.questions[0], text: revised }],
      },
    });
    const detailUrl = `/facility/${facilityId}/settings/questionnaires/${source.id}`;
    const dialog = page.getByRole("dialog", { name: "Clone Questionnaire" });

    await test.step("The source is at v2", async () => {
      await page.goto(detailUrl);
      await expect(questionnaireHeaderBadges(page, title)).toHaveText([
        "Facility",
        "Active",
        "v2",
      ]);
    });

    await test.step("The source's own slug is refused and the dialog stays open", async () => {
      await page.getByRole("button", { name: "Clone Questionnaire" }).click();
      await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
        `${title} (Copy)`,
      );
      await expect(dialog.getByRole("textbox", { name: "Slug" })).toHaveValue(
        `${slug}-copy`,
      );
      await dialog.getByRole("textbox", { name: "Slug" }).fill(slug);
      const refused = page.waitForResponse((response) =>
        isQuestionnaireCreateRequest(response.request()),
      );
      await dialog.getByRole("button", { name: "Clone Questionnaire" }).click();
      expect((await refused).status()).toBe(400);
      await expectAndDismissToast(
        page,
        "Questionnaire with this slug already exists.",
      );
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${source.id}$`));
    });

    await test.step("A free slug creates the copy as a Draft at v1", async () => {
      await dialog.getByRole("textbox", { name: "Slug" }).fill(`${slug}-copy`);
      await dialog.getByRole("button", { name: "Clone Questionnaire" }).click();
      await expectToast(page, "Questionnaire cloned successfully");
      await page.waitForURL(
        (url) =>
          QUESTIONNAIRE_DETAIL_URL.test(url.pathname) &&
          !url.pathname.endsWith(source.id),
      );
      await expect(
        questionnaireHeaderBadges(page, `${title} (Copy)`),
      ).toHaveText(["Facility", "Draft", "v1"]);
      await expect(page.getByRole("textbox", { name: "Slug" })).toHaveValue(
        `${slug}-copy`,
      );
      // The copy takes the source's current questions.
      await expect(page.getByText(revised)).toBeVisible();
    });

    await test.step("The copy's Versions tab lists no earlier version", async () => {
      await page.getByRole("tab", { name: "Versions" }).click();
      const versions = page.getByRole("tabpanel", { name: "Versions" });
      await expect(
        versions.getByText("No previous versions yet"),
      ).toBeVisible();
      await expect(versions).toContainText("v1");
      await expect(versions).not.toContainText("v2");
    });

    await test.step("The source keeps its v2 and its earlier version", async () => {
      await page.goto(detailUrl);
      await expect(questionnaireHeaderBadges(page, title)).toHaveText([
        "Facility",
        "Active",
        "v2",
      ]);
      await page.getByRole("tab", { name: "Versions" }).click();
      const versions = page.getByRole("tabpanel", { name: "Versions" });
      await expect(versions).toContainText("v1");
      await expect(versions.getByText("No previous versions yet")).toBeHidden();
    });
  });
});
