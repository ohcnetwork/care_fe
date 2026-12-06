import { expect, type Locator, type Page } from "@playwright/test";
import { pickRole } from "tests/helper/responsibility";

/**
 * Page helpers for the facility Departments/Teams settings
 * (`src/pages/Facility/settings/organizations/`).
 *
 * The row icons (Edit, Delete) and the "Has child organizations" folder icon
 * have no accessible name: only a tooltip says what they are. The helpers
 * find them in the row and check the tooltip before a test uses them.
 */

/** The top-level list, or a department's tab ("departments", "users", …). */
export function departmentsUrl(
  facilityId: string,
  departmentId?: string,
  tab: "departments" | "users" | "service_accounts" = "departments",
) {
  return departmentId
    ? `/facility/${facilityId}/settings/departments/${departmentId}/${tab}`
    : `/facility/${facilityId}/settings/departments`;
}

export const departmentSearch = (page: Page) =>
  page.getByRole("textbox", { name: "Search by department/team name" });

/** Filters the departments at the current level by name. */
export async function searchDepartments(page: Page, name: string) {
  await departmentSearch(page).fill(name);
}

/** The table row of the department with exactly this name. */
export const departmentRow = (page: Page, name: string) =>
  page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name, exact: true }) });

/** The icon buttons in the Actions cell of a row. */
export const rowActionButtons = (row: Locator) =>
  row.getByRole("cell").last().getByRole("button");

const tooltip = (page: Page) => page.locator('[data-slot="tooltip-content"]');

/** Hovers an icon and checks the tooltip that names it. */
export async function expectTooltip(
  page: Page,
  trigger: Locator,
  text: string,
) {
  await trigger.hover();
  await expect(tooltip(page)).toHaveText(text);
  // Move away so the next hover opens a fresh tooltip.
  await page.mouse.move(0, 0);
  await expect(tooltip(page)).toHaveCount(0);
}

/** The Edit icon of a row: the first action, checked by its tooltip. */
export async function editIcon(page: Page, row: Locator) {
  const button = rowActionButtons(row).first();
  await expectTooltip(page, button, "Edit");
  return button;
}

/** The Delete icon of a row: the second action, checked by its tooltip. */
export async function deleteIcon(page: Page, row: Locator) {
  await expect(rowActionButtons(row)).toHaveCount(2);
  const button = rowActionButtons(row).nth(1);
  await expectTooltip(page, button, "Delete");
  return button;
}

/** The folder icon a row shows when the department has sub-departments. */
export const childrenIcon = (row: Locator) =>
  row.getByRole("cell").first().locator('[data-slot="tooltip-trigger"]');

/** The member card of a user on the Users tab, found by the username. */
export const memberCard = (page: Page, username: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByText(username, { exact: true }) });

/** Opens a member's Edit User Role sheet and returns it. */
export async function openEditUserRole(page: Page, username: string) {
  await memberCard(page, username)
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  const sheet = page.getByRole("dialog", { name: "Edit User Role" });
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Picks a new role in an open Edit User Role sheet. */
export async function pickNewRole(page: Page, sheet: Locator, role: string) {
  await sheet.getByRole("combobox").click();
  await pickRole(page, role);
  await expect(sheet.getByRole("combobox")).toHaveText(role);
}
