import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Helpers for the healthcare service form (Create/Edit Healthcare Service)
 * and the service cards, shared by the specs in this folder and in
 * `tests/facility/services/`.
 */

/** The settings list, details, new and edit paths of healthcare services. */
export const servicePaths = (facilityId: string) => {
  const list = `/facility/${facilityId}/settings/healthcare_services`;
  return {
    list,
    new: `${list}/new`,
    details: (id: string) => `${list}/${id}`,
    edit: (id: string) => `${list}/${id}/edit`,
    /** The Services list. */
    servicesList: `/facility/${facilityId}/services`,
    /** The page of the service under Services. */
    services: (id: string) =>
      `/facility/${facilityId}/services/${id}/locations`,
  };
};

/**
 * The location picker trigger: "Select locations", or the count of selected
 * locations ("2 items selected", rendered without a space after the count).
 */
export const locationsTrigger = (page: Page) =>
  page
    .getByRole("combobox")
    .filter({ hasText: /^(Select locations|\d+\s*items selected)$/ });

/** Matches the location picker trigger's text for `count` selected locations. */
export const itemsSelected = (count: number) =>
  new RegExp(`^${count}\\s*items selected$`);

/** Opens the location picker and returns its search box. */
export async function openLocationPicker(page: Page) {
  await locationsTrigger(page).click();
  const search = page.getByRole("textbox", { name: "Search locations..." });
  await expect(search).toBeVisible();
  return search;
}

/** Adds a location in the service form's picker, found by searching its name. */
export async function pickServiceLocation(page: Page, name: string) {
  const search = await openLocationPicker(page);
  await search.fill(name);
  await page
    .getByRole("button", { name: `Select ${name}`, exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
}

/**
 * The card of a selected location below the picker. The card's remove
 * button has no accessible name, so the card is the innermost element that
 * holds both the location name and a button (ancestors come first in
 * document order, so the last match is the card itself).
 */
export function selectedLocationCard(page: Page, name: string): Locator {
  return page
    .locator("form div")
    .filter({ has: page.getByText(name, { exact: true }) })
    .filter({ has: page.getByRole("button") })
    .last();
}

/** Removes a selected location with the trash button on its card. */
export async function removeServiceLocation(page: Page, name: string) {
  await selectedLocationCard(page, name).getByRole("button").click();
  await expect(page.getByText(name, { exact: true })).toHaveCount(0);
}

/** The Internal Type select of the service form. */
export const internalTypeSelect = (page: Page) =>
  page.getByRole("combobox", { name: "Internal Type" });

/** Picks the Internal Type in the service form. */
export async function selectInternalType(page: Page, type: string) {
  await internalTypeSelect(page).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await expect(internalTypeSelect(page)).toContainText(type);
}

/** Picks an icon in the Styling section of the service form. */
export async function selectServiceIcon(page: Page, icon: string) {
  await page
    .getByRole("combobox")
    .filter({ hasText: "Select an icon" })
    .click();
  await page.getByRole("combobox", { name: "Search icons..." }).fill(icon);
  await page.getByRole("option", { name: icon, exact: true }).click();
  await expect(
    page.getByRole("combobox").filter({ hasText: new RegExp(`^${icon}$`) }),
  ).toBeVisible();
}

/**
 * The duo-tone icon a service card shows (`styling_metadata.careIcon`).
 * CareIcon draws an unnamed `svg` whose class carries the icon name.
 */
export const serviceIcon = (scope: Locator, icon: string) =>
  scope.locator(`svg.care-d-${icon}`);

/**
 * A card that links somewhere, found by the heading it shows: a service in
 * the settings list or under Services, or a location on a service's page.
 */
export const linkCard = (page: Page, name: string) =>
  page.getByRole("link").filter({
    has: page.getByRole("heading", { name, exact: true }),
  });
