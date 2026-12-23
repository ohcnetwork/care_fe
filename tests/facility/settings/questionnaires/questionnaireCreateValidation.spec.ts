import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  createFacilityQuestionnaireViaApi,
  isQuestionnaireCreateRequest,
  questionnaireHeaderBadges,
  stringQuestion,
  trackQuestionnaireCreateRequests,
} from "tests/helper/questionnaireV2";
import { apiRequest } from "tests/helper/roleUser";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

// The backend's SlugType accepts 5–50 characters. Keep this contract
// independent of the frontend schema so a changed bound cannot bless itself.

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Questionnaire v2 create form validation", () => {
  test("empty and whitespace-only titles block saving with field errors", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const posts = trackQuestionnaireCreateRequests(page);

    await page.goto(`/facility/${facilityId}/settings/questionnaires/new`);
    for (const title of ["", "   "]) {
      await page.getByRole("textbox", { name: "Title" }).fill(title);
      // Title changes regenerate the slug; keep it valid so it cannot
      // independently block a blank title.
      await page
        .getByRole("textbox", { name: "Slug" })
        .fill(`blank-${Date.now()}`);
      await page.getByRole("button", { name: "Save Questionnaire" }).click();

      await expect(page.getByText("This field is required")).toBeVisible();
      await expect(page).toHaveURL(/\/questionnaires\/new$/);
      expect(posts).toHaveLength(0);
    }
  });

  test("slug bounds and format are enforced", async ({ page }) => {
    const facilityId = getFacilityId();
    const posts = trackQuestionnaireCreateRequests(page);
    const title = `QV2 Slug Rules ${Date.now()} ${"x".repeat(60)}`;
    const slugInput = page.getByRole("textbox", { name: "Slug" });

    await page.goto(`/facility/${facilityId}/settings/questionnaires/new`);

    await test.step("Typing a title auto-generates a slug", async () => {
      await page
        .getByRole("textbox", { name: "Title" })
        .pressSequentially(title);
      await expect(slugInput).not.toHaveValue("");
      const generated = await slugInput.inputValue();
      expect(generated).toHaveLength(50);
      expect(generated).toMatch(/^[-\w]+$/);
    });

    for (const length of [4, 51]) {
      await test.step(`A ${length}-character slug fails the length rule`, async () => {
        await slugInput.fill("a".repeat(length));
        await page.getByRole("button", { name: "Save Questionnaire" }).click();
        await expect(
          page.getByText(
            "Must be at least 5 characters and at most 50 characters",
          ),
        ).toBeVisible();
        expect(posts).toHaveLength(0);
      });
    }

    await test.step("Invalid characters fail the format rule", async () => {
      await slugInput.fill("bad slug!");
      await page.getByRole("button", { name: "Save Questionnaire" }).click();
      // The hint text also shows the format sentence, so expect two matches
      // (description + error) once the rule fires.
      await expect(
        page.getByText(
          "Slug must only contain letters, numbers, underscores, and hyphens",
        ),
      ).toHaveCount(2);
      await expect(page).toHaveURL(/\/questionnaires\/new$/);
      expect(posts).toHaveLength(0);
    });
  });

  test("the facility create page is badged Facility and says where questions are added", async ({
    page,
  }) => {
    await page.goto(`/facility/${getFacilityId()}/settings/questionnaires/new`);

    await expect(
      questionnaireHeaderBadges(page, "Create Questionnaire"),
    ).toHaveText(["Facility"]);
    await expect(page.getByText("No questions added yet!")).toBeVisible();
    await expect(
      page.getByText(
        "Save the questionnaire, then use Edit Questions to add questions.",
      ),
    ).toBeVisible();
    // Questions are added later in the editor, so the page offers no way to
    // add one here.
    await expect(
      page.getByRole("button", { name: "Add Question" }),
    ).toBeHidden();
  });

  test("a slug already used in the facility is refused, in any letter case, and nothing is created", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const slug = `e2e-taken-${faker.string.alphanumeric(8).toLowerCase()}`;
    await createFacilityQuestionnaireViaApi({
      facilityId,
      title: `QV2 Taken Slug ${slug}`,
      slug,
      status: "draft",
      questions: [stringQuestion("Existing question")],
    });

    const title = `QV2 Duplicate ${faker.string.alphanumeric(10)}`;
    await page.goto(`/facility/${facilityId}/settings/questionnaires/new`);
    await page.getByRole("textbox", { name: "Title" }).fill(title);

    for (const [label, attempt] of [
      ["The same slug", slug],
      ["The slug in capitals", slug.toUpperCase()],
    ] as const) {
      await test.step(label, async () => {
        await page.getByRole("textbox", { name: "Slug" }).fill(attempt);
        const refused = page.waitForResponse((response) =>
          isQuestionnaireCreateRequest(response.request()),
        );
        await page.getByRole("button", { name: "Save Questionnaire" }).click();
        expect((await refused).status()).toBe(400);

        await expectAndDismissToast(
          page,
          "Questionnaire with this slug already exists.",
        );
        await expect(page).toHaveURL(/\/questionnaires\/new$/);
        await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
          title,
        );
        const created = await apiRequest<{ count: number }>(
          `/api/v1/questionnaire/?title=${encodeURIComponent(title)}`,
        );
        expect(created.count).toBe(0);
      });
    }
  });
});
