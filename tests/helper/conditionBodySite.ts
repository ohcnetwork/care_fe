import { expect, type Locator, type Page } from "@playwright/test";
import { valueSetColumn } from "tests/helper/ui";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

/** Two `system-body-site-observation` codes, named as its search returns them. */
export const BODY_SITES = [
  "Medial malleolus structure",
  "Iliac crest structure",
] as const;

interface ConditionRecord {
  code: { display: string };
  body_site?: { code?: string; display?: string } | null;
}

/** Body site saved on the encounter's symptom or diagnosis coded `display`;
 *  null when none is set (the API returns `{}` for that). */
export async function savedBodySite(
  kind: "symptom" | "diagnosis",
  patientId: string,
  encounterId: string,
  display: string,
): Promise<string | null> {
  const res = await fetch(
    `${getApiUrl()}/api/v1/patient/${patientId}/${kind}/?encounter=${encounterId}&limit=100`,
    { headers: getApiHeaders() },
  );
  if (!res.ok) throw new Error(`Failed to list ${kind}: ${res.status}`);
  const { results } = (await res.json()) as { results: ConditionRecord[] };
  const record = results.find((result) => result.code.display === display);
  if (!record) throw new Error(`No saved ${kind} "${display}"`);
  return record.body_site?.code ? (record.body_site.display ?? null) : null;
}

/** Picks `name` from the body-site picker inside `scope` (a row, card or sheet). */
export async function setBodySite(page: Page, scope: Locator, name: string) {
  await scope
    .getByRole("combobox")
    .filter({ hasText: /^(Add|Select) Body Site$/ })
    .click();
  await page.getByPlaceholder(/^(Add|Select) Body Site$/).fill(name);
  await valueSetColumn(page.locator("body"), "search")
    .getByRole("option", { name, exact: true })
    .click();
  await expect(scope.getByText(name, { exact: true })).toBeVisible();
}

/** Changes a saved site from `from` to `to` through the picker that shows it. */
export async function changeBodySite(
  page: Page,
  scope: Locator,
  from: string,
  to: string,
) {
  await scope.getByRole("combobox").filter({ hasText: from }).click();
  await page.getByPlaceholder(/^(Add|Select) Body Site$/).fill(to);
  await valueSetColumn(page.locator("body"), "search")
    .getByRole("option", { name: to, exact: true })
    .click();
  await expect(scope.getByText(to, { exact: true })).toBeVisible();
}
