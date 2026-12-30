import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "tests/test";

import { governmentOrganizationIdByName } from "tests/helper/governmentOrganization";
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

test.describe("Government organization search params", () => {
  const listPath = "/admin/organizations/govt";

  // Kerala, the fixture state. Other specs add and delete organizations at
  // the top level while this runs, so the first one listed may be gone by
  // the time its page opens.
  const stateOrganizationId = () => governmentOrganizationIdByName("Kerala");

  test("writes the search to the URL and the API request", async ({ page }) => {
    const organizationId = await stateOrganizationId();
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
  }) => {
    const organizationId = await stateOrganizationId();

    const searchText = faker.string.alpha({ length: 8, casing: "lower" });
    const api = recordApiQueries(page);
    const request = waitForApiList(
      page,
      "/organization/",
      (params) =>
        params.get("parent") === organizationId &&
        params.get("name") === searchText &&
        params.get("offset") === "0",
    );
    await page.goto(
      withSearch(`${listPath}/${organizationId}`, {
        search: searchText,
        page: "abc",
      }),
    );
    await request;

    await expect(searchBox(page)).toHaveValue(searchText);
    api.expectNotSent("abc");
  });
});
