import { expect, test } from "@playwright/test";
import {
  expectNoRepeatedRows,
  loadQuestionnaireListPage,
  numberedFixtureTitles,
  PAGINATION_FIXTURE_COUNT,
  PAGINATION_TITLE_PREFIX,
  type QuestionnaireListResult,
} from "tests/helper/questionnaireV2";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * List pagination via the 18 deterministic e2e-pagination-001..018 backend
 * fixtures (facility-scoped, active). The search box scopes the list to
 * exactly those rows, so page counts stay stable regardless of what other
 * tests create. Read-only — no spec mutates these fixtures.
 */
test.describe("Questionnaire v2 list pagination (fixtures)", () => {
  test("search-scoped list paginates without repeating or skipping a row", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const pages: QuestionnaireListResult[] = [];
    const fixtureQuery = (offset: number) => ({
      status: "active",
      title: PAGINATION_TITLE_PREFIX,
      facility: facilityId,
      offset: String(offset),
    });

    await test.step("Search narrows the list to the 18 pagination fixtures", async () => {
      await page.goto(`/facility/${facilityId}/settings/questionnaires`);
      const first = await loadQuestionnaireListPage(
        page,
        () =>
          page
            .getByPlaceholder("Search Questionnaires")
            .fill(PAGINATION_TITLE_PREFIX),
        fixtureQuery(0),
      );
      expect(first.count).toBe(PAGINATION_FIXTURE_COUNT);
      expect(first.titles).toHaveLength(15);
      expectNoRepeatedRows([], first);
      pages.push(first);
    });

    await test.step("Page 2 shows the remaining rows, none from page 1", async () => {
      const second = await loadQuestionnaireListPage(
        page,
        () => page.locator("#page-2").click(),
        fixtureQuery(15),
      );
      expect(second.titles).toHaveLength(PAGINATION_FIXTURE_COUNT - 15);
      expectNoRepeatedRows(pages, second);
      pages.push(second);
      expect(pages.flatMap(({ titles }) => titles).sort()).toEqual(
        numberedFixtureTitles(
          PAGINATION_TITLE_PREFIX,
          PAGINATION_FIXTURE_COUNT,
        ),
      );
    });

    await test.step("Back to page 1 restores the same first 15", async () => {
      const first = await loadQuestionnaireListPage(
        page,
        () => page.locator("#page-1").click(),
        fixtureQuery(0),
      );
      expect(first.ids).toEqual(pages[0].ids);
    });
  });

  test("a list row activates with the keyboard", async ({ page }) => {
    const facilityId = getFacilityId();

    await test.step("Search down to a single fixture row", async () => {
      await page.goto(`/facility/${facilityId}/settings/questionnaires`);
      await page
        .getByPlaceholder("Search Questionnaires")
        .fill(`${PAGINATION_TITLE_PREFIX} 005`);
      await expect(page.locator('[data-slot="table-body"] tr')).toHaveCount(1);
    });

    await test.step("Enter on the focused row opens its detail page", async () => {
      const row = page
        .getByRole("link")
        .filter({ hasText: "E2E Pagination 005" });
      await row.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/settings\/questionnaires\/[0-9a-f-]+$/);
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        "E2E Pagination 005",
      );
    });
  });
});
