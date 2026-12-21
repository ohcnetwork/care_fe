import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { listObservations, VITAL_CODES } from "tests/helper/observations";
import { createTestPatient } from "tests/helper/patient";
import { listResponses } from "tests/helper/questionnaireResponses";
import { questionBlock } from "tests/helper/questionnaireV2";
import { apiRequest, facilityRootOrganizationId } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  chartCard,
  encounterPath,
  historySheet,
  PER_MIN,
  vitalRow,
  vitalsPanel,
} from "./observationSeed";

// A nurse records a pulse with a vitals form, then amends the response from
// the encounter's Responses tab with the corrected value. The amendment is
// saved as a new response and the original is entered in error, so the
// Vitals panel, the Pulse history panel and the Observation charts show only
// the corrected reading.

test.use({ storageState: "tests/.auth/nurse.json" });

/** An active vitals form of the fixture facility that its staff can fill. */
async function createVitalsForm() {
  const title = `Vitals ${faker.string.alphanumeric(8)}`;
  const { id } = await apiRequest<{ id: string }>("/api/v1/questionnaire/", {
    body: {
      title,
      slug: `vitals-${faker.string.alphanumeric(10).toLowerCase()}`,
      version: "1.0",
      description: "E2E vitals form",
      status: "active",
      subject_type: "encounter",
      auth_context: "facility",
      facility: getFacilityId(),
      styling_metadata: {},
      organizations: [],
      actions: [],
      questions: [
        {
          id: crypto.randomUUID(),
          link_id: "pulse",
          text: "Pulse",
          type: "integer",
          code: VITAL_CODES.heartRate,
          unit: PER_MIN,
        },
      ],
    },
  });
  await apiRequest(`/api/v1/questionnaire/${id}/set_facility_organizations/`, {
    body: { facility_organizations: [await facilityRootOrganizationId()] },
  });
  return { id, title };
}

const pulseInput = (page: Page) =>
  questionBlock(page, "Pulse").getByRole("spinbutton");

/** The Pulse value cell of the Vitals panel; an out-of-range value adds its flag. */
const vitalsPulse = (page: Page, value: string) =>
  vitalRow(vitalsPanel(page), "Pulse").getByRole("cell", {
    name: new RegExp(`^${value} /min( |$)`),
  });

test("an amended pulse replaces the original on Vitals, its history and the charts", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const patientId = await createTestPatient("Amend Vitals");
  const encounterId = await createTestEncounter(facilityId, patientId);
  const path = encounterPath(facilityId, patientId, encounterId);
  const form = await createVitalsForm();

  await test.step("Record a pulse of 128 with the vitals form", async () => {
    await page.goto(`${path}/updates`);
    await page.getByRole("button", { name: "Forms", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "Forms", exact: true });
    await picker.getByPlaceholder("Search Forms").fill(form.title);
    await picker.getByRole("option", { name: form.title }).click();
    await pulseInput(page).fill("128");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expectToast(page, "Questionnaire submitted successfully");
    await expect(page).toHaveURL(`${path}/updates`);
    await expect(vitalsPulse(page, "128")).toBeVisible();
  });

  const [original] = await listResponses(patientId, { encounter: encounterId });

  await test.step("Amend the response from the Responses tab", async () => {
    await page.getByRole("tab", { name: "Responses", exact: true }).click();
    const card = page.locator(`[id="response-${original.id}"]`);
    await expect(card).toContainText("128");
    await card.getByRole("button", { name: "More Actions" }).click();
    await page
      .getByRole("menuitem", { name: "Amend response", exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`edit_response=${original.id}`));
    await expect(page.getByText("Amending a submitted response")).toBeVisible();
    await expect(pulseInput(page)).toHaveValue("128");
    await pulseInput(page).fill("82");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expectToast(page, "Response amended");
  });

  await test.step("The original reading is entered in error", async () => {
    const pulses = await listObservations(patientId, {
      encounter: encounterId,
      codes: VITAL_CODES.heartRate.code,
    });
    expect(
      pulses.map(({ value, status }) => `${value.value}:${status}`).sort(),
    ).toEqual(["128:entered_in_error", "82:final"]);
  });

  await test.step("The Vitals panel shows the corrected pulse", async () => {
    await page.goto(`${path}/updates`);
    await expect(vitalsPulse(page, "82")).toBeVisible();
    await expect(vitalsPanel(page)).not.toContainText("128");
  });

  await test.step("The Pulse history panel lists only the corrected reading", async () => {
    await vitalRow(vitalsPanel(page), "Pulse")
      .getByRole("button", { name: "Pulse", exact: true })
      .click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toContainText("1 recording");
    await sheet.getByRole("tab", { name: "Table", exact: true }).click();
    await expect(sheet.getByRole("table")).toContainText("82");
    await expect(sheet.getByRole("table")).not.toContainText("128");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  });

  await test.step("Observation charts draw only the corrected pulse", async () => {
    await page
      .getByRole("tab", { name: "Observation charts", exact: true })
      .click();
    const pulse = chartCard(page, "Pulse");
    await expect(
      pulse.getByRole("group", { name: /^Pulse: 1 readings, latest 82 bpm/ }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Table", exact: true }).click();
    const cells = page
      .getByRole("table")
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /^Pulse/ }) })
      .getByRole("cell");
    await expect(cells).toHaveText(["82"]);
  });

  await test.step("The Pulse chart's history panel shows the corrected reading", async () => {
    await page.getByRole("tab", { name: "Chart", exact: true }).click();
    await chartCard(page, "Pulse")
      .getByRole("button", { name: "Pulse", exact: true })
      .click();
    const sheet = historySheet(page, "Pulse");
    await expect(sheet).toContainText("1 recording");
    await expect(sheet).not.toContainText("128");
  });
});
