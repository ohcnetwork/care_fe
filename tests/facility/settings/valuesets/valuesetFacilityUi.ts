import { faker } from "@faker-js/faker";
import { expect, type Page, type Request } from "@playwright/test";

/** Shared steps for the facility value set specs (Settings → ValueSets). */

export const valuesetsPath = (facilityId: string) =>
  `/facility/${facilityId}/settings/valuesets`;

/** A unique name and slug for a value set a spec creates. */
export function uniqueValueSet(prefix = "E2E Facility VS") {
  const suffix = faker.string.alphanumeric(8).toLowerCase();
  return { name: `${prefix} ${suffix}`, slug: `e2e-vs-${suffix}` };
}

/** Types in Search ValueSets and returns the list rows for that name. */
export async function searchValueSets(page: Page, name: string) {
  await page.getByRole("textbox", { name: "Search ValueSets" }).fill(name);
  return page
    .getByRole("row")
    .filter({ has: page.getByText(name, { exact: true }) });
}

/** The list's empty state (the table and the mobile cards each render one). */
export const noValueSetsFound = (page: Page) =>
  page
    .getByRole("heading", { name: "No value sets found" })
    .filter({ visible: true });

/** The editor's Save button (its visible text is "Save"). */
export const saveButton = (page: Page) =>
  page.getByRole("button", { name: "Save ValueSet" }).first();

/** The editor's save-state line above the rules ("No changes to save", …). */
export const saveStatus = (page: Page) =>
  page
    .getByRole("status")
    .filter({ visible: true })
    .filter({
      hasText: /^(No changes to save|Unsaved changes)$/,
    });

/** Records every value-set write the page sends (creates and updates). */
export function recordValueSetWrites(page: Page): Request[] {
  const writes: Request[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (
      ["POST", "PUT"].includes(request.method()) &&
      /^\/api\/v1\/valueset\/([0-9a-f-]+\/)?$/.test(pathname)
    ) {
      writes.push(request);
    }
  });
  return writes;
}

/**
 * Answers the editor's code verification (`lookup_code`) without the
 * terminology server: `unknownCode` is not found (404), any other code
 * verifies as "Mock concept <code>".
 */
export async function mockCodeLookup(page: Page, unknownCode: string) {
  await page.route("**/api/v1/valueset/lookup_code/", async (route) => {
    const { code } = route.request().postDataJSON() as { code: string };
    if (code === unknownCode) {
      await route.fulfill({
        status: 404,
        json: { error: "No results found for the given system and code" },
      });
      return;
    }
    await route.fulfill({
      json: { name: code, metadata: { display: `Mock concept ${code}` } },
    });
  });
}

/** Adds an include or exclude rule and picks its terminology system. */
export async function addRule(
  page: Page,
  type: "include" | "exclude",
  system: "LOINC" | "SNOMED" | "UCUM",
) {
  const heading = type === "include" ? "Include rules" : "Exclude rules";
  const section = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: heading, exact: true }) })
    .last();
  await section.getByRole("button", { name: "Add Rule" }).click();
  const card = section.locator('[data-slot="collapsible"]').last();
  // A new rule opens and the previously open one closes; pick the system
  // once the layout has settled.
  await expect(
    card.locator('[data-slot="collapsible-trigger"]'),
  ).toHaveAttribute("aria-expanded", "true");
  const systemPicker = card.getByRole("combobox", { name: "System" });
  await expect(systemPicker).toBeVisible();
  await systemPicker.click();
  const option = page.getByRole("option", { name: system, exact: true });
  await expect(option).toBeAttached();
  // Near the bottom of the page the list is clipped below the viewport, so
  // pick by typing the system's name and pressing Enter. Once placed, the
  // list moves the focus to the current system: type after that (typed
  // earlier, the match loses the focus and Enter keeps the current system),
  // and press Enter once the typed system has it.
  await expect(page.getByRole("listbox").locator(":focus")).toHaveCount(1);
  await page.keyboard.type(system);
  await expect(option).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card.getByRole("combobox", { name: "System" })).toHaveText(
    system,
  );
  await expect(page.getByRole("listbox")).toHaveCount(0);
  return { section, card };
}
