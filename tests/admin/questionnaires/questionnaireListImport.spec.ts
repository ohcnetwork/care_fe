import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { atPath } from "tests/helper/history";
import {
  loadQuestionnaireListPage,
  QUESTIONNAIRE_DETAIL_URL,
  questionnaireListRows,
  selectQuestionnaireStatusTab,
  selectQuestionnaireSubjectType,
} from "tests/helper/questionnaireV2";
import { queryParam, waitForApiList } from "tests/helper/searchParams";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * The list's Import Questionnaire dialog creates a draft in the list's own
 * scope, whatever status the file has. These import a file from each mount
 * of the list and look for the import in that list.
 */

const MOUNTS = [
  { name: "admin", listPath: () => "/admin/questionnaires" },
  {
    name: "facility settings",
    listPath: () => `/facility/${getFacilityId()}/settings/questionnaires`,
  },
];

/** An exported questionnaire, marked active, with one encounter question. */
function exportedQuestionnaire(title: string, slug: string) {
  return {
    name: `${slug}.json`,
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        title,
        slug,
        status: "active",
        subject_type: "encounter",
        version: 1,
        questions: [
          { id: "note", link_id: "note", type: "string", text: "Import note" },
        ],
      }),
    ),
  };
}

/** Runs `action`, waits for the list request it sends, then the empty state. */
async function expectNoListResults(
  page: Page,
  action: () => Promise<unknown>,
  params: Record<string, string>,
) {
  const response = waitForApiList(page, "/questionnaire/", (search) =>
    Object.entries(params).every(([key, value]) => search.get(key) === value),
  );
  await action();
  await response;
  await expect(page.getByText("No questionnaires found")).toBeVisible();
}

test.describe("Questionnaire list import", () => {
  for (const mount of MOUNTS) {
    test(`an import from the ${mount.name} list is listed as a draft and found by search`, async ({
      page,
    }) => {
      const listPath = mount.listPath();
      const id = faker.string.alphanumeric({ length: 10, casing: "lower" });
      const title = `Imported List ${id}`;
      const slug = `imported-list-${id}`;
      const search = page.getByPlaceholder("Search Questionnaires");
      const subjectTypeCells =
        questionnaireListRows(page).locator("td:nth-child(2)");

      await test.step("Import the file from the list", async () => {
        await page.goto(listPath);
        await page
          .getByRole("button", { name: "Import Questionnaire", exact: true })
          .click();
        const dialog = page.getByRole("dialog", {
          name: "Import Questionnaire",
        });
        await dialog
          .locator('input[type="file"]')
          .setInputFiles(exportedQuestionnaire(title, slug));
        await expect(
          dialog.getByRole("textbox", { name: "Title" }),
        ).toHaveValue(title);
        await expect(dialog.getByRole("textbox", { name: "Slug" })).toHaveValue(
          slug,
        );
        await expect(dialog.getByText("Draft", { exact: true })).toBeVisible();
        await dialog
          .getByRole("button", { name: "Import", exact: true })
          .click();
        await expectToast(page, "Questionnaire Imported Successfully");
        await expect(page).toHaveURL(QUESTIONNAIRE_DETAIL_URL);
        await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
          title,
        );
      });

      await test.step("Back on the list, the Active tab does not list it", async () => {
        await page.getByRole("button", { name: "Back", exact: true }).click();
        await expect(page).toHaveURL(atPath(listPath));
        await expect(page).toHaveURL(queryParam("status", "active"));
        await expectNoListResults(page, () => search.fill(title), {
          status: "active",
          title,
        });
      });

      await test.step("The Draft tab lists it with its subject type", async () => {
        const draft = await loadQuestionnaireListPage(
          page,
          () => selectQuestionnaireStatusTab(page, "Draft"),
          { status: "draft", title },
        );
        expect(draft.titles).toEqual([title]);
        await expect(subjectTypeCells).toHaveText(["Encounter"]);
      });

      await test.step("Search finds it by part of its title, in any case", async () => {
        const partial = id.toUpperCase();
        const found = await loadQuestionnaireListPage(
          page,
          () => search.fill(partial),
          { status: "draft", title: partial },
        );
        expect(found.titles).toEqual([title]);
      });

      await test.step("The subject type filter lists it under Encounter only", async () => {
        await expectNoListResults(
          page,
          () => selectQuestionnaireSubjectType(page, "Device"),
          { status: "draft", subject_type: "device" },
        );
        const encounter = await loadQuestionnaireListPage(
          page,
          () => selectQuestionnaireSubjectType(page, "Encounter"),
          { status: "draft", subject_type: "encounter" },
        );
        expect(encounter.titles).toEqual([title]);
      });
    });
  }
});
