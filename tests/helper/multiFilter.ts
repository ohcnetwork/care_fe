import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The row of a selected filter. Compact toolbars list these rows only in the
 * Active filters popover, so check a selected one with
 * expectSelectedMultiFilter; this locator alone suits `toBeHidden`.
 */
export function selectedMultiFilterBar(page: Page, label: RegExp) {
  return page.getByRole("group", { name: label });
}

/** The Filters button of a compact toolbar, which opens Active filters. */
function activeFiltersButton(page: Page) {
  return page.getByRole("button", { name: /^filters\b/i });
}

/**
 * Checks that a compact toolbar has no filter selected: it shows no Filters
 * button. Waits for the toolbar first, so one not yet on screen can't pass.
 */
export async function expectNoSelectedMultiFilters(page: Page) {
  await expect(
    page.getByRole("group", { name: "Filters", exact: true }),
  ).toBeVisible();
  await expect(activeFiltersButton(page)).toBeHidden();
}

/** Opens Active filters, waiting for the toolbar to show the selection. */
async function openActiveFilters(page: Page) {
  const summary = activeFiltersButton(page);
  if ((await summary.getAttribute("aria-expanded")) !== "true") {
    await summary.click();
  }
}

/**
 * Checks that a filter is selected and, if given, the values its row shows.
 * Opens Active filters to read the row, and closes it again when it was
 * closed.
 */
export async function expectSelectedMultiFilter(
  page: Page,
  label: RegExp,
  ...values: (string | RegExp)[]
) {
  const summary = activeFiltersButton(page);
  const wasOpen = (await summary.getAttribute("aria-expanded")) === "true";
  if (!wasOpen) await summary.click();
  const bar = selectedMultiFilterBar(page, label);
  await expect(bar).toBeVisible();
  for (const value of values) await expect(bar).toContainText(value);
  if (!wasOpen) {
    await page.keyboard.press("Escape");
    // The popover fades out: wait until it has gone, or its own Add Filter
    // button doubles the toolbar's for the next openMultiFilter.
    await expect(bar).toBeHidden();
  }
}

export async function clearSelectedMultiFilter(page: Page, label: RegExp) {
  await page.keyboard.press("Escape");
  await openActiveFilters(page);
  const removeFilter = { name: "Remove filter", exact: true };
  const bar = selectedMultiFilterBar(page, label);
  await bar.getByRole("button", removeFilter).click();
  // Its row goes while Active filters is still open, if other filters remain.
  await expect(bar).toBeHidden();
  // Active filters stays open while other filters remain: close it and wait
  // until it has gone, or its Add Filter button doubles the toolbar's.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", removeFilter)).toHaveCount(0);
}

export async function clearAllMultiFilters(page: Page) {
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Clear all filters", exact: true })
    .click();
}

export async function openMultiFilter(
  page: Page,
  filterName: RegExp,
  scope: Page | Locator = page,
) {
  await scope.getByRole("button", { name: /^(?:add )?filter$/i }).click();
  await page.getByRole("option", { name: filterName }).click();
}

/** Picks one option of a list filter (status, type, method) and closes it. */
export async function applyOptionFilter(
  page: Page,
  filterName: RegExp,
  optionName: RegExp,
) {
  await openMultiFilter(page, filterName);
  // Compact toolbars use the picker menu's choice rows; others use options.
  await page
    .getByRole("option", { name: optionName })
    .or(page.getByRole("menuitemradio", { name: optionName }))
    .or(page.getByRole("menuitemcheckbox", { name: optionName }))
    .click();
  await page.keyboard.press("Escape");
}

export async function applyDateFilterPreset(
  page: Page,
  filterName: RegExp,
  presetName: RegExp,
) {
  await openMultiFilter(page, filterName);
  await page.getByRole("menuitem", { name: presetName }).click();
  await page.keyboard.press("Escape");
}

/** Fills a date filter's custom range (YYYY-MM-DD) without applying it. */
export async function fillCustomDateFilterRange(
  page: Page,
  filterName: RegExp,
  after: string,
  before: string,
) {
  await openMultiFilter(page, filterName);
  await page.getByRole("menuitem", { name: /custom date range/i }).click();

  const dateInputs = page.locator('[data-slot="date-range-picker"] input');
  const localFormat = (date: string) => date.split("-").reverse().join("/");
  await dateInputs.first().fill(localFormat(after));
  await dateInputs.nth(1).fill(localFormat(before));
}

export async function applyCustomDateFilterRange(
  page: Page,
  filterName: RegExp,
  after: string,
  before: string,
) {
  await fillCustomDateFilterRange(page, filterName, after, before);
  await page.getByRole("button", { name: /^apply$/i }).click();
  await page.keyboard.press("Escape");
}

/**
 * Picks a person in a facility user filter by searching for them. Unlike
 * "Mine", which is offered only when the signed-in user is among the first 20
 * users the filter loads, this works however many users the facility has.
 */
export async function applyFacilityUserFilter(
  page: Page,
  filterName: RegExp,
  search: string,
  userName: RegExp,
) {
  await openMultiFilter(page, filterName);
  await page.getByPlaceholder("Search users...").fill(search);
  await page.getByRole("menuitemradio", { name: userName }).click();
  await page.keyboard.press("Escape");
  await expectSelectedMultiFilter(page, filterName);
}
