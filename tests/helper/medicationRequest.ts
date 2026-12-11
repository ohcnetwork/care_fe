import { expect, type Page } from "@playwright/test";

/**
 * Helpers for the medication request question's desktop table. The add field
 * ("Search Medication") opens by itself on a form with no medicines; while it
 * is open, the rest of the page is hidden from the accessibility tree.
 */

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function medicationSearch(page: Page) {
  return page.getByRole("combobox", { name: "Search Medication" });
}

/** Closes the add field's list, which an empty form opens on load. */
export async function closeMedicationSearch(page: Page) {
  const search = medicationSearch(page);
  await expect(search).toHaveAttribute("aria-expanded", "true");
  // Escape on a closed field would close the whole form instead.
  await search.press("Escape");
  await expect(search).toHaveAttribute("aria-expanded", "false");
}

/** Adds a medicine from the catalog through the add field. */
export async function addMedicationFromCatalog(page: Page, name: string) {
  const search = medicationSearch(page);
  await search.click();
  await expect(search).toHaveAttribute("aria-expanded", "true");
  const catalog = page
    .getByRole("group", { name: "Medicine source" })
    .getByRole("button", { name: "Catalog" });
  await catalog.click();
  await expect(catalog).toHaveAttribute("aria-pressed", "true");
  await search.fill(name);
  // An option reads "<name> Catalog": its source follows the name.
  await page
    .getByRole("option", { name: new RegExp(`^${escapeRegExp(name)}\\b`) })
    .first()
    .click();
  await expect(
    page.getByRole("row", { name: new RegExp(escapeRegExp(name)) }).first(),
  ).toBeVisible();
}

/** Types an amount into the medicine's dose field and picks its unit. */
export async function setDose(
  page: Page,
  medication: string,
  amount: number | string,
  unit: string,
) {
  await page
    .getByRole("combobox", { name: `Dose, ${medication}` })
    .fill(String(amount));
  await page
    .getByRole("option", { name: `${amount} ${unit}`, exact: true })
    .click();
}

/** Searches the medicine's frequency list and picks an option. */
export async function setFrequency(
  page: Page,
  medication: string,
  typed: string,
  option: string,
) {
  await page
    .getByRole("combobox", {
      name: new RegExp(`^Frequency, ${escapeRegExp(medication)}:`),
    })
    .click();
  // The list's search takes focus a frame after the list opens.
  const search = page.getByRole("combobox", {
    name: "Type eg. 1-0-1, SOS, Q6H",
  });
  await expect(search).toBeFocused();
  await search.fill(typed);
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** Types a duration ("5 days") into the medicine's row and picks it. */
export async function setDuration(
  page: Page,
  medication: string,
  duration: string,
) {
  const field = page
    .getByRole("row", { name: new RegExp(escapeRegExp(medication)) })
    .first()
    .getByRole("combobox", { name: "Duration" });
  await field.click();
  await field.fill(duration);
  await page
    .getByRole("listbox", { name: "Duration" })
    .getByRole("option", { name: duration, exact: true })
    .click();
  await expect(field).toHaveValue(duration);
}
