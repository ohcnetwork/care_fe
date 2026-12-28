import { openMultiFilter } from "tests/helper/multiFilter";
import { expect, type Locator, type Page } from "tests/test";

/**
 * Page helpers shared by the referral specs. They read the referral pages
 * through roles and the English strings of `public/locale/en.json`.
 */

/** The progress line (Pending → In progress → Completed) of a referral page. */
export function referralProgress(page: Page): Locator {
  return page.getByRole("list", { name: "Referral progress", exact: true });
}

/** Asserts the progress line marks `label` as the current step. */
export async function expectCurrentStep(
  page: Page,
  label: "Pending" | "In progress" | "Completed",
) {
  await expect(
    referralProgress(page).getByRole("listitem").filter({ hasText: label }),
  ).toHaveAttribute("aria-current", "step");
}

/** The status badge next to the referral's title. */
export function referralStatusBadge(page: Page, status: string): Locator {
  return page.getByRole("article").getByText(status, { exact: true });
}

/** Opens the Referral actions menu of a referral page and returns it. */
export async function openReferralActions(page: Page): Promise<Locator> {
  await page
    .getByRole("button", { name: "Referral actions", exact: true })
    .click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** The Assigned to section of a referral page. */
export function assignedTo(page: Page): Locator {
  return page.getByRole("region", { name: "Assigned to", exact: true });
}

/** The Responses section of a referral page. */
export function responsesSection(page: Page): Locator {
  return page.getByRole("region", { name: "Responses", exact: true });
}

/** The Discussion panel of a referral page. */
export function discussion(page: Page): Locator {
  return page.getByRole("region", { name: "Discussion", exact: true });
}

/**
 * The care team must be the last list in `scope`: the new row is taken by its
 * index, because `last()` matches the row above until the new one renders.
 */
export async function addCareTeamRow(scope: Locator): Promise<Locator> {
  const rows = scope.getByRole("listitem");
  const row = rows.nth(await rows.count());
  await scope.getByRole("button", { name: "Add Member", exact: true }).click();
  return row;
}

export async function selectCareTeamUser(
  page: Page,
  row: Locator,
  username: string,
) {
  await row
    .getByRole("combobox", { name: "Select Member", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Search", exact: true })
    .fill(username);
  await page
    .getByRole("option")
    .filter({ has: page.getByText(username, { exact: true }) })
    .click();
}

/**
 * Adds a member to a care-team editor (the availability's default care team
 * or a referral's Manage assignees): adds a row, then picks the user by
 * username and the role by its display name.
 */
export async function addCareTeamMember(
  page: Page,
  scope: Locator,
  { username, role }: { username: string; role: string },
) {
  const row = await addCareTeamRow(scope);
  await selectCareTeamUser(page, row, username);
  await row.getByRole("combobox", { name: "Select Role", exact: true }).click();
  await page.getByPlaceholder("Select Role", { exact: true }).fill(role);
  await page
    .getByRole("option")
    .filter({ has: page.getByText(role, { exact: true }) })
    .click();
}

/** The care-team member rows of a care-team editor. */
export function careTeamMember(scope: Locator, name: string): Locator {
  return scope
    .getByRole("listitem")
    .filter({ has: scope.page().getByText(name, { exact: true }) });
}

/** A facility's referrals page, scoped to one department's referrals. */
export function departmentReferralsUrl(
  facilityId: string,
  departmentId: string,
): string {
  return `/facility/${facilityId}/referrals?${new URLSearchParams({
    referralDestination: "department",
    referralDepartment: departmentId,
  })}`;
}

/** An encounter's Referrals tab. */
export function encounterReferralsUrl(
  facilityId: string,
  patientId: string,
  encounterId: string,
): string {
  return `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/referrals`;
}

/** The row of a referral list (table) for the referral with this title. */
export function referralRow(page: Page, title: string): Locator {
  return page.getByRole("row").filter({
    has: page.getByRole("link", { name: title, exact: true }),
  });
}

/** Picks one value of a referral list filter (Status, Assigned to me). */
export async function applyReferralFilter(
  page: Page,
  label: RegExp,
  value: string,
) {
  await openMultiFilter(page, label);
  await page.getByRole("menu").getByText(value, { exact: true }).click();
  await page.keyboard.press("Escape");
}

/** Picks a department in a referral list's or settings page's Department filter. */
export async function selectReferralDepartment(page: Page, name: string) {
  await openMultiFilter(page, /^Department$/);
  await page
    .getByPlaceholder("Search departments...", { exact: true })
    .fill(name);
  // Department is single-select: picking a row applies it and closes the picker.
  await page.getByRole("menuitemradio", { name, exact: true }).click();
  await expect(page.getByRole("menu")).toBeHidden();
}
