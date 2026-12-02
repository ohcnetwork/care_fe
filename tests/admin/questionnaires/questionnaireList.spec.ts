import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { atPath } from "tests/helper/history";
import {
  createQuestionnaire,
  questionnaireListRows,
  questionnaireListTitles,
  selectQuestionnaireStatusTab,
  selectQuestionnaireSubjectType,
} from "tests/helper/questionnaireV2";
import { queryParam, withSearch } from "tests/helper/searchParams";
import { expectAndDismissToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

const LIST_PATH = "/admin/questionnaires";

/** Picks a status on the questionnaire page and saves it. */
async function saveStatus(page: Page, status: "Active" | "Draft" | "Retired") {
  await page
    .getByRole("radiogroup", { name: "Status" })
    .getByRole("radio", { name: status, exact: true })
    .click();
  await page.getByRole("button", { name: "Save Questionnaire" }).click();
  await expectAndDismissToast(page, "Questionnaire updated successfully");
}

test.describe("Questionnaire v2 list", () => {
  test("status tabs and search jointly scope the results to a real outcome", async ({
    page,
  }) => {
    const draftTitle = `QV2 List Draft ${Date.now()}`;

    await test.step("Create a draft questionnaire to filter for", async () => {
      await createQuestionnaire(page, {
        basePath: "/admin/questionnaires",
        title: draftTitle,
        status: "Draft",
      });
    });

    await test.step("Page renders with status tabs", async () => {
      await page.goto("/admin/questionnaires");
      await expect(
        page.getByRole("heading", { name: "Questionnaires" }),
      ).toBeVisible();
      await expect(page.getByRole("radio", { name: "Active" })).toBeVisible();
    });

    await test.step("Search for a non-existent questionnaire shows the empty state", async () => {
      await page
        .getByPlaceholder("Search Questionnaires")
        .fill(faker.string.uuid());
      await expect(page.getByText("No questionnaires found")).toBeVisible();
    });

    await test.step("Searching the draft title under the default Active tab finds nothing", async () => {
      await page.getByPlaceholder("Search Questionnaires").fill(draftTitle);
      await expect(page.getByText("No questionnaires found")).toBeVisible();
    });

    await test.step("Switching to the Draft tab reveals it (search still applied)", async () => {
      await selectQuestionnaireStatusTab(page, "Draft");
      await expect(page.getByRole("radio", { name: "Draft" })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await expect(page.locator('[data-slot="table-body"]')).toContainText(
        draftTitle,
      );
    });

    await test.step("Switching back to Active hides it again", async () => {
      await selectQuestionnaireStatusTab(page, "Active");
      await expect(page.getByText("No questionnaires found")).toBeVisible();
    });
  });

  test("a status saved on the questionnaire page moves it to that status tab", async ({
    page,
  }) => {
    const title = `QV2 Status Change ${Date.now()}`;
    const emptyState = page.getByText("No questionnaires found");

    await test.step("Create an encounter questionnaire as a draft", async () => {
      await createQuestionnaire(page, {
        basePath: LIST_PATH,
        title,
        status: "Draft",
        subjectType: "Encounter",
      });
    });

    await test.step("Make it active on its page", async () => {
      await saveStatus(page, "Active");
    });

    await test.step("The Active tab lists it with its subject type", async () => {
      await page.goto(withSearch(LIST_PATH, { search: title }));
      await expect(page).toHaveURL(queryParam("status", "active"));
      await expect(questionnaireListTitles(page)).toHaveText([title]);
      await expect(
        questionnaireListRows(page).locator("td:nth-child(2)"),
      ).toHaveText(["Encounter"]);
    });

    await test.step("The subject type filter keeps it under Encounter only", async () => {
      await selectQuestionnaireSubjectType(page, "Patient");
      await expect(page).toHaveURL(queryParam("subject_type", "patient"));
      await expect(emptyState).toBeVisible();
      await selectQuestionnaireSubjectType(page, "Encounter");
      await expect(page).toHaveURL(queryParam("subject_type", "encounter"));
      await expect(questionnaireListTitles(page)).toHaveText([title]);
    });

    await test.step("The Draft tab no longer lists it", async () => {
      await selectQuestionnaireStatusTab(page, "Draft");
      await expect(emptyState).toBeVisible();
      await selectQuestionnaireStatusTab(page, "Active");
      await expect(questionnaireListTitles(page)).toHaveText([title]);
    });

    await test.step("Retire it from the list row", async () => {
      await page.getByRole("link").filter({ hasText: title }).click();
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        title,
      );
      await saveStatus(page, "Retired");
    });

    await test.step("Back on the list it moved from Active to Retired", async () => {
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(page).toHaveURL(atPath(LIST_PATH));
      await expect(page).toHaveURL(queryParam("status", "active"));
      await expect(emptyState).toBeVisible();
      await selectQuestionnaireStatusTab(page, "Retired");
      await expect(questionnaireListTitles(page)).toHaveText([title]);
      await expect(page).toHaveURL(queryParam("subject_type", "encounter"));
    });
  });
});
