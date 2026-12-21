import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { subHours } from "date-fns";
import { createTestEncounter } from "tests/helper/encounter";
import { listObservations, VITAL_CODES } from "tests/helper/observations";
import { createTestPatient } from "tests/helper/patient";
import { questionBlock } from "tests/helper/questionnaireV2";
import { apiRequest, facilityRootOrganizationId } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  CELSIUS,
  chartCard,
  encounterPath,
  FAHRENHEIT,
  historySheet,
  recordObservation,
} from "./observationSeed";

// A nurse records a temperature in °F through a form on an encounter whose
// earlier temperatures are in °C. The Temperature chart (configured in °C)
// draws only the °C readings and says why the °F one is missing; the table
// lists the °F reading with its unit; the chart's history panel draws one
// chart per unit.

test.use({ storageState: "tests/.auth/nurse.json" });

// The chart names the other unit by the reading's unit display, here the
// UCUM display the form's unit carries ("degree Fahrenheit").
const OTHER_UNIT_NOTE = `1 reading in ${FAHRENHEIT.display} is not drawn, as it is in another unit. The table lists it.`;

/**
 * An active form of the fixture facility, tagged with its root organization
 * so the facility's staff can fill it, asking for the body temperature in °F.
 */
async function createFahrenheitForm() {
  const title = `Temperature °F ${faker.string.alphanumeric(8)}`;
  const { id } = await apiRequest<{ id: string }>("/api/v1/questionnaire/", {
    body: {
      title,
      slug: `temp-f-${faker.string.alphanumeric(10).toLowerCase()}`,
      version: "1.0",
      description: "E2E temperature in Fahrenheit",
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
          link_id: "temperatureF",
          text: "Body temperature",
          type: "decimal",
          code: VITAL_CODES.temperature,
          unit: FAHRENHEIT,
        },
      ],
    },
  });
  await apiRequest(`/api/v1/questionnaire/${id}/set_facility_organizations/`, {
    body: { facility_organizations: [await facilityRootOrganizationId()] },
  });
  return { id, title };
}

async function openFormFromOverview(page: Page, path: string, title: string) {
  await page.goto(`${path}/updates`);
  await page.getByRole("button", { name: "Forms", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Forms", exact: true });
  await picker.getByPlaceholder("Search Forms").fill(title);
  await picker.getByRole("option", { name: title }).click();
  await expect(
    page.getByRole("heading", { name: title, level: 2 }),
  ).toBeVisible();
}

test("a temperature recorded in °F is left off the °C chart, listed in the table, and charted on its own in the history", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const patientId = await createTestPatient("Temperature Units");
  const encounterId = await createTestEncounter(facilityId, patientId);
  const path = encounterPath(facilityId, patientId, encounterId);
  const form = await createFahrenheitForm();
  await recordObservation(
    { patientId, encounterId },
    {
      code: VITAL_CODES.temperature,
      value: "37.4",
      unit: CELSIUS,
      effectiveAt: subHours(new Date(), 2),
    },
  );

  await test.step("Record 99.5 °F through the form", async () => {
    await openFormFromOverview(page, path, form.title);
    await questionBlock(page, "Body temperature")
      .getByRole("spinbutton")
      .fill("99.5");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expectToast(page, "Questionnaire submitted successfully");
    await expect(page).toHaveURL(`${path}/updates`);
    const temperatures = await listObservations(patientId, {
      encounter: encounterId,
      codes: VITAL_CODES.temperature.code,
    });
    expect(
      temperatures.map(({ value }) => [value.value, value.unit?.code]).sort(),
    ).toEqual([
      ["37.4", "Cel"],
      ["99.5", "[degF]"],
    ]);
  });

  const temperature = chartCard(page, "Temperature");

  await test.step("The Temperature chart draws only the °C reading and says why", async () => {
    await page
      .getByRole("tab", { name: "Observation charts", exact: true })
      .click();
    await expect(
      temperature.getByRole("group", {
        name: /^Temperature: 1 readings, latest 37\.4 °C/,
      }),
    ).toBeVisible();
    await expect(
      temperature.getByText(OTHER_UNIT_NOTE, { exact: true }),
    ).toBeVisible();
  });

  await test.step("The table lists the °F reading with its unit", async () => {
    await page.getByRole("tab", { name: "Table", exact: true }).click();
    const cells = page
      .getByRole("table")
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /^Temperature/ }) })
      .getByRole("cell");
    await expect(cells).toHaveCount(2);
    await expect(cells.first()).toContainText("99.5");
    await expect(cells.first()).toContainText(FAHRENHEIT.display);
    await expect(cells.nth(1)).toContainText("37.4");
  });

  await test.step("The history panel draws one chart per unit", async () => {
    await page.getByRole("tab", { name: "Chart", exact: true }).click();
    await temperature
      .getByRole("button", { name: "Temperature", exact: true })
      .click();
    const sheet = historySheet(page, "Temperature");
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("2 recordings");
    await expect(
      sheet.getByRole("heading", { level: 3, name: /degree Celsius/ }),
    ).toHaveCount(1);
    await expect(
      sheet.getByRole("heading", { level: 3, name: /degree Fahrenheit/ }),
    ).toHaveCount(1);
  });
});
