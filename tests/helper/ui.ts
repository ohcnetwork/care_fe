import { expect, type Locator, type Page } from "tests/test";

/** The button that opens the location tree select (single or multi). */
export const locationTrigger = (scope: Page | Locator) =>
  scope.getByRole("button", { name: /select location/i });

const locationSearchBox = (page: Page) =>
  page.getByRole("combobox", { name: /search locations/i });

/**
 * Picks a location in a multi-select location tree. Without `search` it picks
 * the `itemIndex`-th enabled location; with it, the location named `search`.
 */
export async function selectFromLocationMultiSelect(
  page: Page,
  trigger: Locator,
  {
    search,
    itemIndex = 0,
    closeAfterSelect = true,
  }: { search?: string; itemIndex?: number; closeAfterSelect?: boolean } = {},
) {
  await trigger.waitFor({ state: "visible" });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();

  if (search) await locationSearchBox(page).fill(search);

  const checkboxes = page
    .getByRole("tree")
    .getByRole(
      "checkbox",
      search ? { name: search, exact: true } : { disabled: false },
    );
  const checkbox = checkboxes.nth(itemIndex);
  await checkbox.waitFor({ state: "visible" });
  if (!(await checkbox.isChecked())) await checkbox.click();

  if (closeAfterSelect) {
    await page.getByRole("button", { name: /^Done\b/ }).click();
    await expect(locationSearchBox(page)).toBeHidden();
  }
}

/** Picks the location named `name` in a single-select location tree. */
export async function selectLocation(
  page: Page,
  trigger: Locator,
  name: string,
) {
  await trigger.click();
  await locationSearchBox(page).fill(name);
  // "My locations" repeats a match that is also in the full tree.
  await page.getByRole("radio", { name, exact: true }).first().click();
  await expect(locationSearchBox(page)).toBeHidden();
}

/**
 * Opens a combobox and clicks an option inside the popup that it opened.
 *
 * `page.getByRole("option").first()` is unsafe right after another select
 * closes: Radix keeps the closed listbox mounted while its exit animation
 * runs, so the query can resolve to a stale option from the previous picker,
 * which then unmounts and the click times out. Radix triggers point at their
 * popup with `aria-controls`, so scope the option query to that popup, and
 * wait for that popup to close before returning.
 *
 * @example
 * await selectComboboxOption(page.getByRole("combobox", { name: "Facility" }));
 * await selectComboboxOption(statusCombobox, { name: "Active", exact: true });
 */
export async function selectComboboxOption(
  trigger: Locator,
  { name, exact }: { name?: string | RegExp; exact?: boolean } = {},
): Promise<void> {
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(
    trigger,
    "combobox trigger has no aria-controls",
  ).toHaveAttribute("aria-controls", /.+/);
  const popupId = await trigger.getAttribute("aria-controls");
  const popup = trigger.page().locator(`[id="${popupId}"]`);
  const options =
    name === undefined
      ? popup.getByRole("option")
      : popup.getByRole("option", { name, exact });
  await options.first().click();
  // Wait on the popup, not the trigger: a trigger located by its placeholder
  // text stops matching once it shows the selection.
  await expect(popup).toBeHidden();
}

export async function closeAnyOpenPopovers(page: Page) {
  const poppers = page.locator("[data-radix-popper-content-wrapper]");
  for (let i = 0; i < 3; i += 1) {
    const visible = await poppers
      .first()
      .isVisible()
      .catch(() => false);
    if (!visible) break;
    await page.keyboard.press("Escape").catch(() => {});
    await poppers
      .first()
      .waitFor({ state: "hidden" })
      .catch(() => {});
  }
}

/**
 * Waits for the request a debounced picker search sends, matched by the
 * search term in its query string. Pickers name that parameter differently
 * (`title`, `name`, `search_text`), so any parameter may carry it. Start it
 * before typing; the debounce delays the request, so nothing is missed.
 */
function waitForSearchResponse(page: Page, search: string) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      [...new URL(response.url()).searchParams.values()].includes(search),
  );
}

interface SelectFromRequirementsOptions {
  search?: string;
  itemIndex?: number;
}

/**
 * Helper for RequirementsSelector component (multi-select with Plus buttons)
 *
 * This component uses a Command interface where each option has a Plus button that must be clicked.
 * It's used for specimen requirements, observation requirements, etc.
 *
 * Key behavior:
 * - Multi-select (doesn't auto-close)
 * - Each option has a Plus button (button:has(svg.lucide-plus))
 * - Shows selected items count in trigger
 *
 * @example
 * await selectFromRequirements(page, specimenTrigger, { itemIndex: 0 });
 */
export async function selectFromRequirements(
  page: Page,
  trigger: Locator,
  { search, itemIndex = 0 }: SelectFromRequirementsOptions = {},
) {
  await trigger.waitFor({ state: "visible" });
  await trigger.scrollIntoViewIfNeeded();

  // Close any existing popovers before opening
  await closeAnyOpenPopovers(page);

  await trigger.click();

  // Wait for the picker to open (could be dialog or popover)
  const dialog = page.getByRole("dialog").last();
  const hasDialog = await dialog.isVisible().catch(() => false);
  const popper = page.locator("[data-radix-popper-content-wrapper]").last();
  const scope = hasDialog ? dialog : popper;

  await scope.waitFor({ state: "visible" });

  // If search is provided, use the search input
  if (search) {
    const input = scope.locator('[data-slot="command-input"]').first();
    if (await input.isVisible().catch(() => false)) {
      await input.fill("");
      const searchResponse = waitForSearchResponse(page, search);
      await input.fill(search);
      await searchResponse;
    }
  }

  // Wait for options to load
  const options = scope.getByRole("option");
  await options.first().waitFor({ state: "visible" });

  const count = await options.count();
  if (count === 0) {
    throw new Error("No options found in requirements selector");
  }

  // Find the Plus button inside the option at the specified itemIndex
  const targetOption = options.nth(itemIndex);
  const plusButton = targetOption.locator("button:has(svg.lucide-plus)");

  // The picker stays open (multi-select) and lists each pick as a chip
  // with an X remove button at its top, so one more chip means it landed.
  const removeChipButtons = scope.locator("button:has(svg.lucide-x)");
  const chipsBefore = await removeChipButtons.count();

  // Wait for the plus button and click it
  await plusButton.waitFor({ state: "visible" });
  await plusButton.click();
  await expect(removeChipButtons).toHaveCount(chipsBefore + 1);
}

interface SelectFromValueSetOptions {
  search?: string;
  itemIndex?: number;
  tab?: "search" | "starred";
}

/**
 * One column of a ValueSetSearchContent picker: search results or starred.
 *
 * Scope option queries to a column. Both columns render role=option, and
 * the starred column stays mounted while a search is in flight, so an
 * unscoped query can resolve against a starred entry instead of a search
 * result. Each column's list is a cmdk group (role=group) and only the
 * starred one carries the "Starred" label. The search input's wrappers are
 * role=group too, so only groups inside the listbox count. While a search
 * is in flight the results column shows a spinner instead of its group, so
 * the search locator matches nothing until the results arrive.
 */
export function valueSetColumn(
  scope: Locator,
  column: "search" | "starred",
): Locator {
  const starredLabel = scope.page().getByText("Starred", { exact: true });
  const groups = scope.getByRole("listbox").getByRole("group");
  return column === "starred"
    ? groups.filter({ has: starredLabel })
    : groups.filter({ hasNot: starredLabel });
}

/**
 * Helper for ValueSetSelect component (single-select with search and favorites)
 *
 * This component uses ValueSetSearchContent: one Command list grouped into
 * Starred, Recently Used and Results. It's used for code selection like body
 * site, diagnostic codes, etc.
 *
 * Key behavior:
 * - Single selection (auto-closes after select)
 * - `tab: "starred"` picks from the Starred group; "search" from the others
 * - Options are directly clickable CommandItems
 * - Shows "Searching..." state while loading
 *
 * @example
 * await selectFromValueSet(page, codeTrigger, { search: "test", itemIndex: 0 });
 */
export async function selectFromValueSet(
  page: Page,
  trigger: Locator,
  { search, itemIndex = 0, tab = "search" }: SelectFromValueSetOptions = {},
) {
  await trigger.waitFor({ state: "visible" });
  await trigger.scrollIntoViewIfNeeded();

  // Close any existing popovers before opening
  await closeAnyOpenPopovers(page);

  await trigger.click();

  // Wait for the picker to open (could be dialog or popover)
  const dialog = page.getByRole("dialog").last();
  const hasDialog = await dialog.isVisible().catch(() => false);
  const popper = page.locator("[data-radix-popper-content-wrapper]").last();
  const scope = hasDialog ? dialog : popper;

  await scope.waitFor({ state: "visible" });

  // Switch tabs if needed (mainly for mobile, but won't hurt on desktop)
  if (tab === "starred") {
    const starredTab = scope.getByRole("tab", { name: /starred/i });
    if (await starredTab.isVisible().catch(() => false)) {
      await starredTab.click();
      await expect(starredTab).toHaveAttribute("aria-selected", "true");
    }
  }

  // If search is provided, use the search input
  if (search) {
    const input = scope.locator('[data-slot="command-input"]').first();
    if (await input.isVisible().catch(() => false)) {
      await input.fill("");
      await input.fill(search);

      // Wait for "Searching..." to appear and disappear
      const searching = scope.getByText(/searching/i);
      if (await searching.isVisible().catch(() => false)) {
        await searching.waitFor({ state: "hidden" });
      }
    }
  }

  const options = valueSetColumn(scope, tab).getByRole("option");
  await options.first().waitFor({ state: "visible" });

  const count = await options.count();
  if (count === 0) {
    throw new Error("No options found in value set selector");
  }

  // Click the option directly (not a button inside it)
  const targetOption = options.nth(itemIndex);
  await targetOption.click();

  // Auto-closes on selection, so wait for it to close
  await scope.waitFor({ state: "hidden" }).catch(() => {});
}

interface SelectFromCommandOptions {
  search?: string;
  itemIndex?: number;
}

/**
 * Generic helper for selecting from a Command component inside a Popover or Drawer.
 * This pattern is used by UserSelector, HealthcareServiceSelector, and other similar components.
 *
 * Key behavior:
 * - Single selection (auto-closes after select)
 * - Uses CommandInput with data-slot="command-input" for search
 * - Options are directly clickable CommandItems
 * - Works with both Popover (desktop) and Drawer (mobile)
 * - `search` must send a GET request carrying the term (a debounced
 *   server-side search, as both of the selectors above do)
 *
 * @example
 * await selectFromCommand(page, trigger, {
 *   search: "Search Term",
 *   itemIndex: 0
 * });
 */
export async function selectFromCommand(
  page: Page,
  trigger: Locator,
  { search, itemIndex = 0 }: SelectFromCommandOptions = {},
) {
  await trigger.waitFor({ state: "visible" });
  await trigger.scrollIntoViewIfNeeded();

  // Close any existing popovers before opening
  await closeAnyOpenPopovers(page);

  await trigger.click();

  // Wait for the picker to open (could be dialog or popover)
  const dialog = page.getByRole("dialog").last();
  const hasDialog = await dialog.isVisible().catch(() => false);
  const popper = page.locator("[data-radix-popper-content-wrapper]").last();
  const scope = hasDialog ? dialog : popper;

  await scope.waitFor({ state: "visible" });

  // If search is provided, use the search input
  if (search) {
    // Try finding by data-slot first (standard CommandInput), fallback to placeholder
    const input = scope.locator('[data-slot="command-input"]').first();
    const isInputVisible = await input.isVisible().catch(() => false);

    if (isInputVisible) {
      await input.fill("");
      const searchResponse = waitForSearchResponse(page, search);
      await input.fill(search);
      await searchResponse;
    } else {
      // Fallback for custom inputs
      const placeholderInput = scope.getByPlaceholder(/search/i).first();
      if (await placeholderInput.isVisible().catch(() => false)) {
        await placeholderInput.fill("");
        const searchResponse = waitForSearchResponse(page, search);
        await placeholderInput.fill(search);
        await searchResponse;
      }
    }
  }

  // Wait for options to load
  const options = scope.getByRole("option");
  await options.first().waitFor({ state: "visible" });

  const count = await options.count();
  if (count === 0) {
    throw new Error("No options found in command selector");
  }

  // Click the option directly
  const targetOption = options.nth(itemIndex);
  await targetOption.click();

  // Auto-closes on selection, so wait for it to close
  await scope.waitFor({ state: "hidden" }).catch(() => {});
}

interface SelectFromCategoryPickerOptions {
  search?: string;
  navigateCategories?: string[];
  itemIndex?: number;
  closeAfterSelect?: boolean;
}

/**
 * Helper for ResourceDefinitionCategoryPicker with hierarchical category navigation
 * This picker allows navigating through categories (folders) before selecting items
 *
 * @example
 * // Navigate by category names
 * await selectFromCategoryPicker(page, trigger, {
 *   navigateCategories: ["Lab Tests", "Blood Tests"],
 *   itemIndex: 0
 * });
 *
 * @example
 * // Search for an item directly (bypasses category navigation)
 * await selectFromCategoryPicker(page, trigger, {
 *   search: "Complete Blood Count",
 *   itemIndex: 0
 * });
 *
 * @example
 * // Auto-navigate if first item is a folder
 * await selectFromCategoryPicker(page, trigger, {
 *   itemIndex: 0  // If item at index 0 is a folder, it will auto-navigate into it
 * });
 */
export async function selectFromCategoryPicker(
  page: Page,
  trigger: Locator,
  {
    search,
    navigateCategories = [],
    itemIndex = 0,
    closeAfterSelect = false,
  }: SelectFromCategoryPickerOptions = {},
) {
  await trigger.waitFor({ state: "visible" });
  await trigger.scrollIntoViewIfNeeded();

  // Close any existing popovers before opening
  await closeAnyOpenPopovers(page);

  await trigger.click();

  // Wait for the picker to open (could be dialog or popover)
  const dialog = page.getByRole("dialog").last();
  const hasDialog = await dialog.isVisible().catch(() => false);
  const popper = page.locator("[data-radix-popper-content-wrapper]").last();
  const scope = hasDialog ? dialog : popper;

  await scope.waitFor({ state: "visible" });

  // Navigate through categories if specified
  for (const categoryTitle of navigateCategories) {
    // Wait for the category to appear
    const categoryItem = scope.getByRole("option", {
      name: new RegExp(categoryTitle, "i"),
    });
    await categoryItem.waitFor({ state: "attached" });
    await categoryItem.waitFor({ state: "visible" });
    await categoryItem.click();
  }

  // If search is provided, use search to filter items
  // This bypasses category navigation and searches across all items
  if (search) {
    const input = scope.locator('[data-slot="command-input"]').first();
    if (await input.isVisible().catch(() => false)) {
      await input.fill("");
      await input.fill(search);
    }
  }

  // Wait for items to load
  const items = scope.getByRole("option");
  await items.first().waitFor({ state: "attached" });
  await items.first().waitFor({ state: "visible" });

  const count = await items.count();
  if (count === 0) {
    throw new Error("No items found in category picker");
  }

  // Select item at itemIndex
  let targetItem = items.nth(itemIndex);
  await targetItem.waitFor({ state: "attached" });
  await targetItem.waitFor({ state: "visible" });

  // Check if the item has a chevron (indicates it's a folder/category)
  const hasChevron = await targetItem
    .locator("svg.lucide-chevron-right")
    .isVisible()
    .catch(() => false);

  if (hasChevron && navigateCategories.length === 0 && !search) {
    // If no categories specified and no search, but we found a folder, click into it first
    await targetItem.click();

    // Now select the item at itemIndex in this category
    const newItems = scope.getByRole("option");
    await newItems.first().waitFor({ state: "attached" });
    await newItems.first().waitFor({ state: "visible" });
    targetItem = newItems.nth(itemIndex);
    await targetItem.waitFor({ state: "attached" });
    await targetItem.waitFor({ state: "visible" });
  }

  // Ensure the item is stable and clickable
  await targetItem.scrollIntoViewIfNeeded();
  await targetItem.click();

  if (closeAfterSelect) {
    await page.keyboard.press("Escape");
    await scope.waitFor({ state: "hidden" }).catch(() => {});
  }
}

/**
 * Checks if a toast notification with the given text is visible
 * @param page - Playwright page object
 * @param text - Text to search for in the toast (can be string or RegExp)
 * @param options - Additional options for the toast check
 */
export async function expectToast(
  page: Page,
  text: string | RegExp,
  options: { timeout?: number } = {},
) {
  const toaster = page.locator(".toaster.group");
  // A repeated action can show the same toast twice.
  await expect(toaster.getByText(text).first()).toBeVisible(options);
}

/**
 * Asserts a toast is shown, then closes it and waits until it is gone.
 *
 * Use it when the same action (and so the same toast text) can follow in
 * the same test: a toast stays for seconds, so without closing it the next
 * assertion could match the earlier toast, or both of them.
 */
export async function expectAndDismissToast(page: Page, text: string | RegExp) {
  const toast = page.locator("li[data-sonner-toast]").filter({ hasText: text });
  await expect(toast).toBeVisible();
  // Best effort: the toast can auto-dismiss (4s) before the click lands.
  // The count check below is the real postcondition.
  await toast
    .getByRole("button", { name: "Close toast", exact: true })
    .click({ timeout: 2000 })
    .catch(() => {});
  await expect(toast).toHaveCount(0);
}

/**
 * Closes every toast on screen and waits until they are gone.
 *
 * Toasts stack over the page (on a phone, over the top bar), and Playwright
 * will not click an element that a toast covers. A real user closes them, so
 * call this before clicking something a toast can sit on.
 */
export async function dismissToasts(page: Page): Promise<void> {
  const closeButtons = page.getByRole("button", { name: "Close toast" });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const count = await closeButtons.count();
    if (count === 0) return;
    // The toast can auto-dismiss before the click lands; the count check
    // below is the real postcondition.
    await closeButtons
      .first()
      .click({ timeout: 2000 })
      .catch(() => {});
    // Sonner keeps a dismissed toast mounted through its exit animation;
    // wait until it unmounts so the next pass does not click it again.
    await expect.poll(() => closeButtons.count()).toBeLessThan(count);
  }
}

/**
 * Gets a card element by its title
 * @param page - Playwright page object
 * @param title - Card title to search for (can be string or RegExp)
 * @returns Locator for the card element
 */
export function getCardByTitle(page: Page, title: string | RegExp) {
  return page.locator('[data-slot="card"]').filter({
    has: page.locator('[data-slot="card-title"]', { hasText: title }),
  });
}

export async function clearFilter(page: Page) {
  await page
    .locator('[data-slot="filter-select"]')
    .getByRole("button")
    .first()
    .click();
  await page.getByRole("menuitemradio", { name: "All", exact: true }).click();
}

/**
 * Helper to select a value from a FilterSelect component
 * FilterSelect uses a radio dropdown with a button trigger that shows the label
 *
 * @param page - Playwright page object
 * @param label - The label text of the FilterSelect (e.g., "status", "category")
 * @param value - The value to select (will be matched case-insensitively)
 *
 * @example
 * await selectFromFilterSelect(page, "status", "active");
 * await selectFromFilterSelect(page, "category", "laboratory");
 */
export async function selectFromFilterSelect(
  page: Page,
  label: string | RegExp,
  value: string,
) {
  const filterSelect = page
    .locator('[data-slot="filter-select"]')
    .getByRole("button")
    .filter({ hasText: label })
    .first();
  await filterSelect.waitFor({ state: "visible" });
  await filterSelect.scrollIntoViewIfNeeded();
  await filterSelect.click();

  // Select the option by value (case-insensitive match)
  const option = page.getByRole("menuitemradio", {
    name: new RegExp(value, "i"),
  });
  await option.waitFor({ state: "visible" });
  await option.click();
}

/**
 * Apply a filter to a table view with navigation and filter selection
 * @param page - Playwright page object
 * @param url - Full URL to navigate to
 * @param filterLabel - Filter label regex (e.g., /status/i, /category/i)
 * @param filterValue - Value to filter by
 *
 * @example
 * await applyTableFilter(page, "/facility/123/settings/definitions", /status/i, "Active");
 */
export async function applyTableFilter(
  page: Page,
  url: string,
  filterLabel: RegExp,
  filterValue: string,
) {
  await page.goto(url);
  await clearFilter(page);
  await page.locator('[data-slot="table-body"]').waitFor({ state: "visible" });

  await selectFromFilterSelect(page, filterLabel, filterValue);
  // The trigger reads its value from the page URL, as the list query does,
  // so the render that shows the picked value also swaps the old rows for
  // the new filter's query: a loading skeleton (no table body) until its
  // results arrive. Once the trigger shows it, the table body waited for
  // below can only hold the filtered rows.
  const filterTrigger = page
    .locator('[data-slot="filter-select"]')
    .getByRole("button")
    .filter({ hasText: filterLabel })
    .first();
  await expect(filterTrigger).toContainText(new RegExp(filterValue, "i"));

  const tableBody = page.locator('[data-slot="table-body"]');
  await tableBody.waitFor({ state: "visible" });

  const tableBodyRows = tableBody.locator('[data-slot="table-row"]');
  await tableBodyRows.first().waitFor({ state: "visible" });
}

/**
 * Verify all badges in table match expected text and optionally verify specific row exists
 * @param page - Playwright page object
 * @param badgeText - Expected badge text to verify
 * @param specificRowText - Optional text to find specific row
 *
 * @example
 * await verifyTableBadges(page, "Active", "My Activity");
 * await verifyTableBadges(page, "Laboratory"); // Without specific row check
 */
export async function verifyTableBadges(
  page: Page,
  badgeText: string,
  specificRowText?: string,
) {
  const tableBody = page.locator('[data-slot="table-body"]');
  const tableBodyRows = tableBody.locator('[data-slot="table-row"]');
  const rowCount = await tableBodyRows.count();

  if (rowCount > 0) {
    const badges = tableBody
      .locator('[data-slot="badge"]')
      .filter({ hasText: badgeText });
    await expect(badges).toHaveCount(rowCount);
  }

  if (specificRowText) {
    const specificRow = page.locator('[data-slot="table-row"]', {
      hasText: specificRowText,
    });
    await expect(specificRow).toBeVisible();
  }
}

/**
 * Clicks on a tab that may be visible or hidden in a dropdown menu.
 * Handles responsive layouts where tabs can be moved to a menu.
 *
 * @param page - Playwright page instance
 * @param tabName - Name or regex pattern for the tab
 *
 * @example
 * ```typescript
 * await clickTabOrMenuItem(page, /service requests/i);
 * ```
 */
export async function clickTabOrMenuItem(
  page: Page,
  tabName: string | RegExp,
): Promise<void> {
  // Try to find as a visible tab first
  const tab = page.getByRole("tab", { name: tabName });
  const isTabVisible = await tab.isVisible().catch(() => false);

  if (isTabVisible) {
    await tab.click();
    return;
  }

  // If not visible as a tab, it might be in a dropdown menu
  const moreButton = page
    .locator('[data-slot="dropdown-menu-trigger"]')
    .filter({ hasText: /more/i })
    .first();

  const isMoreButtonVisible = await moreButton.isVisible().catch(() => false);

  if (isMoreButtonVisible) {
    await moreButton.click();

    // Wait for menu to open
    const menu = page.locator('[role="menu"]').first();
    await menu.waitFor({ state: "visible" });

    // Look for the specific menu item
    const menuItem = page.getByRole("menuitem", { name: tabName });
    await menuItem.waitFor({ state: "visible" });
    await menuItem.scrollIntoViewIfNeeded();
    await menuItem.click();
    return;
  }

  throw new Error(
    `Tab "${tabName}" not found as visible tab or in dropdown menu`,
  );
}

/**
 * Opens an overlay (sheet, dialog or alert dialog) from a dropdown menu item,
 * and asserts that the menu closes instead of staying open behind the overlay.
 *
 * A menu that stays open behind a modal overlay is hidden from the
 * accessibility tree, so `getByRole("menu")` does not find it. Count the
 * `[role="menu"]` elements instead.
 *
 * @param page - Playwright page instance
 * @param trigger - The button that opens the dropdown menu
 * @param itemName - Name of the menu item that opens the overlay
 * @param overlay - Locator for the overlay that the menu item opens
 */
export async function openOverlayFromMenu(
  page: Page,
  trigger: Locator,
  itemName: string | RegExp,
  overlay: Locator,
) {
  await trigger.click();
  await page.getByRole("menuitem", { name: itemName, exact: true }).click();
  await expect(overlay).toBeVisible();
  await expect(page.locator('[role="menu"]')).toHaveCount(0);
}

/**
 * Closes an overlay with Escape and asserts that focus returns to the control
 * that opened it. For an overlay opened from a menu, that is the menu trigger.
 */
export async function expectEscapeRestoresFocus(
  page: Page,
  overlay: Locator,
  trigger: Locator,
) {
  await page.keyboard.press("Escape");
  await expect(overlay).toBeHidden();
  await expect(trigger).toBeFocused();
}
