import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The requirement pickers of the activity definition form, which list the
 * facility's Active specimen and observation definitions (the form filters
 * them by `status=active`). Specs that retire a definition use this to check
 * that the picker stops offering it.
 */
export type RequirementKind = "specimen" | "observation";

const PICKERS: Record<RequirementKind, { trigger: string; apiPath: string }> = {
  specimen: {
    trigger: "Select Specimen Requirements",
    apiPath: "/specimen_definition/",
  },
  observation: {
    trigger: "Select Observation Requirements",
    apiPath: "/observation_definition/",
  },
};

/**
 * Opens the new activity definition form, searches one requirement picker
 * for `title` and waits for the search results. Returns the picker's option
 * for that title: expect it visible when the definition is offered, or a
 * count of 0 when it is not.
 */
export async function searchRequirementPicker(
  page: Page,
  facilityId: string,
  kind: RequirementKind,
  title: string,
): Promise<Locator> {
  const { trigger, apiPath } = PICKERS[kind];
  await page.goto(`/facility/${facilityId}/settings/activity_definitions/new`);
  await page.getByRole("combobox").filter({ hasText: trigger }).click();

  const search = page.getByRole("combobox", { name: "Search", exact: true });
  await expect(search).toBeVisible();
  const results = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname.endsWith(apiPath) &&
      url.searchParams.get("title") === title &&
      url.searchParams.get("status") === "active"
    );
  });
  await search.fill(title);
  expect((await results).ok()).toBe(true);
  return page.getByRole("option", { name: title, exact: true });
}
