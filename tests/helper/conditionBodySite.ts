import { expect, type Locator, type Page } from "@playwright/test";
import { valueSetColumn } from "tests/helper/ui";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

/** Two codes in the `system-body-site` value set, in the order they are picked. */
export const BODY_SITES = ["Abdomen", "Entire left knee"] as const;

interface ConditionRecord {
  code: { display: string };
  body_site?: { display: string }[];
}

/** Body sites saved on the encounter's symptom or diagnosis coded `display`. */
export async function savedBodySites(
  kind: "symptom" | "diagnosis",
  patientId: string,
  encounterId: string,
  display: string,
): Promise<string[]> {
  const res = await fetch(
    `${getApiUrl()}/api/v1/patient/${patientId}/${kind}/?encounter=${encounterId}&limit=100`,
    { headers: getApiHeaders() },
  );
  if (!res.ok) throw new Error(`Failed to list ${kind}: ${res.status}`);
  const { results } = (await res.json()) as { results: ConditionRecord[] };
  const record = results.find((result) => result.code.display === display);
  if (!record) throw new Error(`No saved ${kind} "${display}"`);
  return (record.body_site ?? []).map((site) => site.display);
}

/** Picks `name` from the body-site picker inside `scope` (a row, card or sheet). */
export async function addBodySite(page: Page, scope: Locator, name: string) {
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

/** Removes the body-site badge `name` inside `scope`. */
export async function removeBodySite(scope: Locator, name: string) {
  await scope.getByRole("button", { name: `Remove ${name}` }).click();
  await expect(scope.getByText(name, { exact: true })).toHaveCount(0);
}
