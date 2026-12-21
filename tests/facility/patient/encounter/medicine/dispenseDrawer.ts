import { faker } from "@faker-js/faker";
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createLocation } from "tests/helper/locations";
import { facilityRootOrganizationId } from "tests/helper/roleUser";

/**
 * Steps for the encounter's Dispense drawer (Medications > Dispense History >
 * Dispense), shared by the specs that dispense from an encounter.
 */

export interface Dispensary {
  id: string;
  name: string;
}

/**
 * A store location linked to the facility's root department, where the
 * admin, the nurse and staff are members, so it is one of "their" locations
 * that Dispense offers. (The fixture Pharmacy is linked to no department, so
 * Dispense never offers it.)
 */
export async function createDispensary(
  request: APIRequestContext,
  facilityId: string,
): Promise<Dispensary> {
  const location = await createLocation(request, facilityId, {
    name: `E2E Dispensary ${faker.string.alphanumeric(8)}`,
    inventoryUsage: "store",
  });
  await apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/location/${location.id}/organizations_add/`,
    { organization: await facilityRootOrganizationId(facilityId) },
  );
  return location;
}

/** Opens the Dispense History sub-tab of the encounter's Medications tab. */
export async function openDispenseHistory(page: Page, encounterUrl: string) {
  await page.goto(`${encounterUrl}/medicines`);
  await page.getByRole("tab", { name: "Dispense History" }).click();
  const panel = page.getByRole("tabpanel", { name: "Dispense History" });
  await expect(panel.getByPlaceholder("Search", { exact: true })).toBeVisible();
  return panel;
}

/** Opens the Dispense drawer at the location from Dispense History. */
export async function openDispenseDrawer(
  page: Page,
  panel: Locator,
  location: Dispensary,
) {
  await panel.getByRole("button", { name: "Dispense", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Select Location" });
  await expect(picker).toBeVisible();
  await picker.getByRole("combobox").fill(location.name);
  await picker.getByRole("option", { name: location.name }).click();
  await expect(picker).toBeHidden();
  const drawer = page.getByRole("dialog", { name: "Dispense" });
  await expect(
    drawer.getByRole("button", { name: `Selected Location ${location.name}` }),
  ).toBeVisible();
  return drawer;
}

/** Adds a product to the drawer from Add Item and returns its row. */
export async function addDrawerItem(
  page: Page,
  drawer: Locator,
  productName: string,
) {
  await drawer.getByRole("combobox").filter({ hasText: "Add Item" }).click();
  await page.getByPlaceholder("Search Product Knowledge").fill(productName);
  await page.getByRole("option", { name: productName }).click();
  return drawer.getByRole("row").filter({ hasText: productName });
}
