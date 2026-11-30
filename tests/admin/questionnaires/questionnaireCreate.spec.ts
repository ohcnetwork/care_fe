import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { atPath, expectHistoryIndex } from "tests/helper/history";
import {
  QUESTIONNAIRE_DETAIL_URL,
  adminApiHeaders,
  apiBaseUrl,
  isQuestionnaireCreateRequest,
  questionnaireStatusRadio,
  questionnaireSubjectTypeRadio,
  trackQuestionnaireCreateRequests,
} from "tests/helper/questionnaireV2";
import { withSearch } from "tests/helper/searchParams";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

const LIST_PATH = "/admin/questionnaires";
const CREATE_PATH = `${LIST_PATH}/new`;
const SUBJECT_TYPES = [
  "Patient",
  "Encounter",
  "Referral",
  "Location",
  "Device",
  "Facility",
];

async function fetchQuestionnaire(id: string) {
  const res = await fetch(`${apiBaseUrl()}/api/v1/questionnaire/${id}/`, {
    headers: adminApiHeaders(),
  });
  expect(res.ok).toBe(true);
  return (await res.json()) as Record<string, unknown>;
}

async function countQuestionnairesTitled(title: string) {
  const res = await fetch(
    `${apiBaseUrl()}/api/v1/questionnaire/?${new URLSearchParams({ title })}`,
    { headers: adminApiHeaders() },
  );
  expect(res.ok).toBe(true);
  return ((await res.json()) as { count: number }).count;
}

/**
 * A Questionnaire Properties sidebar entry: the `label` and the value under
 * it. Both the create and the detail page render the sidebar.
 */
function propertyEntry(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator("..");
}

/**
 * The instance create page (`/admin/questionnaires/new`). The facility mount
 * shares the component; its create flow and validation rules live in
 * tests/facility/settings/questionnaires/questionnaireCreate*.spec.ts.
 */
test.describe("Questionnaire v2 create (admin)", () => {
  test("opens with Draft, Patient and v1, and no way to add questions", async ({
    page,
  }) => {
    await page.goto(CREATE_PATH);

    await test.step("Status defaults to Draft", async () => {
      await expect(questionnaireStatusRadio(page, "Draft")).toBeChecked();
      await expect(questionnaireStatusRadio(page, "Active")).not.toBeChecked();
      await expect(questionnaireStatusRadio(page, "Retired")).not.toBeChecked();
    });

    await test.step("Subject Type defaults to Patient", async () => {
      await expect(
        questionnaireSubjectTypeRadio(page, "Patient"),
      ).toBeChecked();
      for (const name of SUBJECT_TYPES.slice(1)) {
        await expect(
          questionnaireSubjectTypeRadio(page, name),
        ).not.toBeChecked();
      }
    });

    await test.step("The version starts at v1", async () => {
      await expect(
        propertyEntry(page, "Version").getByText("v1", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Questions can only be added after the first save", async () => {
      await expect(page.getByText("No questions added yet!")).toBeVisible();
      await expect(
        page.getByText(
          "Save the questionnaire, then use Edit Questions to add questions.",
        ),
      ).toBeVisible();
      for (const name of [
        "Add First Question",
        "Add Question",
        "Import Questions",
        "Edit Questions",
      ]) {
        await expect(page.getByRole("button", { name })).toBeHidden();
      }
    });
  });

  test("only Title and Slug are required; Description can be left empty", async ({
    page,
  }) => {
    const posts = trackQuestionnaireCreateRequests(page);
    const title = page.getByRole("textbox", { name: "Title" });
    const slug = page.getByRole("textbox", { name: "Slug" });
    const description = page.getByRole("textbox", { name: "Description" });
    const save = page.getByRole("button", { name: "Save Questionnaire" });
    // A field's error message is part of its accessible description.
    const slugLengthError =
      /Must be at least 5 characters and at most 50 characters/;

    await page.goto(CREATE_PATH);

    await test.step("Title and Slug are marked required, Description is not", async () => {
      await expect(title).toHaveAttribute("aria-required", "true");
      await expect(slug).toHaveAttribute("aria-required", "true");
      await expect(description).not.toHaveAttribute("aria-required");
    });

    await test.step("Saving an empty form flags Title and Slug only", async () => {
      await save.click();
      await expect(title).toHaveAccessibleDescription("This field is required");
      await expect(slug).toHaveAccessibleDescription(slugLengthError);
      await expect(description).toHaveAttribute("aria-invalid", "false");
      await expect(page).toHaveURL(atPath(CREATE_PATH));
      expect(posts).toHaveLength(0);
    });

    const titleText = `QV2 Required ${faker.string.alphanumeric(8)}`;
    let generatedSlug = "";

    await test.step("A cleared slug still blocks saving", async () => {
      await title.fill(titleText);
      await expect(title).toHaveAttribute("aria-invalid", "false");
      await expect(slug).not.toHaveValue("");
      generatedSlug = await slug.inputValue();

      await slug.clear();
      await save.click();
      await expect(slug).toHaveAccessibleDescription(slugLengthError);
      await expect(page).toHaveURL(atPath(CREATE_PATH));
      expect(posts).toHaveLength(0);
    });

    await test.step("Title and Slug alone are enough to save", async () => {
      await slug.fill(generatedSlug);
      await expect(description).toHaveValue("");
      await save.click();
      await expectToast(page, "Questionnaire created successfully");
      await page.waitForURL(QUESTIONNAIRE_DETAIL_URL);
      expect(posts).toHaveLength(1);
      expect(posts[0].postDataJSON()).toMatchObject({
        title: titleText,
        slug: generatedSlug,
        description: "",
      });
      await expect(description).toHaveValue("");
    });
  });

  test("Title and Slug are single-line; Description takes line breaks", async ({
    page,
  }) => {
    const title = page.getByRole("textbox", { name: "Title" });
    const slug = page.getByRole("textbox", { name: "Slug" });
    const description = page.getByRole("textbox", { name: "Description" });
    const multiline = "First line\nSecond line\n\nAfter a blank line";

    await page.goto(CREATE_PATH);

    await title.fill("First line\nSecond line");
    await expect(title).not.toHaveValue(/\n/);
    await slug.fill("first-line\nsecond-line");
    await expect(slug).not.toHaveValue(/\n/);
    await description.fill(multiline);
    await expect(description).toHaveValue(multiline);
  });

  test("Cancel on a filled form asks first and creates nothing", async ({
    page,
  }) => {
    const posts = trackQuestionnaireCreateRequests(page);
    const titleText = `QV2 Cancel ${faker.string.alphanumeric(8)}`;
    const title = page.getByRole("textbox", { name: "Title" });
    const cancel = page.getByRole("button", { name: "Cancel", exact: true });

    await page.goto(LIST_PATH);
    await page
      .getByRole("button", { name: "Create Questionnaire", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(atPath(CREATE_PATH));

    await title.fill(titleText);
    await page
      .getByRole("textbox", { name: "Description" })
      .fill(faker.lorem.sentence());
    await questionnaireStatusRadio(page, "Active").click();
    await questionnaireSubjectTypeRadio(page, "Encounter").click();

    await test.step("Dismissing the prompt keeps the form as filled", async () => {
      let prompt = "";
      page.once("dialog", (dialog) => {
        prompt = dialog.message();
        void dialog.dismiss();
      });
      await cancel.click();
      await expect
        .poll(() => prompt)
        .toBe("You have unsaved changes. Leave without saving?");
      await expect(page).toHaveURL(atPath(CREATE_PATH));
      await expect(title).toHaveValue(titleText);
      await expect(questionnaireStatusRadio(page, "Active")).toBeChecked();
      await expect(
        questionnaireSubjectTypeRadio(page, "Encounter"),
      ).toBeChecked();
    });

    await test.step("Confirming returns to the list without saving", async () => {
      page.once("dialog", (dialog) => void dialog.accept());
      await cancel.click();
      await expect(page).toHaveURL(atPath(LIST_PATH));
      expect(posts).toHaveLength(0);
      expect(await countQuestionnairesTitled(titleText)).toBe(0);
    });
  });

  test("Save creates the questionnaire exactly as entered", async ({
    page,
  }) => {
    const title = `QV2 Exact ${faker.string.alphanumeric(8)}`;
    const slug = `qv2-exact-${faker.string.alphanumeric(8).toLowerCase()}`;
    const description = `${faker.lorem.sentence()}\nSecond line\n\nAfter a blank line`;
    let id = "";

    await page.goto(CREATE_PATH);
    await page.getByRole("textbox", { name: "Title" }).fill(title);
    // Typed after the title: a title change regenerates the slug.
    await page.getByRole("textbox", { name: "Slug" }).fill(slug);
    await page.getByRole("textbox", { name: "Description" }).fill(description);
    await questionnaireStatusRadio(page, "Active").click();
    await questionnaireSubjectTypeRadio(page, "Encounter").click();

    await test.step("The create request carries the form values", async () => {
      const request = page.waitForRequest(isQuestionnaireCreateRequest);
      await page.getByRole("button", { name: "Save Questionnaire" }).click();
      expect((await request).postDataJSON()).toMatchObject({
        title,
        slug,
        description,
        status: "active",
        subject_type: "encounter",
        auth_context: "instance",
        questions: [],
      });
      await expectToast(page, "Questionnaire created successfully");
      await page.waitForURL(QUESTIONNAIRE_DETAIL_URL);
      id = new URL(page.url()).pathname.split("/").pop() ?? "";
    });

    await test.step("The detail page shows the same values", async () => {
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        title,
      );
      await expect(page.getByRole("textbox", { name: "Slug" })).toHaveValue(
        slug,
      );
      // Line breaks survive the round trip.
      await expect(
        page.getByRole("textbox", { name: "Description" }),
      ).toHaveValue(description);
      await expect(questionnaireStatusRadio(page, "Active")).toBeChecked();
      // subject_type is create-only, so the detail page shows it as text.
      await expect(
        propertyEntry(page, "Subject Type").getByText("Encounter", {
          exact: true,
        }),
      ).toBeVisible();
      // The revision shows in both the header and the sidebar.
      await expect(
        page
          .getByRole("heading", { level: 1, name: title })
          .locator("..")
          .getByText("v1", { exact: true }),
      ).toBeVisible();
      await expect(
        propertyEntry(page, "Version").getByText("v1", { exact: true }),
      ).toBeVisible();
    });

    await test.step("It starts with no questions; Edit Questions adds them", async () => {
      await expect(page.getByText("No questions added yet!")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Edit Questions" }),
      ).toBeVisible();
    });

    await test.step("The saved record matches", async () => {
      expect(await fetchQuestionnaire(id)).toMatchObject({
        title,
        slug,
        description,
        status: "active",
        subject_type: "encounter",
        internal_revision: 1,
        questions: [],
      });
    });
  });

  test("Create opens /new without the list's filters and Cancel restores them", async ({
    page,
  }) => {
    await page.goto(
      withSearch(LIST_PATH, { status: "retired", subject_type: "device" }),
    );
    await expect(page.getByRole("radio", { name: "Retired" })).toBeChecked();

    await test.step("The create URL has no query string", async () => {
      await page
        .getByRole("button", { name: "Create Questionnaire", exact: true })
        .first()
        .click();
      await expect(page).toHaveURL(
        (url) => url.pathname === CREATE_PATH && url.search === "",
      );
      await expectHistoryIndex(page, 1);
    });

    await test.step("The list filters don't preset the form", async () => {
      await expect(questionnaireStatusRadio(page, "Draft")).toBeChecked();
      await expect(
        questionnaireSubjectTypeRadio(page, "Patient"),
      ).toBeChecked();
    });

    await test.step("Cancel returns to the filtered list", async () => {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === LIST_PATH &&
          url.searchParams.get("status") === "retired" &&
          url.searchParams.get("subject_type") === "device",
      );
      await expectHistoryIndex(page, 0);
    });
  });
});
