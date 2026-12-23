import { expect, type Page, test } from "@playwright/test";
import { isQuestionnaireCreateRequest } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test("full questionnaire import lets authors choose a new slug before creating a draft", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const stamp = Date.now();
  const title = `Imported review ${stamp}`;
  const slug = `imported-review-${stamp}`;
  const posts: Record<string, unknown>[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/v1/questionnaire/"
    ) {
      posts.push(request.postDataJSON());
    }
  });

  await page.goto(`/facility/${facilityId}/settings/questionnaires`);
  await page.getByRole("button", { name: "Import Questionnaire" }).click();
  const dialog = page.getByRole("dialog", { name: "Import Questionnaire" });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "questionnaire.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        id: "source-form",
        title,
        slug: "original-export-slug",
        status: "active",
        subject_type: "encounter",
        auth_context: "facility",
        facility: "source-facility",
        code: null,
        version: 1,
        questions: [
          {
            id: "original-question",
            link_id: "score",
            type: "integer",
            text: "Symptom score",
          },
        ],
        actions: [{ condition: "q_score > 5", instructions: [] }],
      }),
    ),
  });

  await test.step("Review and correct the slug without submitting", async () => {
    await expect(dialog.getByRole("textbox", { name: "Slug" })).toHaveValue(
      "original-export-slug",
    );
    await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
      title,
    );
    expect(posts).toHaveLength(0);
    await dialog.getByRole("textbox", { name: "Slug" }).fill("bad slug!");
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog.getByRole("textbox", { name: "Slug" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(posts).toHaveLength(0);
    await dialog.getByRole("textbox", { name: "Slug" }).fill(slug);
  });

  await test.step("Create the imported draft with the chosen identity and current scope", async () => {
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expectToast(page, "Questionnaire Imported Successfully");
    await page.waitForURL(/\/settings\/questionnaires\/[0-9a-f-]+$/);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      title,
      slug,
      status: "draft",
      facility: facilityId,
      auth_context: "facility",
      version: "1",
    });
    const questions = posts[0].questions as { id: string; link_id: string }[];
    expect(questions[0].id).not.toBe("original-question");
    expect(questions[0].link_id).not.toBe("score");
    expect(posts[0].actions).toEqual([
      { condition: `q_${questions[0].link_id} > 5`, instructions: [] },
    ]);
    await expect(page.getByRole("textbox", { name: "Slug" })).toHaveValue(slug);
    await expect(
      page.getByText("Symptom score", { exact: true }),
    ).toBeVisible();
  });
});

test.describe("Import Questionnaire dialog file checks", () => {
  function trackCreates(page: Page) {
    const posts: string[] = [];
    page.on("request", (request) => {
      if (isQuestionnaireCreateRequest(request)) posts.push(request.url());
    });
    return posts;
  }

  async function openImportDialog(page: Page) {
    await page.goto(`/facility/${getFacilityId()}/settings/questionnaires`);
    await page.getByRole("button", { name: "Import Questionnaire" }).click();
    return page.getByRole("dialog", { name: "Import Questionnaire" });
  }

  function jsonFile(name: string, content: unknown) {
    return {
      name,
      mimeType: "application/json",
      buffer: Buffer.from(
        typeof content === "string" ? content : JSON.stringify(content),
      ),
    };
  }

  test("an oversize, a patient and a malformed file are each refused and nothing is created", async ({
    page,
  }) => {
    const posts = trackCreates(page);
    const dialog = await openImportDialog(page);
    const fileInput = dialog.locator('input[type="file"]');

    const cases = [
      [
        "A file over 5 MB",
        {
          name: "large.json",
          mimeType: "application/json",
          // One byte over the dialog's 5,000,000-byte limit.
          buffer: Buffer.alloc(5_000_001, " "),
        },
        "The questionnaire JSON file must be 5 MB or smaller.",
      ],
      [
        "A patient questionnaire",
        jsonFile("patient.json", {
          title: "Patient intake",
          slug: "patient-intake",
          subject_type: "patient",
          questions: [{ id: "q1", link_id: "q1", text: "Q", type: "string" }],
        }),
        "Patient questionnaires cannot be imported in this scope.",
      ],
      [
        "A file that is not JSON",
        jsonFile("broken.json", "{"),
        "Invalid JSON: please check the format and try again",
      ],
    ] as const;

    for (const [label, file, message] of cases) {
      await test.step(label, async () => {
        await fileInput.setInputFiles(file);
        await expect(dialog.getByRole("alert")).toHaveText(message);
        // The file never reaches the review step.
        await expect(
          dialog.getByRole("textbox", { name: "Title" }),
        ).toBeHidden();
        await expect(
          dialog.getByRole("button", { name: "Import", exact: true }),
        ).toBeHidden();
        expect(posts).toHaveLength(0);
      });
    }

    await test.step("Cancel closes the dialog without creating anything", async () => {
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      expect(posts).toHaveLength(0);
    });
  });

  test("the review step shows the subject type, Draft and the question count; Back returns to file selection", async ({
    page,
  }) => {
    const posts = trackCreates(page);
    const dialog = await openImportDialog(page);
    const fileInput = dialog.locator('input[type="file"]');
    const question = (id: string) => ({
      id,
      link_id: id,
      text: `Question ${id}`,
      type: "string",
    });

    await test.step("A three-question location file shows its details", async () => {
      await fileInput.setInputFiles(
        jsonFile("ward-round.json", {
          title: "Ward round checklist",
          slug: "ward-round-checklist",
          subject_type: "location",
          questions: [question("a"), question("b"), question("c")],
        }),
      );
      await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
        "Ward round checklist",
      );
      await expect(dialog.getByText("Subject Type: Location")).toBeVisible();
      await expect(
        dialog.locator('[data-slot="badge"]', { hasText: "Draft" }),
      ).toBeVisible();
      await expect(dialog.getByText("Question count: 3")).toBeVisible();
      expect(posts).toHaveLength(0);
    });

    await test.step("Back returns to the file picker", async () => {
      await dialog.getByRole("button", { name: "Back" }).click();
      await expect(dialog.getByText("Please select a JSON file")).toBeVisible();
      await expect(dialog.getByRole("textbox", { name: "Title" })).toBeHidden();
      await expect(dialog.getByText("Question count: 3")).toBeHidden();
      expect(posts).toHaveLength(0);
    });

    await test.step("Another file replaces the reviewed one", async () => {
      await fileInput.setInputFiles(
        jsonFile("triage.json", {
          title: "Triage notes",
          slug: "triage-notes",
          subject_type: "encounter",
          questions: [question("only")],
        }),
      );
      await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
        "Triage notes",
      );
      await expect(dialog.getByRole("textbox", { name: "Slug" })).toHaveValue(
        "triage-notes",
      );
      await expect(dialog.getByText("Subject Type: Encounter")).toBeVisible();
      await expect(dialog.getByText("Question count: 1")).toBeVisible();
      expect(posts).toHaveLength(0);
    });
  });
});
