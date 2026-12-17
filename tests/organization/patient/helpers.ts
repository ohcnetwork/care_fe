import { type Page } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { openFixtureGovernmentOrganization } from "tests/helper/organization";
import { createSeededPatient } from "tests/helper/patientSeed";

/**
 * Creates a patient of the test's own (in the fixture district, below
 * Kerala) with one in-progress encounter in the facility, then opens the
 * patient from the organization workspace: Home -> Governance -> Kerala ->
 * Patients -> search by the patient's unique name. Patients and encounters
 * that parallel specs create or change never come into it.
 */
export async function navigateToOrganizationPatient(
  page: Page,
  facilityId: string,
) {
  const patient = await createSeededPatient();
  const encounterId = await createTestEncounter(facilityId, patient.id);

  await openFixtureGovernmentOrganization(page);

  // Go to Patients section
  await page.getByRole("tab", { name: "Patients" }).click();
  await page.waitForURL(/\/organization\/([^/]+)\/patients/);

  await page
    .getByRole("textbox", { name: "Search by patient name" })
    .fill(patient.name);
  await page
    .getByRole("link", { name: `Open ${patient.name}`, exact: true })
    .click();
  await page.waitForURL(/\/patient\/([^/]+)/);
  return { patient, encounterId };
}
