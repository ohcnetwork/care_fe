import { faker } from "@faker-js/faker";
import { expect, test, type APIRequestContext, type Page } from "tests/test";

import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  queryParam,
  recordApiQueries,
  waitForApiList,
  withSearch,
} from "tests/helper/searchParams";

test.use({ storageState: "tests/.auth/user.json" });

// The child organizations of a government organization read their query
// string with a typed search schema (`adminOrganizationListSearch` in
// `src/lib/router/search/admin.ts`).

const searchBox = (page: Page) =>
  page.getByRole("textbox", { name: "Search by department/team name" });

/**
 * The oldest root government organization (a fixture). Read from the API, so
 * each test loads the app once: a cold start of the coverage build can take
 * most of a 10 s wait on a busy CI runner.
 */
async function firstOrganizationId(request: APIRequestContext) {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/organization/?parent=&org_type=govt&limit=1`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok()).toBeTruthy();
  const { results } = (await response.json()) as { results: { id: string }[] };
  expect(results.length).toBeGreaterThan(0);
  return results[0].id;
}

test.describe("Government organization search params", () => {
  const listPath = "/admin/organizations/govt";

  test("writes the search to the URL and the API request", async ({
    page,
    request: api,
  }) => {
    const organizationId = await firstOrganizationId(api);
    const searchText = faker.string.alpha({ length: 8, casing: "lower" });
    await page.goto(`${listPath}/${organizationId}`);
    await expect(searchBox(page)).toBeVisible();
    const request = waitForApiList(
      page,
      "/organization/",
      (params) =>
        params.get("parent") === organizationId &&
        params.get("name") === searchText,
    );
    await searchBox(page).fill(searchText);
    await request;

    await expect(page).toHaveURL(queryParam("search", searchText));
  });

  test("restores the search of an organization from a bookmarked URL", async ({
    page,
    request,
  }) => {
    const organizationId = await firstOrganizationId(request);

    const searchText = faker.string.alpha({ length: 8, casing: "lower" });
    const api = recordApiQueries(page);
    await page.goto(
      withSearch(`${listPath}/${organizationId}`, {
        search: searchText,
        page: "abc",
      }),
    );

    await expect(searchBox(page)).toHaveValue(searchText);
    await api.expectSent(
      "/organization/",
      (params) =>
        params.get("parent") === organizationId &&
        params.get("name") === searchText &&
        params.get("offset") === "0",
    );
    api.expectNotSent("abc");
  });
});
