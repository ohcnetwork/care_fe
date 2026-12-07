import { faker } from "@faker-js/faker";
import { expect, Page, test } from "@playwright/test";
import {
  pastProcedures,
  procedureRow,
} from "tests/facility/patient/encounter/procedures/procedureUi";
import { visibleText } from "tests/helper/clinicalRecordsUi";
import { listProcedures, seedProcedures } from "tests/helper/procedure";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

// Each test draws from its own codes so rows never collide across tests;
// the form lists the newest record first, so `.first()` is this run's row.
const RECORD_PROCEDURES = ["Tonsillectomy", "Cholecystectomy", "Hernia repair"];
const REMOVE_PROCEDURES = ["Colonoscopy", "Total knee replacement"];
const HISTORY_PROCEDURES = ["Caesarean section", "Extraction of cataract"];

const SNOMED_CODES: Record<string, string> = {
  Colonoscopy: "73761001",
  "Total knee replacement": "609588000",
  "Caesarean section": "11466000",
  "Extraction of cataract": "54885007",
};

/** Seeds one procedure from this file's codes, described as "Around 2015". */
async function seedProcedure(
  patientId: string,
  encounterId: string,
  display: string,
  note: string,
) {
  const [procedure] = await seedProcedures(patientId, encounterId, [
    {
      code: { code: SNOMED_CODES[display], display },
      occurrence: { occurrence_string: "Around 2015" },
      note,
    },
  ]);
  return procedure;
}

async function saveForm(page: Page) {
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(
    page.getByText("Questionnaire submitted successfully"),
  ).toBeVisible();
}

test.describe("Procedure Questionnaire", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let questionnaireUrl: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
    patientId = getPatientId();
    encounterId = getEncounterId();
    questionnaireUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/procedure`;
  });

  test("records a procedure with outcome and details", async ({ page }) => {
    const procedureName = faker.helpers.arrayElement(RECORD_PROCEDURES);
    const note = `Procedure note ${faker.string.alphanumeric(10)}`;

    // Let the encounter's saved procedures seed the form before a new row is
    // appended after them.
    const savedProcedures = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === `/api/v1/patient/${patientId}/procedure/` &&
        url.searchParams.get("encounter") === encounterId
      );
    });
    await page.goto(questionnaireUrl);
    await savedProcedures;

    await page
      .getByRole("combobox")
      .filter({ hasText: /Add (another )?Procedure/i })
      .click();
    await page
      .getByPlaceholder(/Add (another )?Procedure/i)
      .fill(procedureName);
    await page
      .getByRole("option", { name: procedureName, exact: true })
      .click();

    // New rows are appended last; saved rows load newest first.
    const procedureRow = page.getByRole("row", { name: procedureName }).last();
    await procedureRow.getByRole("cell").nth(3).click();
    await page.getByRole("option", { name: "Successful", exact: true }).click();

    await procedureRow.getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Show Details" }).click();

    const detailsRow = procedureRow.locator("xpath=following-sibling::tr[1]");
    await detailsRow.getByPlaceholder("e.g. Around 2015").fill("Around 2015");
    await detailsRow.getByPlaceholder("Enter additional notes").fill(note);
    await detailsRow
      .getByRole("combobox")
      .filter({ hasText: "Select Body Site" })
      .click();
    await page.getByPlaceholder("Select Body Site").fill("Abdomen");
    await page.getByRole("option", { name: "Abdomen", exact: true }).click();
    await expect(
      detailsRow.getByText("Abdomen", { exact: true }),
    ).toBeVisible();

    // A date row would conflict with the approximate description.
    await expect(procedureRow.getByRole("cell").nth(1)).toHaveText(
      "Around 2015",
    );

    await saveForm(page);

    const saved = (await listProcedures(patientId, encounterId)).find(
      (procedure) => procedure.note === note,
    );
    expect(saved).toMatchObject({
      status: "completed",
      outcome: "successful",
      code: { display: procedureName },
      occurrence: { occurrence_string: "Around 2015" },
      body_site: [{ display: "Abdomen" }],
    });
  });

  test("removing a saved procedure marks it entered in error", async ({
    page,
  }) => {
    const procedureName = faker.helpers.arrayElement(REMOVE_PROCEDURES);
    const note = `Remove me ${faker.string.alphanumeric(10)}`;
    const seeded = await seedProcedure(
      patientId,
      encounterId,
      procedureName,
      note,
    );

    await page.goto(questionnaireUrl);

    // The seeded row only renders once the saved procedures have loaded.
    const procedureRow = page.getByRole("row", { name: procedureName }).first();
    const noteField = page.locator(`input[aria-label="Note"][value="${note}"]`);
    await expect(noteField).toBeVisible();
    await procedureRow.getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Remove Procedure" }).click();
    await expect(procedureRow.getByRole("cell").nth(2)).toHaveText(
      "Entered in Error",
    );
    await expect(noteField).toBeHidden();

    await saveForm(page);

    const removed = (await listProcedures(patientId, encounterId)).find(
      (procedure) => procedure.id === seeded.id,
    );
    expect(removed?.status).toBe("entered_in_error");
  });

  test("lists recorded procedures in clinical history", async ({ page }) => {
    const procedureName = faker.helpers.arrayElement(HISTORY_PROCEDURES);
    // Its own patient, so the list holds only this run's procedure.
    const own = await createQuestionnaireEncounter(facilityId);
    await seedProcedure(
      own.patientId,
      own.encounterId,
      procedureName,
      `History ${faker.string.alphanumeric(10)}`,
    );

    await page.goto(
      `/facility/${facilityId}/patient/${own.patientId}/history/procedures`,
    );

    const tab = pastProcedures(page);
    await expect(
      tab.getByRole("heading", { name: "Past Procedures" }),
    ).toBeVisible();
    // Cards and the table both render each row; one is hidden per viewport.
    await expect(visibleText(tab, procedureName)).toHaveCount(1);
    const row = procedureRow(tab, procedureName);
    await expect(row.status).toHaveText("Completed");
    await expect(row.outcome).toHaveText("-");
    await expect(row.date).toHaveText("Around 2015");
  });
});
