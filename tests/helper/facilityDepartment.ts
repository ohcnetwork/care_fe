import { expect, type Locator, type Page } from "@playwright/test";

import { expectToast } from "./ui";

/** The departments list shows 14 rows per page, so always search first. */
export async function searchDepartment(page: Page, name: string) {
  await page
    .getByRole("textbox", { name: "Search by department/team name" })
    .fill(name);
}

export function departmentRow(page: Page, name: string): Locator {
  return page.getByRole("row").filter({ hasText: name });
}

/**
 * Creates a department/team through the UI from the departments list (or from a
 * department's own page, which creates a child of it).
 */
export async function createDepartment(
  page: Page,
  options: { name: string; type?: "Department" | "Team"; description?: string },
) {
  await page
    .getByRole("button", { name: "Add Department/Team" })
    .first()
    .click();

  const sheet = page.getByRole("dialog", { name: "Create Department/Team" });
  await expect(sheet).toBeVisible();

  await sheet
    .getByRole("textbox", { name: "Name" })
    .pressSequentially(options.name);

  if (options.type) {
    await sheet.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: options.type }).first().click();
  }

  if (options.description) {
    await sheet
      .getByRole("textbox", { name: "Description" })
      .fill(options.description);
  }

  await sheet.getByRole("button", { name: "Create Organization" }).click();
  await expectToast(page, "Organization created successfully");
  await expect(sheet).toBeHidden();
}

/**
 * The table's Edit and Delete controls are icon-only ghost buttons with no
 * accessible name — "Edit" and "Delete" exist only as tooltip text — so they
 * are taken positionally from within the row.
 */
export function departmentEditButton(page: Page, name: string): Locator {
  return departmentRow(page, name).getByRole("button").first();
}

export function departmentDeleteButton(page: Page, name: string): Locator {
  return departmentRow(page, name).getByRole("button").nth(1);
}
