import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import fs from "fs";
import {
  adminApiHeaders,
  apiBaseUrl,
  createQuestionnaireViaApi,
  QUESTIONNAIRE_DETAIL_URL,
  takenSlugCreateStatus,
  trackQuestionnaireCreateRequests,
  type QuestionDefinition,
  type QuestionnaireRecord,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

const LIST_PATH = "/admin/questionnaires";

/** A string question with a fresh id. */
function stringQuestion(text: string): QuestionDefinition {
  return {
    id: crypto.randomUUID(),
    link_id: faker.string.alphanumeric(8),
    text,
    type: "string",
  };
}

/** Questions covering what an export must carry: a required answer, a
 *  condition on another question, choices and a group. */
function roundTripQuestions(): QuestionDefinition[] {
  return [
    {
      id: crypto.randomUUID(),
      link_id: "fever",
      text: "Has fever",
      type: "boolean",
      required: true,
    },
    {
      id: crypto.randomUUID(),
      link_id: "temperature",
      text: "Temperature",
      type: "decimal",
      enable_when: [{ question: "fever", operator: "equals", answer: true }],
      enable_behavior: "all",
    },
    {
      id: crypto.randomUUID(),
      link_id: "symptoms",
      text: "Symptoms",
      type: "choice",
      repeats: true,
      answer_option: [{ value: "Cough" }, { value: "Headache" }],
    },
    {
      id: crypto.randomUUID(),
      link_id: "vitals",
      text: "Vitals",
      type: "group",
      questions: [
        {
          id: crypto.randomUUID(),
          link_id: "pulse",
          text: "Pulse",
          type: "integer",
        },
        {
          id: crypto.randomUUID(),
          link_id: "vitals_note",
          text: "Vitals note",
          type: "text",
        },
      ],
    },
  ];
}

/** Every id and link_id in a question tree. */
function questionKeys(questions: QuestionDefinition[]): string[] {
  return questions.flatMap((question) => [
    question.id,
    question.link_id,
    ...questionKeys(question.questions ?? []),
  ]);
}

/**
 * The questions without ids and link_ids, each condition naming its target
 * question by text: an import or a clone gives every question a new id and
 * link_id and points the conditions at them, so only the rest must match.
 */
function comparableQuestions(questions: QuestionDefinition[]) {
  const texts = new Map<string, string>();
  const index = (list: QuestionDefinition[]) =>
    list.forEach((question) => {
      texts.set(question.link_id, question.text);
      index(question.questions ?? []);
    });
  index(questions);
  const strip = (list: QuestionDefinition[]): unknown[] =>
    list.map(
      ({
        id: _id,
        link_id: _linkId,
        enable_when,
        questions: children,
        ...rest
      }) => ({
        ...rest,
        enable_when: enable_when?.map((condition) => ({
          ...condition,
          question: texts.get(condition.question) ?? "(missing question)",
        })),
        questions: strip(children ?? []),
      }),
    );
  return strip(questions);
}

/** Clicks Download JSON and returns the saved file and its definition. */
async function downloadDefinition(page: Page) {
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download JSON" }).click();
  const download = await downloadEvent;
  const file = test.info().outputPath(download.suggestedFilename());
  await download.saveAs(file);
  return {
    file,
    definition: JSON.parse(
      fs.readFileSync(file, "utf-8"),
    ) as QuestionnaireRecord,
  };
}

/** Waits for a detail page other than `fromPath` to open. */
async function waitForOtherDetailPage(page: Page, fromPath: string) {
  await page.waitForURL(
    (url) =>
      QUESTIONNAIRE_DETAIL_URL.test(url.pathname) && url.pathname !== fromPath,
  );
}

/** How many questionnaires use `slug`, compared without case. */
async function countQuestionnairesWithSlug(slug: string) {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/questionnaire/?${new URLSearchParams({ slug })}`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok).toBe(true);
  return ((await response.json()) as { count: number }).count;
}

/**
 * The instance detail page's Clone Questionnaire dialog and Download JSON:
 * what the dialog accepts, and that an exported file imports to the same
 * questions a clone gets.
 */
test.describe("Questionnaire v2 clone and export (admin)", () => {
  test("the clone dialog proposes a copy and checks it before creating anything", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    // A 50-character slug, the most allowed, that has a hyphen where the
    // copy's slug cuts it: the cut drops the hyphen before adding "-copy".
    const base = `qv2-clone-${stamp}`.padEnd(44, "x");
    const source = await createQuestionnaireViaApi({
      title: `QV2 Clone ${stamp}`,
      slug: `${base}-tail1`,
      questions: [stringQuestion("Clone note")],
    });
    const creates = trackQuestionnaireCreateRequests(page);
    const cloneButton = page.getByRole("button", {
      name: "Clone Questionnaire",
    });
    const dialog = page.getByRole("dialog", { name: "Clone Questionnaire" });
    const titleBox = dialog.getByRole("textbox", { name: "Title" });
    const slugBox = dialog.getByRole("textbox", { name: "Slug" });
    const submit = dialog.getByRole("button", { name: "Clone Questionnaire" });
    const slugLengthError =
      "Must be at least 5 characters and at most 50 characters";
    const slugFormatError =
      "Slug must only contain letters, numbers, underscores, and hyphens, and must start and end with a letter or number";

    await page.goto(`${LIST_PATH}/${source.id}`);

    await test.step("It proposes a copy's title and a slug within 50 characters", async () => {
      await cloneButton.click();
      await expect(
        dialog.getByText(
          "A draft copy of this questionnaire will be created with the title and slug below.",
        ),
      ).toBeVisible();
      await expect(titleBox).toHaveValue(`${source.title} (Copy)`);
      await expect(slugBox).toHaveValue(`${base}-copy`);
    });

    await test.step("Title is required", async () => {
      await titleBox.fill("");
      await submit.click();
      await expect(titleBox).toHaveAccessibleDescription(
        "This field is required",
      );
      expect(creates).toHaveLength(0);
    });

    await test.step("Slug follows the slug rules", async () => {
      // With a valid title back, each submit can only be stopped by the slug.
      await titleBox.fill(`${source.title} (Copy)`);
      await expect(titleBox).toHaveAttribute("aria-invalid", "false");
      for (const [slug, error] of [
        ["bad slug!", slugFormatError],
        ["abc", slugLengthError],
        ["a".repeat(51), slugLengthError],
      ]) {
        await slugBox.fill(slug);
        await submit.click();
        await expect(slugBox).toHaveAccessibleDescription(error);
        await expect(dialog).toBeVisible();
        expect(creates).toHaveLength(0);
      }
    });

    await test.step("Cancel creates nothing, and reopening starts over", async () => {
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      expect(creates).toHaveLength(0);
      await cloneButton.click();
      await expect(titleBox).toHaveValue(`${source.title} (Copy)`);
      await expect(slugBox).toHaveValue(`${base}-copy`);
      await expect(titleBox).toHaveAttribute("aria-invalid", "false");
    });
  });

  test("a clone whose slug is already taken is rejected and the dialog stays open", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const source = await createQuestionnaireViaApi({
      title: `QV2 Clone Twice ${stamp}`,
      slug: `qv2-clone-twice-${stamp}`,
      questions: [stringQuestion("Clone note")],
    });
    test.skip(
      (await takenSlugCreateStatus(source.slug)) === 500,
      "This backend predates care's taken-slug check (ENG-1250)",
    );
    const sourcePath = `${LIST_PATH}/${source.id}`;
    const copySlug = `${source.slug}-copy`;
    const dialog = page.getByRole("dialog", { name: "Clone Questionnaire" });
    const submit = dialog.getByRole("button", { name: "Clone Questionnaire" });

    await test.step("The first clone takes the proposed slug", async () => {
      await page.goto(sourcePath);
      await page.getByRole("button", { name: "Clone Questionnaire" }).click();
      await submit.click();
      await expectToast(page, "Questionnaire cloned successfully");
      await waitForOtherDetailPage(page, sourcePath);
    });

    await test.step("A second clone with the same slug is rejected", async () => {
      await page.goto(sourcePath);
      await page.getByRole("button", { name: "Clone Questionnaire" }).click();
      await expect(dialog.getByRole("textbox", { name: "Slug" })).toHaveValue(
        copySlug,
      );
      const create = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/v1/questionnaire/",
      );
      await submit.click();
      const response = await create;
      expect(response.status()).toBe(400);
      await expectToast(page, "Questionnaire with this slug already exists.");
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(sourcePath);
      expect(await countQuestionnairesWithSlug(copySlug)).toBe(1);
    });
  });

  test("a downloaded definition imports, and clones, to the same questions", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const source = await createQuestionnaireViaApi({
      title: `QV2 Round Trip ${stamp}`,
      slug: `qv2-round-trip-${stamp}`,
      description: "Round trip export\nsecond line",
      status: "active",
      questions: roundTripQuestions(),
    });
    const sourcePath = `${LIST_PATH}/${source.id}`;
    let exported = {} as Awaited<ReturnType<typeof downloadDefinition>>;
    let imported = {} as QuestionnaireRecord;
    let cloned = {} as QuestionnaireRecord;

    await test.step("Download the source's JSON", async () => {
      await page.goto(sourcePath);
      exported = await downloadDefinition(page);
      expect(exported.definition).toMatchObject({
        id: source.id,
        title: source.title,
        slug: source.slug,
        description: source.description,
        status: "active",
        subject_type: "encounter",
      });
      expect(comparableQuestions(exported.definition.questions)).toEqual(
        comparableQuestions(source.questions),
      );
    });

    await test.step("Import the file from the list as a new questionnaire", async () => {
      await page.goto(LIST_PATH);
      await page.getByRole("button", { name: "Import Questionnaire" }).click();
      const dialog = page.getByRole("dialog", { name: "Import Questionnaire" });
      await dialog.locator('input[type="file"]').setInputFiles(exported.file);
      await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
        source.title,
      );
      const slugBox = dialog.getByRole("textbox", { name: "Slug" });
      await expect(slugBox).toHaveValue(source.slug);
      await slugBox.fill(`${source.slug}-imported`);
      await dialog.getByRole("button", { name: "Import", exact: true }).click();
      await expectToast(page, "Questionnaire Imported Successfully");
      await waitForOtherDetailPage(page, LIST_PATH);
      imported = (await downloadDefinition(page)).definition;
    });

    await test.step("Clone the source", async () => {
      await page.goto(sourcePath);
      await page.getByRole("button", { name: "Clone Questionnaire" }).click();
      await page
        .getByRole("dialog", { name: "Clone Questionnaire" })
        .getByRole("button", { name: "Clone Questionnaire" })
        .click();
      await expectToast(page, "Questionnaire cloned successfully");
      await waitForOtherDetailPage(page, sourcePath);
      cloned = (await downloadDefinition(page)).definition;
    });

    const sourceKeys = questionKeys(exported.definition.questions);
    for (const [name, copy] of [
      ["import", imported],
      ["clone", cloned],
    ] as const) {
      await test.step(`The ${name} is a draft with the same questions under new ids`, async () => {
        expect(copy.id).not.toBe(source.id);
        expect(copy).toMatchObject({
          description: source.description,
          status: "draft",
          subject_type: "encounter",
        });
        expect(comparableQuestions(copy.questions)).toEqual(
          comparableQuestions(exported.definition.questions),
        );
        const reused = questionKeys(copy.questions).filter((key) =>
          sourceKeys.includes(key),
        );
        expect(reused, "ids and link_ids kept from the source").toEqual([]);
      });
    }
  });
});
