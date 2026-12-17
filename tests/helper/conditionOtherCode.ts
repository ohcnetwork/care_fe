import { faker } from "@faker-js/faker";
import { type Page } from "@playwright/test";
import {
  type ConditionKind,
  openAddSearch,
} from "tests/helper/conditionQuestion";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

/** The code a term typed in by the clinician is saved under. */
export const OTHER_CODE = {
  system: "http://ohc.network/codes",
  code: "other",
};

/** Free text that no value set holds, unique to each run. */
export function uncodedTerm(): string {
  return `Uncoded ${faker.lorem.word()} ${faker.string.alphanumeric(10)}`;
}

/** The picker's option that saves `text` as typed. */
export function typedOption(page: Page, text: string) {
  return page.getByRole("option").filter({ hasText: `Use "${text}"` });
}

/**
 * Types `text` into the symptom or diagnosis add field and picks the option
 * that saves it as typed.
 */
export async function addTypedCondition(
  page: Page,
  kind: ConditionKind,
  text: string,
) {
  const search = await openAddSearch(page, kind);
  await search.fill(text);
  await typedOption(page, text).click();
}

/** Code of the encounter's saved symptom or diagnosis with this `display`. */
export async function savedConditionCode(
  kind: ConditionKind,
  patientId: string,
  encounterId: string,
  display: string,
): Promise<{ system: string; code: string; display: string } | null> {
  const res = await fetch(
    `${getApiUrl()}/api/v1/patient/${patientId}/${kind}/?encounter=${encounterId}&limit=100`,
    { headers: getApiHeaders() },
  );
  if (!res.ok) throw new Error(`Failed to list ${kind}: ${res.status}`);
  const { results } = (await res.json()) as {
    results: { code: { system: string; code: string; display: string } }[];
  };
  return (
    results.find((result) => result.code.display === display)?.code ?? null
  );
}

/**
 * Turns saving terms as typed on or off for the admin test user, the
 * account the condition question tests run as. It is off until turned on.
 */
export async function setUncodedEntries(enabled: boolean) {
  const res = await fetch(`${getApiUrl()}/api/v1/users/set_preferences/`, {
    method: "POST",
    headers: getApiHeaders(),
    body: JSON.stringify({
      preference: "uncoded_entries",
      version: "0.0.1",
      value: { enabled },
    }),
  });
  if (!res.ok) throw new Error(`Failed to set preference: ${res.status}`);
}
