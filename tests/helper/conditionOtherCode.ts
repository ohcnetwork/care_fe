import { faker } from "@faker-js/faker";
import { type Page } from "@playwright/test";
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

/**
 * Types `text` into the symptom or diagnosis picker and picks the option that
 * saves it as typed.
 */
export async function addTypedCondition(
  page: Page,
  kind: "Symptom" | "Diagnosis",
  text: string,
) {
  const addLabel = new RegExp(`Add (another )?${kind}`, "i");
  await page.getByRole("combobox").filter({ hasText: addLabel }).click();
  await page.getByPlaceholder(addLabel).fill(text);
  await page
    .getByRole("option")
    .filter({ hasText: `Use "${text}"` })
    .click();
}

/** Code of the encounter's saved symptom or diagnosis with this `display`. */
export async function savedConditionCode(
  kind: "symptom" | "diagnosis",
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
