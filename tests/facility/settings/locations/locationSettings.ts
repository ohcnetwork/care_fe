import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/roleUser";

import type { LocationRead } from "@/types/location/location";

/**
 * Locators and API helpers shared by the location settings specs that run
 * against the real backend (create, edit, delete, reorder, departments, tags,
 * permissions) and the bed board integration spec.
 */

interface NamedLocation {
  id: string;
  name: string;
}

// ---------------------------------------------------------------------------
// Settings > Locations
// ---------------------------------------------------------------------------

/** The Locations settings page, or one location's page in it. */
export const settingsPath = (facilityId: string, locationId?: string) =>
  `/facility/${facilityId}/settings/locations${locationId ? `/${locationId}` : ""}`;

/** Opens a location's settings page and waits for its details. */
export async function openLocationSettings(
  page: Page,
  facilityId: string,
  location: NamedLocation,
) {
  await page.goto(settingsPath(facilityId, location.id));
  await expect(
    page.getByRole("heading", { name: location.name, level: 3 }),
  ).toBeVisible();
}

/** The details of the open location, with its Edit button. */
export const locationDetails = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

/** The location tree beside the list. */
export const locationTree = (page: Page) =>
  page.getByRole("navigation", { name: "Locations", exact: true });

/** The names of the listed sub-locations (or top-level locations), in order. */
export const subLocationNames = (page: Page) =>
  page.locator('[data-slot="table-body"] tr').getByRole("link");

/** The Beds section of a location's page. */
export const bedGrid = (page: Page) =>
  page.locator('[data-cy="location-beds"]');

/** One bed tile in the Beds section. */
export const bedGridTile = (page: Page, name: string) =>
  bedGrid(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name, exact: true }) });

/** The names of the beds in the Beds section, in order. */
export const bedNames = (page: Page) =>
  bedGrid(page)
    .getByRole("listitem")
    .getByRole("button", { name: /^(?!More options: )/ });

/** The name search above the list. */
export const searchByName = (page: Page) =>
  page.getByRole("textbox", { name: "Search by name" });

export const editSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Edit Location", exact: true });

export const addSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Add Location", exact: true });

/** Opens the "⋮" menu of a row or bed tile and returns it. */
export async function openActionsMenu(page: Page, name: string) {
  await page
    .getByRole("button", { name: `More options: ${name}`, exact: true })
    .click();
  const menu = page.getByRole("menu", { name: `More options: ${name}` });
  await expect(menu).toBeVisible();
  return menu;
}

/** Closes an open "⋮" menu; its overlay blocks the page until it is gone. */
export async function closeActionsMenu(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** The "Remove <name>" confirmation of a deletion. */
export const removeDialog = (page: Page, name: string) =>
  page.getByRole("alertdialog", { name: `Remove ${name}`, exact: true });

/** Selects Remove in the "Remove <name>" confirmation. */
export async function confirmRemove(page: Page, name: string) {
  // The button also names its shortcut ("Remove ⇧ + ENTER").
  await removeDialog(page, name)
    .getByRole("button", { name: /^Remove\b/ })
    .click();
}

/**
 * Opens the Edit Location sheet of the open location and waits until its
 * tags, departments and delete rows have loaded.
 */
export async function openEditSheet(page: Page, locationName: string) {
  await locationDetails(page, locationName)
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await expectEditSheetLoaded(page);
}

/** Waits for the rows below the fields of the Edit Location sheet. */
export async function expectEditSheetLoaded(page: Page) {
  await expect(
    editSheet(page).getByRole("button", { name: "Manage Organizations" }),
  ).toBeVisible();
}

// ---------------------------------------------------------------------------
// Bed board
// ---------------------------------------------------------------------------

/** The bed board of a location. */
export const bedBoardPath = (facilityId: string, locationId: string) =>
  `/facility/${facilityId}/encounters/locations/${locationId}`;

export const bedBoard = (page: Page) => page.locator('[data-cy="bed-board"]');

/** A state filter chip of the bed board, named by its label and count. */
export const bedChip = (page: Page, name: string) =>
  bedBoard(page)
    .getByRole("group", { name: "Filter beds" })
    .getByRole("button", { name, exact: true });

/** A bed tile on the bed board. */
export const bedBoardTile = (page: Page, bedName: string): Locator =>
  bedBoard(page)
    .locator('[data-cy="bed-tile"]')
    .filter({ has: page.getByText(bedName, { exact: true }) });

/** Opens a location's bed board and waits for its heading. */
export async function openBedBoard(
  page: Page,
  facilityId: string,
  location: NamedLocation,
) {
  await page.goto(bedBoardPath(facilityId, location.id));
  await expect(
    bedBoard(page).getByRole("heading", { name: location.name, level: 2 }),
  ).toBeVisible();
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

/** Reads a location through the API, as the admin. */
export function getLocation(facilityId: string, locationId: string) {
  return apiRequest<LocationRead>(
    `/api/v1/facility/${facilityId}/location/${locationId}/`,
  );
}

/** The names of a location's sub-locations or beds, in the saved order. */
export async function savedChildNames(
  facilityId: string,
  parentId: string,
  mode: "kind" | "instance",
) {
  const { results } = await apiRequest<{ results: LocationRead[] }>(
    `/api/v1/facility/${facilityId}/location/?parent=${parentId}&mode=${mode}&ordering=sort_index&limit=100`,
  );
  return results.map(({ name }) => name);
}

/** The ids of the departments linked to a location. */
export async function linkedDepartmentIds(
  facilityId: string,
  locationId: string,
) {
  const { results } = await apiRequest<{ results: { id: string }[] }>(
    `/api/v1/facility/${facilityId}/location/${locationId}/organizations/`,
  );
  return results.map(({ id }) => id);
}

/** Unlinks a department from a location, as the trash button does. */
export async function unlinkLocationFromDepartment(
  facilityId: string,
  locationId: string,
  departmentId: string,
) {
  await apiRequest(
    `/api/v1/facility/${facilityId}/location/${locationId}/organizations_remove/`,
    { body: { organization: departmentId } },
  );
}

export interface LocationTag {
  id: string;
  display: string;
}

/**
 * Creates an active location tag of the facility. With `parent`, the tag
 * belongs to that group.
 */
export function createLocationTag(
  facilityId: string,
  {
    display = `Location Tag ${faker.string.alphanumeric(8)}`,
    parent,
  }: { display?: string; parent?: string } = {},
) {
  return apiRequest<LocationTag>("/api/v1/tag_config/", {
    body: {
      display,
      description: "",
      category: "admin",
      status: "active",
      resource: "location",
      facility: facilityId,
      ...(parent && { parent }),
    },
  });
}

/** Applies tags to a location, as ticking them in the tag picker does. */
export async function setLocationTags(
  facilityId: string,
  locationId: string,
  tagIds: string[],
) {
  await apiRequest(
    `/api/v1/facility/${facilityId}/location/${locationId}/set_tags/`,
    { body: { tags: tagIds.map((tag) => ({ tag })) } },
  );
}
