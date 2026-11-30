import { expect, test, type Page } from "@playwright/test";
import { atPath } from "tests/helper/history";
import {
  ADMIN_LIST_ENCOUNTER_COUNT,
  ADMIN_LIST_FIXTURE_COUNT,
  ADMIN_LIST_TITLE_PREFIX,
  expectNoRepeatedRows,
  loadQuestionnaireListPage,
  numberedFixtureTitles,
  questionnaireListRows,
  questionnaireListTitles,
  selectQuestionnaireStatusTab,
  selectQuestionnaireSubjectType,
  type QuestionnaireListResult,
} from "tests/helper/questionnaireV2";
import { queryParam, withSearch } from "tests/helper/searchParams";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Admin list pagination over the 32 `E2E Admin List 001..032` fixtures
 * (instance-scoped drafts, 001..020 encounter and 021..032 patient). The
 * Draft tab plus the title search scope the list to exactly those rows, so
 * the pages (15 + 15 + 2) stay stable whatever other specs create. Read-only.
 */

const LIST_PATH = "/admin/questionnaires";
const PAGE_SIZE = 15;
const ALL_TITLES = numberedFixtureTitles(
  ADMIN_LIST_TITLE_PREFIX,
  ADMIN_LIST_FIXTURE_COUNT,
);
const ENCOUNTER_TITLES = numberedFixtureTitles(
  ADMIN_LIST_TITLE_PREFIX,
  ADMIN_LIST_ENCOUNTER_COUNT,
);
const PATIENT_TITLES = numberedFixtureTitles(
  ADMIN_LIST_TITLE_PREFIX,
  ADMIN_LIST_FIXTURE_COUNT,
  ADMIN_LIST_ENCOUNTER_COUNT + 1,
);

/** The list request of the fixtures on the page at `offset`. */
function fixtureQuery(
  offset: number,
  extra: Record<string, string | null> = {},
) {
  return {
    status: "draft",
    title: ADMIN_LIST_TITLE_PREFIX,
    limit: String(PAGE_SIZE),
    offset: String(offset),
    subject_type: null,
    ...extra,
  };
}

/** Opens the fixture-scoped list on `listPage` straight from the URL. */
function openFixturePage(page: Page, listPage: number) {
  return loadQuestionnaireListPage(
    page,
    () =>
      page.goto(
        withSearch(LIST_PATH, {
          status: "draft",
          search: ADMIN_LIST_TITLE_PREFIX,
          page: String(listPage),
        }),
      ),
    fixtureQuery((listPage - 1) * PAGE_SIZE),
  );
}

function sortedTitles(pages: QuestionnaireListResult[]) {
  return pages.flatMap(({ titles }) => titles).sort();
}

function subjectTypeCells(page: Page) {
  return questionnaireListRows(page).locator("td:nth-child(2)");
}

test.describe("Questionnaire list pagination (admin)", () => {
  test("pages through every page without repeating or skipping a questionnaire", async ({
    page,
  }) => {
    const pages: QuestionnaireListResult[] = [];

    await test.step("Draft tab and search narrow the list to the 32 fixtures", async () => {
      await page.goto(LIST_PATH);
      const first = await loadQuestionnaireListPage(
        page,
        async () => {
          await selectQuestionnaireStatusTab(page, "Draft");
          await page
            .getByPlaceholder("Search Questionnaires")
            .fill(ADMIN_LIST_TITLE_PREFIX);
        },
        fixtureQuery(0),
      );
      expect(first.count).toBe(ADMIN_LIST_FIXTURE_COUNT);
      expect(first.titles).toHaveLength(PAGE_SIZE);
      expectNoRepeatedRows([], first);
      await expect(page).toHaveURL(queryParam("page", 1));
      await expect(page.locator("#page-1")).toHaveAttribute(
        "aria-current",
        "page",
      );
      pages.push(first);
    });

    await test.step("Page 2 repeats neither the first nor the last row of page 1", async () => {
      const second = await loadQuestionnaireListPage(
        page,
        () => page.locator("#page-2").click(),
        fixtureQuery(PAGE_SIZE),
      );
      expect(second.titles).toHaveLength(PAGE_SIZE);
      expect(second.titles).not.toContain(pages[0].titles[0]);
      expect(second.titles).not.toContain(pages[0].titles.at(-1));
      expectNoRepeatedRows(pages, second);
      await expect(page).toHaveURL(queryParam("page", 2));
      await expect(page.locator("#page-2")).toHaveAttribute(
        "aria-current",
        "page",
      );
      pages.push(second);
    });

    await test.step("Next opens the last page: every fixture listed exactly once", async () => {
      const third = await loadQuestionnaireListPage(
        page,
        () => page.locator("#next-pages").click(),
        fixtureQuery(2 * PAGE_SIZE),
      );
      expect(third.titles).toHaveLength(
        ADMIN_LIST_FIXTURE_COUNT - 2 * PAGE_SIZE,
      );
      expectNoRepeatedRows(pages, third);
      pages.push(third);
      expect(sortedTitles(pages)).toEqual(ALL_TITLES);
      await expect(page).toHaveURL(queryParam("page", 3));
      await expect(page.locator("#next-pages")).toBeDisabled();
      await expect(page.locator("#last-page")).toBeDisabled();
    });

    await test.step("Previous, first and last return the same rows each time", async () => {
      const previous = await loadQuestionnaireListPage(
        page,
        () => page.locator("#prev-pages").click(),
        fixtureQuery(PAGE_SIZE),
      );
      expect(previous.ids).toEqual(pages[1].ids);

      const first = await loadQuestionnaireListPage(
        page,
        () => page.locator("#first-page").click(),
        fixtureQuery(0),
      );
      expect(first.ids).toEqual(pages[0].ids);
      await expect(page.locator("#first-page")).toBeDisabled();
      await expect(page.locator("#prev-pages")).toBeDisabled();

      const last = await loadQuestionnaireListPage(
        page,
        () => page.locator("#last-page").click(),
        fixtureQuery(2 * PAGE_SIZE),
      );
      expect(last.ids).toEqual(pages[2].ids);
    });

    await test.step("A reload keeps the page and its rows", async () => {
      const reloaded = await loadQuestionnaireListPage(
        page,
        () => page.reload(),
        fixtureQuery(2 * PAGE_SIZE),
      );
      expect(reloaded.ids).toEqual(pages[2].ids);
      await expect(page).toHaveURL(queryParam("page", 3));
    });
  });

  test("subject type filter from page 2 starts over and paginates only that type", async ({
    page,
  }) => {
    await test.step("Open page 2 of the fixtures", async () => {
      await openFixturePage(page, 2);
    });

    await test.step("The filter offers every admin subject type", async () => {
      await page
        .locator('[data-slot="filter-select"]')
        .getByRole("button")
        .filter({ hasText: "Subject Type" })
        .click();
      await expect(page.getByRole("menuitemradio")).toHaveText([
        "All",
        "Patient",
        "Encounter",
        "Referral",
        "Location",
        "Device",
        "Facility",
      ]);
      await page.keyboard.press("Escape");
    });

    const encounterPages: QuestionnaireListResult[] = [];

    await test.step("Encounter resets to page 1 and lists encounter rows only", async () => {
      const first = await loadQuestionnaireListPage(
        page,
        () => selectQuestionnaireSubjectType(page, "Encounter"),
        fixtureQuery(0, { subject_type: "encounter" }),
      );
      expect(first.count).toBe(ADMIN_LIST_ENCOUNTER_COUNT);
      await expect(page).toHaveURL(queryParam("page", 1));
      await expect(page).toHaveURL(queryParam("subject_type", "encounter"));
      await expect(subjectTypeCells(page)).toHaveText(
        Array(PAGE_SIZE).fill("Encounter"),
      );
      expectNoRepeatedRows([], first);
      encounterPages.push(first);
    });

    await test.step("Page 2 of the filtered list holds the remaining encounter rows", async () => {
      const second = await loadQuestionnaireListPage(
        page,
        () => page.locator("#page-2").click(),
        fixtureQuery(PAGE_SIZE, { subject_type: "encounter" }),
      );
      await expect(subjectTypeCells(page)).toHaveText(
        Array(ADMIN_LIST_ENCOUNTER_COUNT - PAGE_SIZE).fill("Encounter"),
      );
      expectNoRepeatedRows(encounterPages, second);
      encounterPages.push(second);
      expect(sortedTitles(encounterPages)).toEqual(ENCOUNTER_TITLES);
    });

    await test.step("Patient from page 2 fits one page, so pagination hides", async () => {
      const patient = await loadQuestionnaireListPage(
        page,
        () => selectQuestionnaireSubjectType(page, "Patient"),
        fixtureQuery(0, { subject_type: "patient" }),
      );
      expect(patient.count).toBe(PATIENT_TITLES.length);
      expect([...patient.titles].sort()).toEqual(PATIENT_TITLES);
      await expect(subjectTypeCells(page)).toHaveText(
        Array(PATIENT_TITLES.length).fill("Patient"),
      );
      await expect(page).toHaveURL(queryParam("page", 1));
      await expect(page.locator("#page-2")).toHaveCount(0);
    });

    await test.step("All clears the filter", async () => {
      const all = await loadQuestionnaireListPage(
        page,
        () => selectQuestionnaireSubjectType(page, "All"),
        fixtureQuery(0),
      );
      expect(all.count).toBe(ADMIN_LIST_FIXTURE_COUNT);
      await expect(page).not.toHaveURL(/subject_type=/);
    });
  });

  test("search and status changes from a later page start over on page 1", async ({
    page,
  }) => {
    const search = page.getByPlaceholder("Search Questionnaires");

    await test.step("Searching from page 3 finds the row on page 1", async () => {
      await openFixturePage(page, 3);
      const title = `${ADMIN_LIST_TITLE_PREFIX} 007`;
      const result = await loadQuestionnaireListPage(
        page,
        () => search.fill(title),
        fixtureQuery(0, { title }),
      );
      expect(result.titles).toEqual([title]);
      await expect(page).toHaveURL(queryParam("page", 1));
    });

    await test.step("Clearing the search back to the prefix lists 32 again", async () => {
      const result = await loadQuestionnaireListPage(
        page,
        () => search.fill(ADMIN_LIST_TITLE_PREFIX),
        fixtureQuery(0),
      );
      expect(result.count).toBe(ADMIN_LIST_FIXTURE_COUNT);
      await loadQuestionnaireListPage(
        page,
        () => page.locator("#page-2").click(),
        fixtureQuery(PAGE_SIZE),
      );
    });

    await test.step("Active from page 2 starts over and has none of the drafts", async () => {
      const response = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname.endsWith("/questionnaire/") &&
          url.searchParams.get("status") === "active" &&
          url.searchParams.get("offset") === "0"
        );
      });
      await selectQuestionnaireStatusTab(page, "Active");
      await response;
      await expect(page.getByText("No questionnaires found")).toBeVisible();
      await expect(page).toHaveURL(queryParam("page", 1));
      await expect(page).toHaveURL(queryParam("status", "active"));
    });

    await test.step("Draft brings back page 1 of the fixtures", async () => {
      const result = await loadQuestionnaireListPage(
        page,
        () => selectQuestionnaireStatusTab(page, "Draft"),
        fixtureQuery(0),
      );
      expect(result.titles).toHaveLength(PAGE_SIZE);
    });
  });

  test("See Details shows only on the hovered row and opens it from page 2", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const rows = questionnaireListRows(page);
    const seeDetails = page.getByRole("button", { name: "See Details" });
    let secondPage: QuestionnaireListResult;

    await test.step("Every row has a hidden See Details button", async () => {
      secondPage = await openFixturePage(page, 2);
      await page.mouse.move(0, 0);
      await expect(
        rows.getByRole("button", { name: "See Details", includeHidden: true }),
      ).toHaveCount(PAGE_SIZE);
      await expect(seeDetails).toHaveCount(0);
    });

    const rowFor = (title: string) =>
      rows.filter({
        has: page.getByRole("cell", { name: title, exact: true }),
      });

    await test.step("Hovering a row shows only that row's button", async () => {
      const first = rowFor(secondPage.titles[0]);
      await first.hover();
      await expect(
        first.getByRole("button", { name: "See Details" }),
      ).toBeVisible();
      await expect(seeDetails).toHaveCount(1);

      const last = rowFor(secondPage.titles.at(-1)!);
      await last.hover();
      await expect(
        last.getByRole("button", { name: "See Details" }),
      ).toBeVisible();
      await expect(
        first.getByRole("button", { name: "See Details" }),
      ).toBeHidden();
      await expect(seeDetails).toHaveCount(1);
    });

    await test.step("Moving off the table hides it again", async () => {
      await page.mouse.move(0, 0);
      await expect(seeDetails).toHaveCount(0);
    });

    await test.step("See Details opens the hovered questionnaire", async () => {
      const index = 3;
      const row = rowFor(secondPage.titles[index]);
      await row.hover();
      await row.getByRole("button", { name: "See Details" }).click();
      await expect(page).toHaveURL(
        atPath(`${LIST_PATH}/${secondPage.ids[index]}`),
      );
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        secondPage.titles[index],
      );
    });

    await test.step("Browser back returns to the same rows of page 2", async () => {
      const back = await loadQuestionnaireListPage(
        page,
        () => page.goBack(),
        fixtureQuery(PAGE_SIZE),
      );
      expect(back.ids).toEqual(secondPage.ids);
      await expect(page).toHaveURL(queryParam("page", 2));
    });
  });

  test("Create Questionnaire from page 2 opens the create form and Cancel returns to page 2", async ({
    page,
  }) => {
    let secondPage: QuestionnaireListResult;

    await test.step("Open page 2 of the fixtures", async () => {
      secondPage = await openFixturePage(page, 2);
    });

    await test.step("Create Questionnaire opens an empty create form", async () => {
      await page
        .getByRole("button", { name: "Create Questionnaire", exact: true })
        .click();
      await expect(page).toHaveURL(`${LIST_PATH}/new`);
      await expect(
        page.getByRole("heading", {
          name: "Create Questionnaire",
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        "",
      );
      await expect(
        page
          .getByRole("radiogroup", { name: "Status" })
          .getByRole("radio", { name: "Draft", exact: true }),
      ).toBeChecked();
    });

    await test.step("Cancel comes back to the same page of the list", async () => {
      const back = await loadQuestionnaireListPage(
        page,
        () => page.getByRole("button", { name: "Cancel", exact: true }).click(),
        fixtureQuery(PAGE_SIZE),
      );
      expect(back.ids).toEqual(secondPage.ids);
      await expect(page).toHaveURL(queryParam("page", 2));
    });
  });

  test("the sidebar opens the list, and the list keeps working with it collapsed", async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([
      { name: "sidebar:state", value: "true", url: baseURL! },
    ]);
    await page.setViewportSize({ width: 1280, height: 900 });
    const navigation = page.locator('[data-sidebar="sidebar"]');
    const questionnairesLink = navigation.getByRole("link", {
      name: "Questionnaires",
      exact: true,
    });
    const toggle = page
      .getByRole("button", {
        name: "Toggle Sidebar",
        exact: true,
        includeHidden: true,
      })
      .and(page.locator('[data-sidebar="trigger"]:visible'));
    const sidebarState = page.locator("[data-app-sidebar-pinned]");
    const contentLeft = () =>
      page
        .locator("#pages")
        .evaluate((element) => element.getBoundingClientRect().left);
    let secondPage: QuestionnaireListResult;

    await test.step("The sidebar's Questionnaires link opens the list", async () => {
      await page.goto("/admin/valuesets");
      await questionnairesLink.click();
      await expect(page).toHaveURL(atPath(LIST_PATH));
      await expect(
        page.getByRole("heading", { name: "Questionnaires", exact: true }),
      ).toBeVisible();
      await expect(questionnairesLink).toHaveAttribute("aria-current", "page");
      await expect(page).toHaveURL(queryParam("status", "active"));
    });

    await test.step("Go to page 2 of the fixtures", async () => {
      await loadQuestionnaireListPage(
        page,
        async () => {
          await selectQuestionnaireStatusTab(page, "Draft");
          await page
            .getByPlaceholder("Search Questionnaires")
            .fill(ADMIN_LIST_TITLE_PREFIX);
        },
        fixtureQuery(0),
      );
      secondPage = await loadQuestionnaireListPage(
        page,
        () => page.locator("#page-2").click(),
        fixtureQuery(PAGE_SIZE),
      );
    });

    await test.step("Collapsing hides the sidebar and widens the same rows", async () => {
      const pinnedLeft = await contentLeft();
      await toggle.click();
      await page.mouse.move(900, 700);
      await expect(sidebarState).toHaveAttribute(
        "data-app-sidebar-pinned",
        "false",
      );
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(navigation).toBeHidden();
      await expect.poll(contentLeft).toBeLessThan(pinnedLeft - 100);
      await expect(questionnaireListTitles(page)).toHaveText(secondPage.titles);
    });

    await test.step("Pagination and filters work while it stays collapsed", async () => {
      await loadQuestionnaireListPage(
        page,
        () => page.locator("#page-3").click(),
        fixtureQuery(2 * PAGE_SIZE),
      );
      await loadQuestionnaireListPage(
        page,
        () => selectQuestionnaireSubjectType(page, "Encounter"),
        fixtureQuery(0, { subject_type: "encounter" }),
      );
      await expect(sidebarState).toHaveAttribute(
        "data-app-sidebar-pinned",
        "false",
      );
      await expect(navigation).toBeHidden();
    });

    await test.step("Expanding brings the sidebar back on the list", async () => {
      const collapsedLeft = await contentLeft();
      await toggle.click();
      await page.mouse.move(900, 700);
      await expect(sidebarState).toHaveAttribute(
        "data-app-sidebar-pinned",
        "true",
      );
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(navigation).toBeInViewport({ ratio: 1 });
      await expect(questionnairesLink).toHaveAttribute("aria-current", "page");
      await expect.poll(contentLeft).toBeGreaterThan(collapsedLeft + 100);
      await expect(questionnaireListTitles(page)).toHaveCount(PAGE_SIZE);
    });
  });
});
