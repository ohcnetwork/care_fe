import { expect, test } from "@playwright/test";
import {
  BLOOD_PRESSURE_PANEL_CODE,
  listObservations,
  markResponseEnteredInError,
  observationQuestionnaire,
  PAIN_SEVERITY_CODE,
  submitObservationAnswers,
  VITAL_CODES,
} from "tests/helper/observations";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  adminDisplayName,
  chartCard,
  DOSE_UNIT_CODE,
  historySheet,
  MILLIGRAM,
  newObservationEncounter,
  observationEntries,
  submitDoseUnit,
  vitalRow,
  vitalsPanel,
} from "./observationSeed";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Record observations with a form", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("a coded answer becomes an observation shown on Vitals, Observations and Observation charts", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const form = await observationQuestionnaire();
    const admin = await adminDisplayName();

    await test.step("Forms on the Overview opens the questionnaire", async () => {
      await page.goto(`${encounter.path}/updates`);
      await page.getByRole("button", { name: "Forms", exact: true }).click();
      const picker = page.getByRole("dialog", { name: "Forms", exact: true });
      await picker.getByPlaceholder("Search Forms").fill(form.title);
      await picker.getByRole("option", { name: form.title }).click();
      await expect(page).toHaveURL(
        new RegExp(
          `/encounter/${encounter.encounterId}/questionnaire/${form.id}`,
        ),
      );
    });

    await test.step("Answer two coded questions and an uncoded one, and save", async () => {
      await questionBlock(page, "Heart rate")
        .getByRole("spinbutton")
        .fill("84");
      await questionBlock(page, "Body temperature")
        .getByRole("spinbutton")
        .fill("37.2");
      await questionBlock(page, "Clinical note")
        .getByRole("textbox")
        .fill("Comfortable at rest");
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire submitted successfully");
      await expect(page).toHaveURL(`${encounter.path}/updates`);
    });

    await test.step("One observation per answered coded question, in the encounter, entered by the user", async () => {
      const observations = await listObservations(encounter.patientId, {
        encounter: encounter.encounterId,
      });
      expect(
        observations
          .map((item) => ({
            code: item.main_code?.code,
            value: item.value.value,
            status: item.status,
            enteredBy: item.data_entered_by?.username,
          }))
          .sort((a, b) => String(a.code).localeCompare(String(b.code))),
      ).toEqual([
        {
          code: VITAL_CODES.temperature.code,
          value: "37.2",
          status: "final",
          enteredBy: "admin",
        },
        {
          code: VITAL_CODES.heartRate.code,
          value: "84",
          status: "final",
          enteredBy: "admin",
        },
      ]);
      expect(await listObservations(encounter.patientId)).toHaveLength(2);
    });

    await test.step("The values show on the Vitals panel, in range and so unflagged", async () => {
      const panel = vitalsPanel(page);
      await expect(
        vitalRow(panel, "Pulse").getByRole("cell", {
          name: "84 /min",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        vitalRow(panel, "Temperature").getByRole("cell", {
          name: "37.2 Cel",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        panel.getByRole("switch", { name: "Abnormal only" }),
      ).toHaveCount(0);
    });

    await test.step("The Observations tab lists them, filed by the user", async () => {
      await page.getByRole("tab", { name: "Observations" }).click();
      const entries = observationEntries(page);
      await expect(entries).toHaveCount(2);
      await expect(
        entries.filter({ hasText: VITAL_CODES.heartRate.display }),
      ).toHaveText(`84${VITAL_CODES.heartRate.display}filed by ${admin}`);
      await expect(
        entries.filter({ hasText: VITAL_CODES.temperature.display }),
      ).toHaveText(`37.2${VITAL_CODES.temperature.display}filed by ${admin}`);
      await expect(page.getByText("Comfortable at rest")).toHaveCount(0);
    });

    await test.step("The Pulse and Temperature charts draw the values, entered by the user", async () => {
      await page
        .getByRole("tab", { name: "Observation charts", exact: true })
        .click();
      const pulse = chartCard(page, "Pulse").getByRole("group", {
        name: /^Pulse: 1 readings, latest 84 bpm, 0 outside the normal range\./,
      });
      await expect(pulse).toBeVisible();
      await expect(
        chartCard(page, "Temperature").getByRole("group", {
          name: /^Temperature: 1 readings, latest 37\.2 °C, 0 outside the normal range\./,
        }),
      ).toBeVisible();
      await pulse.focus();
      await page.keyboard.press("Enter");
      const details = page.getByRole("dialog");
      await expect(details).toContainText("84");
      await expect(details).toContainText(`Entered by ${admin}`);
    });
  });

  test("a choice answer shows its text only in the history table", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const admin = await adminDisplayName();
    await submitDoseUnit(encounter, MILLIGRAM);

    await page.goto(`${encounter.path}/observations`);
    const entry = observationEntries(page).filter({
      hasText: DOSE_UNIT_CODE.display,
    });

    await test.step("The Observations tab shows no value for a value-set answer", async () => {
      await expect(entry).toHaveText(
        `${DOSE_UNIT_CODE.display}filed by ${admin}`,
      );
    });

    await test.step("The history table shows the chosen answer", async () => {
      await entry.click();
      const sheet = historySheet(page, DOSE_UNIT_CODE.display);
      await expect(sheet).toContainText("1 recording");
      await expect(sheet.getByText("No plottable values")).toBeVisible();
      await sheet.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(
        sheet
          .getByRole("row")
          .filter({ hasText: DOSE_UNIT_CODE.display })
          .getByRole("cell"),
      ).toHaveText([DOSE_UNIT_CODE.display, MILLIGRAM.display]);
    });

    await test.step("A fixed answer option is saved as text, and the list shows it", async () => {
      // Doc gap: the doc says every choice answer shows no value here.
      await page.keyboard.press("Escape");
      await submitObservationAnswers(encounter, { painSeverity: "Severe" });
      await page.reload();
      await expect(
        observationEntries(page).filter({
          hasText: PAIN_SEVERITY_CODE.display,
        }),
      ).toHaveText(`Severe${PAIN_SEVERITY_CODE.display}filed by ${admin}`);
    });
  });

  test("marking the response entered in error hides its readings from Vitals and history but not from the Observations tab", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, {
      heartRate: 70,
      temperature: 36.6,
    });
    const { responseId } = await submitObservationAnswers(encounter, {
      heartRate: 112,
      temperature: 38.1,
    });
    await markResponseEnteredInError(encounter.patientId, responseId);

    await test.step("Every observation of the response is entered in error", async () => {
      const observations = await listObservations(encounter.patientId, {
        encounter: encounter.encounterId,
      });
      expect(
        observations.map((item) => `${item.value.value}:${item.status}`).sort(),
      ).toEqual([
        "112:entered_in_error",
        "36.6:final",
        "38.1:entered_in_error",
        "70:final",
      ]);
    });

    await test.step("The Vitals panel shows the valid readings only", async () => {
      await page.goto(`${encounter.path}/updates`);
      const panel = vitalsPanel(page);
      await expect(
        vitalRow(panel, "Pulse").getByRole("cell", {
          name: "70 /min",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        vitalRow(panel, "Temperature").getByRole("cell", {
          name: "36.6 Cel",
          exact: true,
        }),
      ).toBeVisible();
      await expect(panel).not.toContainText("112");
      await expect(panel).not.toContainText("38.1");
    });

    await test.step("The Observations tab still lists them, with no marker", async () => {
      await page.getByRole("tab", { name: "Observations" }).click();
      const entries = observationEntries(page);
      await expect(entries).toHaveCount(4);
      await expect(entries.filter({ hasText: /^112/ })).toHaveCount(1);
      await expect(entries.filter({ hasText: /^38\.1/ })).toHaveCount(1);
      await expect(page.getByText(/entered in error/i)).toHaveCount(0);
    });

    await test.step("The history panel leaves them out", async () => {
      await observationEntries(page)
        .filter({ hasText: VITAL_CODES.heartRate.display })
        .first()
        .click();
      const sheet = historySheet(page, VITAL_CODES.heartRate.display);
      await expect(sheet).toContainText("1 recording");
      await sheet.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(
        sheet
          .getByRole("row")
          .filter({ hasText: VITAL_CODES.heartRate.display }),
      ).not.toContainText("112");
    });
  });

  test("a component group records one observation that the Observations tab does not list", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, {
      panelSystolic: 124,
      panelDiastolic: 82,
    });

    await test.step("The group is one observation, with the answers as components", async () => {
      const observations = await listObservations(encounter.patientId);
      expect(observations).toHaveLength(1);
      expect(observations[0]).toMatchObject({
        status: "final",
        value_type: "group",
        main_code: { code: BLOOD_PRESSURE_PANEL_CODE.code },
        component: [
          {
            code: { code: VITAL_CODES.systolic.code },
            value: { value: "124" },
          },
          {
            code: { code: VITAL_CODES.diastolic.code },
            value: { value: "82" },
          },
        ],
      });
    });

    await test.step("The Observations tab lists neither the group nor its answers", async () => {
      await page.goto(`${encounter.path}/observations`);
      await expect(
        page.getByText("No Observations", { exact: true }),
      ).toBeVisible();
    });

    await test.step("The answers are no readings of their own on the Vitals panel", async () => {
      const readings = page.waitForResponse((response) =>
        response.url().includes("/observation/analyse/"),
      );
      await page.getByRole("tab", { name: "Overview" }).click();
      await readings;
      await expect(
        page.getByRole("button", { name: "Forms", exact: true }),
      ).toBeVisible();
      await expect(vitalsPanel(page)).toHaveCount(0);
    });
  });
});
