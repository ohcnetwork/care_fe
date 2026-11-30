import { expect, test, type Page, type Request } from "@playwright/test";
import {
  ADMIN_LIST_TITLE_PREFIX,
  expectNoRepeatedRows,
  loadQuestionnaireListPage,
  questionnaireListTitles,
  type QuestionnaireListResult,
} from "tests/helper/questionnaireV2";
import { queryParam, withSearch } from "tests/helper/searchParams";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * What the admin list shows between two pages of the `E2E Admin List`
 * fixtures. The pagination spec checks each page once it settles; these
 * check the moments in between — loading and cached pages, and replies that
 * arrive late. Read-only.
 */

const LIST_PATH = "/admin/questionnaires";
const PAGE_SIZE = 15;

/** The list request of the fixtures on the page at `offset`. */
function fixtureQuery(offset: number) {
  return {
    status: "draft",
    title: ADMIN_LIST_TITLE_PREFIX,
    limit: String(PAGE_SIZE),
    offset: String(offset),
    subject_type: null,
  };
}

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

/**
 * Holds the next list request for the page at `offset` until `release` is
 * called, so a test can look at the page while that request is in flight.
 * `requested` resolves once the page has sent it.
 */
async function holdListRequest(page: Page, offset: number) {
  const params = fixtureQuery(offset);
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let sent!: (request: Request) => void;
  const requested = new Promise<Request>((resolve) => {
    sent = resolve;
  });
  await page.route(
    (url) =>
      url.pathname.endsWith("/questionnaire/") &&
      Object.entries(params).every(([key, value]) =>
        value === null
          ? !url.searchParams.has(key)
          : url.searchParams.get(key) === value,
      ),
    async (route) => {
      sent(route.request());
      await released;
      // The page may have cancelled the request meanwhile.
      await route.continue().catch(() => {});
    },
    { times: 1 },
  );
  return { release, requested };
}

/**
 * Starts recording the list's title column on every DOM change, so a row
 * that shows for a single frame is still caught. Returns a reader for the
 * recorded renders (consecutive duplicates dropped).
 */
async function recordListRenders(page: Page) {
  await page.evaluate(() => {
    const state = window as unknown as {
      __listRenders?: { observer: MutationObserver; renders: string[][] };
    };
    state.__listRenders?.observer.disconnect();
    const renders: string[][] = [];
    const read = () => {
      const titles = Array.from(
        document.querySelectorAll('[data-slot="table-body"] tr td:first-child'),
        (cell) => (cell.textContent ?? "").trim(),
      );
      const last = renders[renders.length - 1];
      if (!last || last.join("\n") !== titles.join("\n")) renders.push(titles);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    state.__listRenders = { observer, renders };
  });
  return () =>
    page.evaluate(
      () =>
        (window as unknown as { __listRenders: { renders: string[][] } })
          .__listRenders.renders,
    );
}

/**
 * Counts, in the page, the list responses for the page at `offset` whose
 * body the app has read. The app reads a body before it can render it, so
 * this tells when a late response has reached the app. Wraps `fetch`, so
 * install it before the request is sent.
 */
async function countListBodyReads(page: Page, offset: number) {
  await page.evaluate((offset) => {
    const state = window as unknown as { __listBodyReads: number };
    state.__listBodyReads = 0;
    const fetch = window.fetch;
    window.fetch = async (input, init) => {
      const response = await fetch(input, init);
      const url = new URL(
        typeof input === "string" || input instanceof URL ? input : input.url,
        location.href,
      );
      if (
        url.pathname.endsWith("/questionnaire/") &&
        url.searchParams.get("offset") === String(offset)
      ) {
        for (const method of ["json", "text"] as const) {
          const read = response[method].bind(response);
          Object.defineProperty(response, method, {
            value: () =>
              read().finally(() => {
                state.__listBodyReads++;
              }),
          });
        }
      }
      return response;
    };
  }, offset);
  return () =>
    page.evaluate(
      () => (window as unknown as { __listBodyReads: number }).__listBodyReads,
    );
}

/**
 * Lets the page finish what a response it has read queues: query updates
 * notify on a task, and React commits within the next frames.
 */
async function settle(page: Page) {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
  for (let frame = 0; frame < 2; frame++) {
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(resolve)),
    );
  }
}

/**
 * Once the list has changed away from `previous`, none of its rows may
 * render again — neither mixed into the next page nor flashing back.
 */
function expectPreviousRowsNeverReturn(
  renders: string[][],
  previous: QuestionnaireListResult,
) {
  const previousKey = previous.titles.join("\n");
  const changedAt = renders.findIndex(
    (titles) => titles.join("\n") !== previousKey,
  );
  expect(changedAt, "the list never changed").toBeGreaterThan(-1);
  expectNeverRendered(renders.slice(changedAt), previous.titles);
}

/** No recorded render may show any of `titles`. */
function expectNeverRendered(renders: string[][], titles: string[]) {
  const shown = renders.filter((rendered) =>
    rendered.some((title) => titles.includes(title)),
  );
  expect(shown, `renders that showed any of: ${titles.join(", ")}`).toEqual([]);
}

/** Title cells showing any of `titles`. */
function cellsShowing(page: Page, titles: string[]) {
  return questionnaireListTitles(page).filter({
    hasText: new RegExp(
      `^(${titles.map((title) => title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`,
    ),
  });
}

test.describe("Questionnaire list page transitions", () => {
  test("page 2 never shows page 1's rows while loading, and back on page 1 never shows page 2's", async ({
    page,
  }) => {
    let firstPage: QuestionnaireListResult;
    let secondPage: QuestionnaireListResult;

    await test.step("Open page 1 of the admin list fixtures", async () => {
      firstPage = await openFixturePage(page, 1);
    });

    await test.step("While page 2 loads, none of page 1's rows stay on screen", async () => {
      const held = await holdListRequest(page, PAGE_SIZE);
      const renders = await recordListRenders(page);
      await page.locator("#page-2").click();
      await expect(page).toHaveURL(queryParam("page", 2));
      await held.requested;
      // The page 2 request is held, so anything on screen now comes from a
      // cache or the previous page — page 1's rows must be gone.
      await expect(cellsShowing(page, firstPage.titles)).toHaveCount(0);
      secondPage = await loadQuestionnaireListPage(
        page,
        async () => held.release(),
        fixtureQuery(PAGE_SIZE),
      );
      expectNoRepeatedRows([firstPage], secondPage);
      expectPreviousRowsNeverReturn(await renders(), firstPage);
    });

    await test.step("Back on page 1 the cached rows are page 1's, never page 2's", async () => {
      const held = await holdListRequest(page, 0);
      const renders = await recordListRenders(page);
      await page.locator("#page-1").click();
      await expect(page).toHaveURL(queryParam("page", 1));
      await held.requested;
      // The refetch of page 1 is held: the rows shown are the cached page 1
      // (or a loading state), and none of them are page 2's.
      await expect(cellsShowing(page, secondPage.titles)).toHaveCount(0);
      const backOnFirst = await loadQuestionnaireListPage(
        page,
        async () => held.release(),
        fixtureQuery(0),
      );
      expect(backOnFirst.ids).toEqual(firstPage.ids);
      expectPreviousRowsNeverReturn(await renders(), secondPage);
    });
  });

  test("a late reply for a page left quickly never replaces the page clicked last", async ({
    page,
  }) => {
    const pages: QuestionnaireListResult[] = [];

    await test.step("Visit pages 1, 2 and 3 so each is cached", async () => {
      pages.push(await openFixturePage(page, 1));
      for (const listPage of [2, 3]) {
        pages.push(
          await loadQuestionnaireListPage(
            page,
            () => page.locator(`#page-${listPage}`).click(),
            fixtureQuery((listPage - 1) * PAGE_SIZE),
          ),
        );
      }
    });

    const held = await holdListRequest(page, PAGE_SIZE);
    const bodyReads = await countListBodyReads(page, PAGE_SIZE);

    await test.step("Page 2 shows its cached rows while its refresh is slow", async () => {
      await page.locator("#page-2").click();
      await expect(questionnaireListTitles(page)).toHaveText(pages[1].titles);
      await held.requested;
    });

    await test.step("Page 3 is clicked before page 2's refresh returns", async () => {
      const third = await loadQuestionnaireListPage(
        page,
        () => page.locator("#page-3").click(),
        fixtureQuery(2 * PAGE_SIZE),
      );
      expect(third.ids).toEqual(pages[2].ids);
    });

    await test.step("Page 2's late reply leaves page 3 on screen", async () => {
      const renders = await recordListRenders(page);
      held.release();
      const response = await (await held.requested).response();
      if (response) {
        // The page kept the request: wait until the app has read the late
        // body, then for what that queues, before reading the renders.
        await expect.poll(bodyReads).toBe(1);
        await settle(page);
      }
      // Otherwise (null) the page cancelled the request it no longer needs,
      // so no late reply can arrive and the renders so far are final.
      await expect(questionnaireListTitles(page)).toHaveText(pages[2].titles);
      await expect(page).toHaveURL(queryParam("page", 3));
      expectNeverRendered(await renders(), pages[1].titles);
    });
  });
});
