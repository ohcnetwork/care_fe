import { faker } from "@faker-js/faker";
import { expect, type Page } from "@playwright/test";

import { waitForApiList } from "tests/helper/searchParams";
import { expectToast, selectFromValueSet } from "tests/helper/ui";

export interface SeededObservationDefinition {
  title: string;
  /** The slug the create form derives from the title. */
  slug: string;
  description: string;
  /** The code of the LOINC concept selected on the create form, e.g. "71388-1". */
  code: string;
}

export function observationDefinitionListPath(facilityId: string): string {
  return `/facility/${facilityId}/settings/observation_definitions`;
}

/**
 * Creates an observation definition through the real create form and leaves
 * the page on the list it redirects to.
 *
 * The title is generated so that the auto-derived slug satisfies
 * `SLUG_VALUE_PATTERN` and the 5-50 character bounds.
 */
export async function createObservationDefinition(
  page: Page,
  facilityId: string,
): Promise<SeededObservationDefinition> {
  const title = `obs ${faker.string.alphanumeric({
    length: 10,
    casing: "lower",
  })}`;
  const slug = title.replace(" ", "-");
  const description = `Seeded by Playwright ${faker.lorem.sentence()}`;

  await page.goto(`${observationDefinitionListPath(facilityId)}/new`);

  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.getByRole("textbox", { name: "Description" }).fill(description);

  await page.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Laboratory" }).first().click();

  await page.getByRole("combobox", { name: "Data Type" }).click();
  await page.getByRole("option", { name: "Quantity" }).first().click();

  const codePicker = page.getByRole("combobox", { name: "LOINC Code" });
  await selectFromValueSet(page, codePicker, { search: "procedure" });
  // The picker renders "<display> (<code>)". The display is the synonym that
  // best matched the search term, so only the code is stable enough to assert.
  const pickerText = (await codePicker.innerText()).trim();
  const codeMatch = pickerText.match(/\(([^()]+)\)\s*$/);
  if (!codeMatch) {
    throw new Error(`No LOINC code in the picker text "${pickerText}"`);
  }
  const code = codeMatch[1];

  // The slug is derived from the title, so it must already be valid.
  await expect(page.getByRole("textbox", { name: "Slug" })).toHaveValue(slug);

  const created = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/observation_definition/"),
  );
  await page.getByRole("button", { name: "Create", exact: true }).click();
  expect((await created).ok()).toBe(true);

  await expectToast(page, "Observation definition created successfully");
  await expect(page).toHaveURL(/\/observation_definitions(\?|$)/);

  return { title, slug, description, code };
}

/**
 * Searches the list for `title` and returns the row that holds it. The list
 * pages at 15 and defaults to the active definitions, so always search first.
 */
export async function findDefinitionRow(page: Page, title: string) {
  const search = page.getByPlaceholder("Search definitions");
  const listed = waitForApiList(
    page,
    "/observation_definition/",
    (params) => params.get("title") === title,
  );
  await search.fill(title);
  await listed;

  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toHaveCount(1);
  return row;
}

/** Opens the detail page of `title` from the list and waits for it to render. */
export async function openDefinitionDetail(
  page: Page,
  facilityId: string,
  title: string,
) {
  await page.goto(observationDefinitionListPath(facilityId));
  const row = await findDefinitionRow(page, title);
  await row.getByRole("link", { name: "View" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
}
