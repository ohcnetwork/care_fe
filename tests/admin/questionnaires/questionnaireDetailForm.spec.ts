import { faker } from "@faker-js/faker";
import { expect, test, type Dialog, type Page } from "@playwright/test";
import { atPath } from "tests/helper/history";
import {
  addTopLevelQuestion,
  createQuestionnaire,
  createQuestionnaireViaApi,
  fetchQuestionnaireViaApi,
  openQuestionBuilder,
  questionnaireHeaderBadges,
  questionnaireIdFromUrl,
  questionnaireStatusRadio,
  saveQuestionnaireStatus,
} from "tests/helper/questionnaireV2";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

const LIST_PATH = "/admin/questionnaires";
const UNSAVED_PROMPT = "You have unsaved changes. Leave without saving?";

/** A Questionnaire Properties sidebar entry: the label and the value under it. */
function propertyEntry(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator("..");
}

/** The detail page's own breadcrumb (Questionnaires › scope › title). */
function pageBreadcrumb(page: Page) {
  return page
    .getByRole("navigation", { name: "breadcrumb" })
    .filter({ hasText: "Instance" });
}

/** Records the metadata saves (PUT) the page sends for questionnaire `id`. */
function trackUpdates(page: Page, id: string): string[] {
  const updates: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      new URL(request.url()).pathname === `/api/v1/questionnaire/${id}/`
    )
      updates.push(request.url());
  });
  return updates;
}

/**
 * The instance detail page (`/admin/questionnaires/{id}`): the header, the
 * Basic Information card and the leave guards. The question overview, the
 * Versions tab, Clone and Download JSON have their own specs.
 */
test.describe("Questionnaire v2 detail form (admin)", () => {
  test("the header badges show the saved scope, status and version", async ({
    page,
  }) => {
    const title = `QV2 Badges ${faker.string.alphanumeric(8)}`;
    const detailUrl = await createQuestionnaire(page, {
      basePath: LIST_PATH,
      title,
    });
    const badges = questionnaireHeaderBadges(page, title);
    const sidebarVersion = propertyEntry(page, "Version").locator(
      '[data-slot="badge"]',
    );

    await test.step("A new questionnaire is an instance draft at v1", async () => {
      await expect(badges).toHaveText(["Instance", "Draft", "v1"]);
      await expect(sidebarVersion).toHaveText("v1");
    });

    await test.step("A picked status shows in the header only once saved", async () => {
      await questionnaireStatusRadio(page, "Active").click();
      await expect(badges).toHaveText(["Instance", "Draft", "v1"]);
      await page.getByRole("button", { name: "Save Questionnaire" }).click();
      await expectAndDismissToast(page, "Questionnaire updated successfully");
      await expect(badges).toHaveText(["Instance", "Active", "v1"]);
    });

    await test.step("Saving questions in the studio moves it to v2", async () => {
      await openQuestionBuilder(page);
      await addTopLevelQuestion(
        page,
        `Question ${faker.string.alphanumeric(6)}`,
      );
      await page.getByRole("button", { name: "Save Changes" }).click();
      // The next step saves a status, which shows this same toast; the
      // studio's must be gone first, or both would match.
      await expectAndDismissToast(page, "Questionnaire updated successfully");
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page).toHaveURL(atPath(new URL(detailUrl).pathname));
      await expect(badges).toHaveText(["Instance", "Active", "v2"]);
      await expect(sidebarVersion).toHaveText("v2");
    });

    await test.step("A status-only save keeps the version", async () => {
      await saveQuestionnaireStatus(page, "Retired");
      await expect(badges).toHaveText(["Instance", "Retired", "v2"]);
      await page.reload();
      await expect(badges).toHaveText(["Instance", "Retired", "v2"]);
      await expect(sidebarVersion).toHaveText("v2");
    });
  });

  test("a saved title renames the heading and breadcrumb; the description keeps its line breaks", async ({
    page,
  }) => {
    const title = `QV2 Rename ${faker.string.alphanumeric(8)}`;
    const newTitle = `QV2 Renamed ${faker.string.alphanumeric(8)}`;
    const description = `${faker.lorem.sentence()}\n${faker.lorem.sentence()}`;
    const detailUrl = await createQuestionnaire(page, {
      basePath: LIST_PATH,
      title,
    });
    const id = questionnaireIdFromUrl(detailUrl);
    const breadcrumb = pageBreadcrumb(page);

    await test.step("Until saved, the heading and breadcrumb keep the stored title", async () => {
      await page.getByRole("textbox", { name: "Title" }).fill(newTitle);
      await page
        .getByRole("textbox", { name: "Description" })
        .fill(description);
      await expect(
        page.getByRole("heading", { level: 1, name: title, exact: true }),
      ).toBeVisible();
      await expect(breadcrumb.getByRole("listitem")).toHaveText([
        "Questionnaires",
        "Instance",
        title,
      ]);
    });

    await test.step("Saving renames both", async () => {
      await page.getByRole("button", { name: "Save Questionnaire" }).click();
      await expectAndDismissToast(page, "Questionnaire updated successfully");
      await expect(
        page.getByRole("heading", { level: 1, name: newTitle, exact: true }),
      ).toBeVisible();
      await expect(breadcrumb.getByRole("listitem")).toHaveText([
        "Questionnaires",
        "Instance",
        newTitle,
      ]);
    });

    await test.step("The saved values persist, line breaks included", async () => {
      expect(await fetchQuestionnaireViaApi(id)).toMatchObject({
        title: newTitle,
        description,
      });
      await page.reload();
      await expect(
        page.getByRole("textbox", { name: "Description" }),
      ).toHaveValue(description);
    });

    await test.step("The breadcrumb's Questionnaires item opens the list", async () => {
      await breadcrumb.getByText("Questionnaires", { exact: true }).click();
      await expect(page).toHaveURL(atPath(LIST_PATH));
    });
  });

  test("Title and Slug are validated before anything is saved", async ({
    page,
  }) => {
    const title = `QV2 Validate ${faker.string.alphanumeric(8)}`;
    const newTitle = `QV2 Validated ${faker.string.alphanumeric(8)}`;
    const newSlug = `qv2-validated-${faker.string.alphanumeric(8).toLowerCase()}`;
    const detailUrl = await createQuestionnaire(page, {
      basePath: LIST_PATH,
      title,
    });
    const id = questionnaireIdFromUrl(detailUrl);
    const updates = trackUpdates(page, id);
    const titleBox = page.getByRole("textbox", { name: "Title" });
    const slugBox = page.getByRole("textbox", { name: "Slug" });
    const save = page.getByRole("button", { name: "Save Questionnaire" });

    await test.step("An empty title is required", async () => {
      await titleBox.fill("");
      await save.click();
      await expect(titleBox).toHaveAccessibleDescription(
        "This field is required",
      );
      expect(updates).toHaveLength(0);
    });

    await test.step("A slug with spaces or symbols is rejected", async () => {
      // With a valid title back, the slug is all that can stop the save.
      await titleBox.fill(title);
      await expect(titleBox).toHaveAttribute("aria-invalid", "false");
      await slugBox.fill("bad slug!");
      await save.click();
      await expect(slugBox).toHaveAttribute("aria-invalid", "true");
      expect(updates).toHaveLength(0);
    });

    await test.step("A slug shorter than 5 characters is rejected", async () => {
      await slugBox.fill("abc");
      await save.click();
      await expect(slugBox).toHaveAccessibleDescription(
        /Must be at least 5 characters and at most 50 characters/,
      );
      expect(updates).toHaveLength(0);
    });

    await test.step("Valid values save", async () => {
      await titleBox.fill(newTitle);
      await slugBox.fill(newSlug);
      await expect(titleBox).toHaveAttribute("aria-invalid", "false");
      await expect(slugBox).toHaveAttribute("aria-invalid", "false");
      await save.click();
      await expectAndDismissToast(page, "Questionnaire updated successfully");
      expect(updates).toHaveLength(1);
      expect(await fetchQuestionnaireViaApi(id)).toMatchObject({
        title: newTitle,
        slug: newSlug,
      });
    });
  });

  test("a slug another questionnaire uses is rejected and the edit stays", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const taken = await createQuestionnaireViaApi({
      title: `QV2 Taken ${stamp}`,
      slug: `qv2-taken-${stamp}`,
    });
    const detailUrl = await createQuestionnaire(page, {
      basePath: LIST_PATH,
      title: `QV2 Duplicate ${stamp}`,
    });
    const id = questionnaireIdFromUrl(detailUrl);
    const { slug: ownSlug } = await fetchQuestionnaireViaApi(id);
    const slugBox = page.getByRole("textbox", { name: "Slug" });
    // Slugs are compared without case, so the upper-case copy is taken too.
    const duplicate = taken.slug.toUpperCase();

    const update = page.waitForResponse(
      (response) =>
        response.request().method() === "PUT" &&
        new URL(response.url()).pathname === `/api/v1/questionnaire/${id}/`,
    );
    await slugBox.fill(duplicate);
    await page.getByRole("button", { name: "Save Questionnaire" }).click();
    const response = await update;

    expect(response.status()).toBe(400);
    await expectToast(page, "Questionnaire with this slug already exists.");
    await expect(slugBox).toHaveValue(duplicate);
    await expect(
      page.getByRole("button", { name: "Save Questionnaire" }),
    ).toBeEnabled();
    expect((await fetchQuestionnaireViaApi(id)).slug).toBe(ownSlug);
  });

  test("leaving with unsaved edits asks first; switching tabs does not", async ({
    page,
  }) => {
    const title = `QV2 Leave ${faker.string.alphanumeric(8)}`;
    const edited = `${title} edited`;
    const detailUrl = await createQuestionnaire(page, {
      basePath: LIST_PATH,
      title,
    });
    const detailPath = new URL(detailUrl).pathname;
    const id = questionnaireIdFromUrl(detailUrl);
    const titleBox = page.getByRole("textbox", { name: "Title" });

    await titleBox.fill(edited);

    await test.step("Switching to Versions and back keeps the edit without asking", async () => {
      const prompts: string[] = [];
      const recordPrompt = (dialog: Dialog) => {
        prompts.push(dialog.message());
        void dialog.dismiss();
      };
      page.on("dialog", recordPrompt);
      await page.getByRole("tab", { name: "Versions" }).click();
      await expect(page).toHaveURL(`${detailPath}?tab=versions`);
      await expect(
        page.getByRole("heading", { name: "Version history" }),
      ).toBeVisible();
      await page.getByRole("tab", { name: "Questions", exact: true }).click();
      await expect(titleBox).toHaveValue(edited);
      page.off("dialog", recordPrompt);
      expect(prompts).toEqual([]);
    });

    const exits = [
      ["Cancel", page.getByRole("button", { name: "Cancel", exact: true })],
      ["Back", page.getByRole("button", { name: "Back", exact: true })],
      [
        "The Questionnaires breadcrumb",
        pageBreadcrumb(page).getByText("Questionnaires", { exact: true }),
      ],
    ] as const;
    for (const [name, exit] of exits) {
      await test.step(`${name} asks first; dismissing keeps the edit`, async () => {
        let prompt = "";
        page.once("dialog", (dialog) => {
          prompt = dialog.message();
          void dialog.dismiss();
        });
        await exit.click();
        await expect.poll(() => prompt).toBe(UNSAVED_PROMPT);
        await expect(page).toHaveURL(atPath(detailPath));
        await expect(titleBox).toHaveValue(edited);
      });
    }

    await test.step("Confirming leaves for the list without saving", async () => {
      page.once("dialog", (dialog) => void dialog.accept());
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page).toHaveURL(atPath(LIST_PATH));
      expect((await fetchQuestionnaireViaApi(id)).title).toBe(title);
    });
  });

  test("collapsing Basic Information hides its fields and keeps their edits", async ({
    page,
  }) => {
    const title = `QV2 Collapse ${faker.string.alphanumeric(8)}`;
    await createQuestionnaire(page, { basePath: LIST_PATH, title });
    const titleBox = page.getByRole("textbox", { name: "Title" });
    const toggle = page.getByRole("button", { name: "Basic Information" });

    await titleBox.fill(`${title} edited`);
    await toggle.click();
    await expect(titleBox).toBeHidden();
    await expect(page.getByRole("textbox", { name: "Slug" })).toBeHidden();

    await toggle.click();
    await expect(titleBox).toHaveValue(`${title} edited`);
    await expect(
      page.getByRole("button", { name: "Save Questionnaire" }),
    ).toBeEnabled();
  });

  test("an unknown questionnaire id shows an error with a way back", async ({
    page,
  }) => {
    await page.goto(`${LIST_PATH}/${crypto.randomUUID()}`);

    await expect(page.getByText("No data found")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Title" })).toBeHidden();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page).toHaveURL(atPath(LIST_PATH));
  });
});
