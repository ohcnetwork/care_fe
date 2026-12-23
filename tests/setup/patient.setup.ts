import { type APIRequestContext, expect, test } from "@playwright/test";
import { format, subDays } from "date-fns";
import fs from "fs";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * A patient of the Care 3.1 fixtures (care/fixtures/scripts/profiles.py),
 * whose clinic visit is an in-progress ambulatory encounter in the fixture
 * facility. It is the encounter this setup has always opened on a fresh
 * fixture database.
 */
const FIXTURE_PATIENT = "Deepa Narayanan";

interface EncounterRead {
  id: string;
  patient: { id: string; name: string };
}

/**
 * The fixture patient's oldest in-progress encounter (its clinic visit), found
 * by name rather than by recency: `tests/support/patientId.ts` runs this setup
 * again when the meta file is missing, and on a database other specs have used
 * the most recent encounter is one of theirs. `undefined` with fixtures that
 * do not have the patient.
 */
async function findFixtureEncounter(
  request: APIRequestContext,
  facilityId: string,
): Promise<{ patientId: string; encounterId: string } | undefined> {
  const response = await request.get(`${getApiUrl()}/api/v1/encounter/`, {
    headers: getApiHeaders(),
    params: {
      facility: facilityId,
      status: "in_progress",
      encounter_class: "amb",
      name: FIXTURE_PATIENT,
      ordering: "created_date",
      limit: 100,
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { results } = (await response.json()) as { results: EncounterRead[] };
  const visit = results.find(({ patient }) => patient.name === FIXTURE_PATIENT);
  return visit && { patientId: visit.patient.id, encounterId: visit.id };
}

test("navigate to an encounter and save patient and encounter id", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();

  try {
    let ids = await findFixtureEncounter(request, facilityId);
    if (!ids) {
      // Other fixture sets: the newest writable encounter (planned or
      // in_progress); without a status filter the list is -modified_date
      // ordered and can hand back a discharged or completed encounter where
      // questionnaires are locked.
      const createdDateAfter = format(subDays(new Date(), 90), "yyyy-MM-dd");
      const createdDateBefore = format(new Date(), "yyyy-MM-dd");
      await page.goto(
        `/facility/${facilityId}/encounters/patients/all?created_date_after=${createdDateAfter}&created_date_before=${createdDateBefore}&status=planned,in_progress`,
      );
      await page.getByRole("link", { name: "View Encounter" }).first().click();
      await page.waitForURL(
        /\/facility\/[^/]+\/patient\/[^/]+\/encounter\/[^/]+/,
      );
      const url = page.url();
      const patientId = url.match(/\/patient\/([^/]+)/)?.[1];
      const encounterId = url.match(/\/encounter\/([^/]+)/)?.[1];
      if (!patientId || !encounterId) {
        throw new Error(`Failed to extract IDs from URL: ${url}`);
      }
      ids = { patientId, encounterId };
    }

    // Ensure the directory exists
    fs.mkdirSync("tests/.auth", { recursive: true });

    // Save patient ID
    fs.writeFileSync(
      "tests/.auth/patientMeta.json",
      JSON.stringify({ id: ids.patientId }, null, 2),
    );

    // Save encounter ID
    fs.writeFileSync(
      "tests/.auth/encounterMeta.json",
      JSON.stringify({ id: ids.encounterId }, null, 2),
    );

    console.log(`✅ Patient ID saved: ${ids.patientId}`);
    console.log(`✅ Encounter ID saved: ${ids.encounterId}`);
  } catch (error) {
    console.error("❌ Failed to set up patient and encounter:", error);
    throw error;
  }
});
