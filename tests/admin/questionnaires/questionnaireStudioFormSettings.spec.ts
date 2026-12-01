import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import * as fs from "fs";
import { atPath } from "tests/helper/history";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  saveStudioChanges,
  studioHeaderBadges,
  studioOutline,
  studioQuestion,
  trackQuestionnaireUpdates,
} from "tests/helper/questionnaireStudio";
import {
  adminApiHeaders,
  apiBaseUrl,
  questionnaireStatusRadio,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

const LIST_PATH = "/admin/questionnaires";
const UNSAVED_PROMPT = "You have unsaved changes. Leave without saving?";

/** An instance draft with one question, opened in the studio. */
async function openDraftInStudio(page: Page, label: string) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const question = `Question ${stamp}`;
  const questionnaire = await createStudioQuestionnaire({
    title: `QV2 Studio ${label} ${stamp}`,
    slug: `qv2-studio-${label.toLowerCase()}-${stamp}`,
    questions: [studioQuestion(question)],
  });
  await openQuestionnaireStudio(page, questionnaire.id);
  return { ...questionnaire, question };
}

/** Moves the inspector to Form Settings through the outline. */
async function openFormSettings(page: Page) {
  await page
    .getByRole("button", { name: "Form Settings", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Form Settings" }),
  ).toBeVisible();
}

/** A Questionnaire Properties entry in Form Settings: its label and value. */
function propertyEntry(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator("..");
}

/**
 * Form Settings' Title, Slug and Description boxes. Title and Slug are
 * named with their required mark ("Title *"); the anchored pattern keeps
 * the question inspector's "Question Title" out.
 */
function basicFields(page: Page) {
  return {
    title: page.getByRole("textbox", { name: /^Title\b/ }),
    slug: page.getByRole("textbox", { name: /^Slug\b/ }),
    description: page.getByRole("textbox", {
      name: "Description",
      exact: true,
    }),
  };
}

/** Creates a role organization through the API. */
async function createRoleOrganization(name: string) {
  const response = await fetch(`${apiBaseUrl()}/api/v1/organization/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      name,
      org_type: "role",
      active: true,
      description: "Questionnaire studio access fixture",
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to create organization: ${response.status} — ${await response.text()}`,
    );
  }
}

/** The names of the organizations questionnaire `id` is linked to. */
async function linkedOrganizationNames(id: string): Promise<string[]> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/questionnaire/${id}/get_organizations/`,
    { headers: adminApiHeaders() },
  );
  if (!response.ok) {
    throw new Error(`get_organizations: ${response.status}`);
  }
  const { results } = (await response.json()) as {
    results: { name: string }[];
  };
  return results.map(({ name }) => name).sort();
}

/**
 * The studio's Form Settings panel (`/admin/questionnaires/{id}/edit`):
 * the same questionnaire fields as the detail page, saved by the studio's
 * Save Changes together with the questions.
 */
test.describe("Questionnaire v2 studio Form Settings (admin)", () => {
  test("Form Settings edits save with Save Changes and show across the studio", async ({
    page,
  }) => {
    const questionnaire = await openDraftInStudio(page, "Settings");
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const newTitle = `QV2 Studio Renamed ${stamp}`;
    const newSlug = `qv2-studio-renamed-${stamp}`;
    const description = `${faker.lorem.sentence()}\n${faker.lorem.sentence()}`;
    const fields = basicFields(page);
    const canvasHeading = page
      .getByRole("region", { name: "Form canvas" })
      .getByRole("heading", { level: 2 });

    await test.step("The outline's Form Settings shows the saved values", async () => {
      // The studio opens on the first question; Form Settings is one click away.
      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue(questionnaire.question);
      await openFormSettings(page);
      await expect(fields.title).toHaveValue(questionnaire.title);
      await expect(fields.slug).toHaveValue(questionnaire.slug);
      await expect(fields.description).toHaveValue("");
      await expect(questionnaireStatusRadio(page, "Draft")).toBeChecked();
      // Subject type can't change after creation, so it is shown, not edited.
      await expect(propertyEntry(page, "Subject Type")).toContainText(
        "Encounter",
      );
      await expect(propertyEntry(page, "Version")).toContainText("v1");
    });

    await test.step("Edits show on the canvas at once, in the header only once saved", async () => {
      await fields.title.fill(newTitle);
      await fields.slug.fill(newSlug);
      await fields.description.fill(description);
      await questionnaireStatusRadio(page, "Active").click();
      await expect(canvasHeading).toHaveText(newTitle);
      await expect(studioHeaderBadges(page, questionnaire.title)).toHaveText([
        "v1",
        "Draft",
      ]);
      await expect(
        page.getByRole("button", { name: /^Save Changes/ }),
      ).toBeEnabled();
    });

    await test.step("Save Changes stores every field and updates the header", async () => {
      await saveStudioChanges(page);
      await expect(
        page.getByRole("heading", { level: 1, name: newTitle, exact: true }),
      ).toBeVisible();
      await expect(studioHeaderBadges(page, newTitle)).toContainText([
        "Active",
      ]);
      await expect(
        page.getByRole("button", { name: /^Save Changes/ }),
      ).toBeDisabled();
      const saved = await fetchStudioQuestionnaire(questionnaire.id);
      expect(saved).toMatchObject({
        title: newTitle,
        slug: newSlug,
        description,
        status: "active",
        subject_type: "encounter",
      });
      // Saving the settings leaves the questions as they were.
      expect(saved.questions.map(({ text }) => text)).toEqual([
        questionnaire.question,
      ]);
    });

    await test.step("After a reload Form Settings shows the saved values", async () => {
      await page.reload();
      await openFormSettings(page);
      await expect(fields.title).toHaveValue(newTitle);
      await expect(fields.slug).toHaveValue(newSlug);
      await expect(fields.description).toHaveValue(description);
      await expect(questionnaireStatusRadio(page, "Active")).toBeChecked();
    });
  });

  test("invalid Title or Slug stops Save Changes and brings Form Settings back", async ({
    page,
  }) => {
    const questionnaire = await openDraftInStudio(page, "Validate");
    const updates = trackQuestionnaireUpdates(page, questionnaire.id);
    const fields = basicFields(page);
    const save = page.getByRole("button", { name: /^Save Changes/ });
    const newTitle = `${questionnaire.title} validated`;
    const newSlug = `${questionnaire.slug}-ok`;

    await test.step("An empty title is required", async () => {
      await openFormSettings(page);
      await fields.title.fill("");
      await save.click();
      await expectToast(
        page,
        "Fix the highlighted form settings before saving",
      );
      await expect(fields.title).toHaveAccessibleDescription(
        "This field is required",
      );
      expect(updates).toHaveLength(0);
    });

    await test.step("Saving from a question opens Form Settings on the bad field", async () => {
      await studioOutline(page)
        .getByRole("button", { name: questionnaire.question, exact: true })
        .click();
      await expect(fields.title).toBeHidden();
      await save.click();
      await expect(
        page.getByRole("heading", { level: 2, name: "Form Settings" }),
      ).toBeVisible();
      await expect(fields.title).toHaveAttribute("aria-invalid", "true");
      expect(updates).toHaveLength(0);
    });

    await test.step("A slug with spaces or symbols is rejected", async () => {
      await fields.title.fill(newTitle);
      await fields.slug.fill("bad slug!");
      await save.click();
      await expect(fields.slug).toHaveAttribute("aria-invalid", "true");
      await expect(fields.title).toHaveAttribute("aria-invalid", "false");
      expect(updates).toHaveLength(0);
    });

    await test.step("A slug shorter than 5 characters is rejected", async () => {
      await fields.slug.fill("abc");
      await save.click();
      await expect(fields.slug).toHaveAccessibleDescription(
        /Must be at least 5 characters and at most 50 characters/,
      );
      expect(updates).toHaveLength(0);
    });

    await test.step("Valid values save once", async () => {
      await fields.slug.fill(newSlug);
      await saveStudioChanges(page);
      expect(updates).toHaveLength(1);
      expect(await fetchStudioQuestionnaire(questionnaire.id)).toMatchObject({
        title: newTitle,
        slug: newSlug,
      });
    });
  });

  test("organizations picked in Form Settings link on Save Changes; a removed chip unlinks", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const ward = `QV2 Studio Ward ${stamp}`;
    const clinic = `QV2 Studio Clinic ${stamp}`;
    await Promise.all([ward, clinic].map(createRoleOrganization));
    const questionnaire = await openDraftInStudio(page, "Orgs");
    const panel = page
      .getByRole("heading", { level: 2, name: "Form Settings" })
      .locator("../..");
    const chip = (name: string) =>
      panel.locator('[data-slot="badge"]', { hasText: name });

    await test.step("Picked organizations show as chips but are not linked yet", async () => {
      await openFormSettings(page);
      for (const name of [ward, clinic]) {
        await page
          .getByRole("button", { name: "Search Organizations" })
          .click();
        await page.getByPlaceholder("Search Organizations").fill(name);
        await page.getByRole("option", { name }).click();
        await page.keyboard.press("Escape");
        await expect(chip(name)).toBeVisible();
      }
      expect(await linkedOrganizationNames(questionnaire.id)).toEqual([]);
    });

    await test.step("Save Changes links both", async () => {
      await saveStudioChanges(page);
      expect(await linkedOrganizationNames(questionnaire.id)).toEqual(
        [ward, clinic].sort(),
      );
      await page.reload();
      await openFormSettings(page);
      await expect(chip(ward)).toBeVisible();
      await expect(chip(clinic)).toBeVisible();
    });

    await test.step("Removing a chip and saving unlinks only that one", async () => {
      await chip(ward)
        .getByRole("button", { name: "Remove organization" })
        .click();
      await expect(chip(ward)).toBeHidden();
      await expect(
        page.getByRole("button", { name: /^Save Changes/ }),
      ).toBeEnabled();
      await saveStudioChanges(page);
      expect(await linkedOrganizationNames(questionnaire.id)).toEqual([clinic]);
    });
  });

  test("Back asks before dropping unsaved Form Settings edits", async ({
    page,
  }) => {
    const questionnaire = await openDraftInStudio(page, "Leave");
    const updates = trackQuestionnaireUpdates(page, questionnaire.id);
    const fields = basicFields(page);
    const edited = `${questionnaire.title} edited`;

    await test.step("Back asks first; dismissing keeps the edit", async () => {
      await openFormSettings(page);
      await fields.title.fill(edited);
      let prompt = "";
      page.once("dialog", (dialog) => {
        prompt = dialog.message();
        void dialog.dismiss();
      });
      await page.getByRole("link", { name: "Back" }).click();
      await expect.poll(() => prompt).toBe(UNSAVED_PROMPT);
      await expect(page).toHaveURL(
        atPath(`${LIST_PATH}/${questionnaire.id}/edit`),
      );
      await expect(fields.title).toHaveValue(edited);
    });

    await test.step("Confirming leaves for the detail page without saving", async () => {
      page.once("dialog", (dialog) => void dialog.accept());
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page).toHaveURL(atPath(`${LIST_PATH}/${questionnaire.id}`));
      await expect(fields.title).toHaveValue(questionnaire.title);
      expect(updates).toHaveLength(0);
      expect((await fetchStudioQuestionnaire(questionnaire.id)).title).toBe(
        questionnaire.title,
      );
    });
  });

  // Bug: Discard leaves Form Settings edits in place. The studio's metadata
  // form resets with `keepDirtyValues` (its `resetOptions`), which
  // react-hook-form applies to every `reset()` call, so `discardDraft` keeps
  // the edited title, description and status and Save Changes stays enabled.
  test.fixme("Discard puts the saved Form Settings back", async ({ page }) => {
    const questionnaire = await openDraftInStudio(page, "Discard");
    const fields = basicFields(page);

    await openFormSettings(page);
    await fields.title.fill(`${questionnaire.title} edited`);
    await fields.description.fill("Not kept");
    await questionnaireStatusRadio(page, "Retired").click();
    await page.getByRole("button", { name: "Discard", exact: true }).click();

    await expect(fields.title).toHaveValue(questionnaire.title);
    await expect(fields.description).toHaveValue("");
    await expect(questionnaireStatusRadio(page, "Draft")).toBeChecked();
    await expect(
      page.getByRole("button", { name: /^Save Changes/ }),
    ).toBeDisabled();
  });

  test("Download JSON exports the unsaved Form Settings and questions", async ({
    page,
  }) => {
    const questionnaire = await openDraftInStudio(page, "Export");
    const draftTitle = `${questionnaire.title} draft`;

    await openFormSettings(page);
    await basicFields(page).title.fill(draftTitle);
    await questionnaireStatusRadio(page, "Active").click();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JSON" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`${questionnaire.slug}.json`);
    const exported = JSON.parse(
      fs.readFileSync(await file.path(), "utf-8"),
    ) as { title: string; status: string; questions: { text: string }[] };
    expect(exported).toMatchObject({ title: draftTitle, status: "active" });
    expect(exported.questions.map(({ text }) => text)).toEqual([
      questionnaire.question,
    ]);
    // Nothing was saved on the way.
    expect((await fetchStudioQuestionnaire(questionnaire.id)).title).toBe(
      questionnaire.title,
    );
  });
});
