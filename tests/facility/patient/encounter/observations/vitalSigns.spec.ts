import { expect, test, type Page } from "@playwright/test";
import {
  format,
  isSameDay,
  isToday,
  isYesterday,
  subDays,
  subMinutes,
} from "date-fns";
import {
  listObservations,
  markResponseEnteredInError,
  submitObservationAnswers,
  VITAL_CODES,
} from "tests/helper/observations";
import { getFacilityId } from "tests/support/facilityId";

import { createReportViaApi } from "../serviceRequests/diagnosticReport";
import { LAB_TESTS, orderLabTest } from "../serviceRequests/specimen";
import {
  adminDisplayName,
  CELSIUS,
  createVitalDefinition,
  historySheet,
  newObservationEncounter,
  PER_MIN,
  PERCENT,
  recordObservation,
  saveTestResults,
  VITAL_ROWS,
  vitalRow,
  vitalsPanel,
} from "./observationSeed";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * The heading of each Vitals column, as the doc describes it: the first
 * column of a day shows Today, Yesterday or the day and month before the
 * time; the other columns of that day show only the time.
 */
function columnLabels(times: Date[]) {
  return times.map((time, index) => {
    const clock = format(time, "hh:mm a");
    if (index > 0 && isSameDay(time, times[index - 1])) return clock;
    const day = isToday(time)
      ? "Today"
      : isYesterday(time)
        ? "Yesterday"
        : format(time, "dd MMM");
    return `${day} · ${clock}`;
  });
}

function isAnalyse(url: URL, patientId: string) {
  return url.pathname === `/api/v1/patient/${patientId}/observation/analyse/`;
}

/** Opens the Overview and waits for the Vitals panel's readings to load. */
async function openOverview(page: Page, path: string, patientId: string) {
  const readings = page.waitForResponse(
    (response) =>
      isAnalyse(new URL(response.url()), patientId) &&
      response.request().method() === "POST",
  );
  await page.goto(`${path}/updates`);
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await readings;
}

test.describe("Vitals panel", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("shows the Vitals panel only after a vital is recorded, with the standard rows, units and default ranges", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const admin = await adminDisplayName();
    const panel = vitalsPanel(page);

    await test.step("Without a vital sign, the Overview has no Vitals panel", async () => {
      await openOverview(page, encounter.path, encounter.patientId);
      await expect(
        page.getByRole("button", { name: "Forms", exact: true }),
      ).toBeVisible();
      await expect(panel).toHaveCount(0);
    });

    await submitObservationAnswers(encounter, {
      systolic: 118,
      diastolic: 76,
      heartRate: 72,
      temperature: 36.8,
      respiratoryRate: 18,
      spo2: 98,
    });
    const [taken] = await listObservations(encounter.patientId, {
      encounter: encounter.encounterId,
    });

    await test.step("After a fill, the panel lists the six vitals in order with their units", async () => {
      await openOverview(page, encounter.path, encounter.patientId);
      await expect(panel).toBeVisible();
      await expect(panel.getByRole("row").getByRole("button")).toHaveText(
        VITAL_ROWS.map(({ name }) => name),
      );
      // A form records no range, so each row takes the normal range of its
      // chart's adult default (NEWS2), where the chart has one: the
      // diastolic pressure has none. A bound shared with a flagged range
      // belongs to that range, so the normal range starts above it.
      await expect(panel.getByRole("rowheader")).toHaveText([
        "Systolic(111–219 mm[Hg])",
        "Diastolicmm[Hg]",
        "Pulse(51–90 /min)",
        "Temperature(36.1–38.0 Cel)",
        "Respiratory Rate(12–20 /min)",
        "SpO2(96–100 %)",
      ]);
    });

    await test.step("One column, marked as the latest reading, with each value", async () => {
      await expect(panel.getByRole("columnheader")).toHaveCount(2);
      await expect(panel.getByRole("columnheader").nth(1)).toHaveAccessibleName(
        `Latest reading ${columnLabels([new Date(taken.effective_datetime)])[0]}`,
      );
      const values = ["118", "76", "72", "36.8", "18", "98"];
      const names = [
        "118 mm[Hg]",
        "76 mm[Hg]",
        "72 /min",
        "36.8 Cel",
        "18 /min",
        "98 %",
      ];
      for (const [index, { name }] of VITAL_ROWS.entries()) {
        const cell = vitalRow(panel, name).getByRole("cell");
        await expect(cell).toHaveText(values[index]);
        await expect(cell).toHaveAccessibleName(names[index]);
      }
      await expect(
        panel.getByText(`Latest reading · entered by ${admin}`, {
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Values inside the default ranges are not flagged", async () => {
      await expect(
        panel.getByRole("switch", { name: "Abnormal only" }),
      ).toHaveCount(0);
    });
  });

  test("shows the four latest reading times, newest first, with day labels", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const admin = await adminDisplayName();
    const now = new Date();
    const readings = [
      { value: "72", at: subMinutes(now, 1) },
      { value: "74", at: subMinutes(now, 3) },
      { value: "78", at: subDays(now, 1) },
      { value: "80", at: subDays(now, 3) },
      { value: "82", at: subDays(now, 4) },
    ];
    for (const { value, at } of readings) {
      await recordObservation(encounter, {
        code: VITAL_CODES.heartRate,
        value,
        unit: PER_MIN,
        effectiveAt: at,
      });
    }
    const shown = readings.slice(0, 4);
    const labels = columnLabels(shown.map(({ at }) => at));

    await test.step("Open the encounter's Overview", async () => {
      await openOverview(page, encounter.path, encounter.patientId);
    });

    const panel = vitalsPanel(page);

    await test.step("The columns are the four latest reading times, newest first", async () => {
      const headers = panel.getByRole("columnheader");
      await expect(headers).toHaveCount(5);
      await expect(headers.nth(0)).toHaveText("Component");
      await expect(headers.nth(1)).toHaveAccessibleName(
        `Latest reading ${labels[0]}`,
      );
      for (const [index, label] of labels.entries()) {
        await expect(headers.nth(index + 1)).toHaveText(label);
      }
    });

    await test.step("Pulse shows the four latest readings", async () => {
      const pulse = vitalRow(panel, "Pulse");
      await expect(pulse.getByRole("cell")).toHaveText(
        shown.map(({ value }) => value),
      );
      await expect(panel.getByText("82", { exact: true })).toHaveCount(0);
    });

    await test.step("Other vitals show - and the panel names who entered the readings", async () => {
      // Vitals with no reading at a time show "-".
      const systolic = vitalRow(panel, "Systolic").getByRole("cell");
      await expect(systolic).toHaveText(["-", "-", "-", "-"]);
      await expect(systolic.first()).toHaveAccessibleName("No reading");

      await expect(
        panel.getByText(`Latest 4 readings · last entered by ${admin}`, {
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test("opens the history panel from All readings and from a vital name", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const vitals = {
      systolic: 120,
      diastolic: 80,
      temperature: 37,
      respiratoryRate: 16,
      spo2: 97,
    };
    await submitObservationAnswers(encounter, { ...vitals, heartRate: 72 });
    await submitObservationAnswers(encounter, { ...vitals, heartRate: 80 });

    await openOverview(page, encounter.path, encounter.patientId);
    const panel = vitalsPanel(page);

    await test.step("All readings opens the history of every vital in the panel", async () => {
      await panel.getByRole("button", { name: "All readings" }).click();
      const sheet = historySheet(page, "Vitals");
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText("All Encounters");
      await expect(sheet).toContainText("12 recordings");
      // One chart per recorded vital (in the order the readings load).
      const charts = sheet.getByRole("heading", { level: 3 });
      await expect(charts).toHaveCount(6);
      expect((await charts.allTextContents()).sort()).toEqual(
        Object.values(VITAL_CODES)
          .map(({ display }) => display)
          .sort(),
      );
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    });

    await test.step("A vital's name opens the history of that vital", async () => {
      await vitalRow(panel, "Pulse")
        .getByRole("button", { name: "Pulse", exact: true })
        .click();
      const sheet = historySheet(page, "Pulse");
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText("2 recordings");
      await sheet.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(sheet.getByText("Showing all 2 recordings")).toBeVisible();
      await expect(
        sheet
          .getByRole("row")
          .filter({ hasText: VITAL_CODES.heartRate.display })
          .getByRole("cell"),
      ).toHaveText([
        VITAL_CODES.heartRate.display,
        "80per minute",
        "72per minute",
      ]);
    });
  });

  test("flags test results outside the normal range, shows the range, and filters with Abnormal only", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const [pulseDefinition, spo2Definition] = await Promise.all([
      createVitalDefinition(facilityId, VITAL_CODES.heartRate, PER_MIN, {
        low: { max: 59 },
        normal: { min: 60, max: 100 },
        high: { min: 101 },
      }),
      createVitalDefinition(facilityId, VITAL_CODES.spo2, PERCENT, {
        low: { max: 94 },
        normal: { min: 95, max: 100 },
      }),
    ]);
    // Above the adult default range of the Temperature chart (36.1–38.0).
    await submitObservationAnswers(encounter, { temperature: 38.6 });
    const order = await orderLabTest(
      facilityId,
      encounter.encounterId,
      LAB_TESTS.lipidPanel,
    );
    const report = await createReportViaApi(encounter.patientId, order);
    await saveTestResults(encounter, report.id, [
      { definition: pulseDefinition, value: "130", unit: PER_MIN },
      { definition: spo2Definition, value: "91", unit: PERCENT },
    ]);

    await openOverview(page, encounter.path, encounter.patientId);
    const panel = vitalsPanel(page);
    const pulse = vitalRow(panel, "Pulse");
    const spo2 = vitalRow(panel, "SpO2");
    const temperature = vitalRow(panel, "Temperature");

    await test.step("Test results show their normal range and unit, and flag the value", async () => {
      await expect(pulse.getByRole("rowheader")).toHaveText(
        "Pulse(60–100 /min)",
      );
      await expect(spo2.getByRole("rowheader")).toHaveText("SpO2(95–100 %)");
      const high = pulse.getByRole("cell", { name: "130 /min High" });
      await expect(high).toHaveText("130");
      await expect(high).toHaveAttribute("title", "High");
      const low = spo2.getByRole("cell", { name: "91 % Low" });
      await expect(low).toHaveText("91");
      await expect(low).toHaveAttribute("title", "Low");
    });

    await test.step("A vital recorded with a form is flagged by its chart's default range", async () => {
      await expect(temperature.getByRole("rowheader")).toHaveText(
        `Temperature(36.1–38.0 ${CELSIUS.code})`,
      );
      const high = temperature.getByRole("cell", { name: "38.6 Cel High" });
      await expect(high).toHaveText("38.6");
      await expect(high).toHaveAttribute("title", "High");
    });

    await test.step("Abnormal only shows just the rows with a flagged value", async () => {
      const abnormalOnly = panel.getByRole("switch", { name: "Abnormal only" });
      await expect(abnormalOnly).not.toBeChecked();
      await expect(panel.getByRole("row").getByRole("button")).toHaveText(
        VITAL_ROWS.map(({ name }) => name),
      );
      await abnormalOnly.click();
      await expect(abnormalOnly).toBeChecked();
      await expect(panel.getByRole("row").getByRole("button")).toHaveText([
        "Pulse",
        "Temperature",
        "SpO2",
      ]);
      await abnormalOnly.click();
      await expect(panel.getByRole("row").getByRole("button")).toHaveText(
        VITAL_ROWS.map(({ name }) => name),
      );
    });
  });

  test("names a highlighted reading by its direction when the interpretation has no display", async ({
    page,
  }) => {
    // The backend always gives a computed interpretation a display, so the
    // fallback names can only be reached with a mocked analysis.
    const encounter = await newObservationEncounter(facilityId);
    const takenAt = new Date().toISOString();
    const mocked: Record<
      string,
      { value: string; unit: string; interpretation: object }
    > = {
      [VITAL_CODES.heartRate.code]: {
        value: "140",
        unit: "/min",
        interpretation: { highlight: true, code: { code: "HH" } },
      },
      [VITAL_CODES.spo2.code]: {
        value: "86",
        unit: "%",
        interpretation: { highlight: true, code: { code: "LU" } },
      },
      [VITAL_CODES.temperature.code]: {
        value: "39.9",
        unit: "Cel",
        interpretation: { highlight: true },
      },
      [VITAL_CODES.respiratoryRate.code]: {
        value: "18",
        unit: "/min",
        interpretation: { highlight: false, code: { code: "N" } },
      },
    };
    await page.route(
      (url) => isAnalyse(url, encounter.patientId),
      async (route) => {
        const { codes } = route.request().postDataJSON() as {
          codes: { system: string; code: string }[];
        };
        await route.fulfill({
          json: {
            results: codes.map((code) => {
              const reading = mocked[code.code];
              return {
                code,
                results: reading
                  ? [
                      {
                        id: crypto.randomUUID(),
                        status: "final",
                        main_code: code,
                        value_type: "decimal",
                        effective_datetime: takenAt,
                        value: {
                          value: reading.value,
                          unit: { code: reading.unit },
                        },
                        interpretation: reading.interpretation,
                        reference_range: [],
                        component: [],
                        data_entered_by: {
                          id: crypto.randomUUID(),
                          username: "e2e",
                          first_name: "Mock",
                          last_name: "Reader",
                        },
                      },
                    ]
                  : [],
              };
            }),
          },
        });
      },
    );

    await test.step("Open the encounter's Overview", async () => {
      await openOverview(page, encounter.path, encounter.patientId);
    });

    const panel = vitalsPanel(page);

    await test.step("Each highlighted reading is named by its direction", async () => {
      await expect(
        vitalRow(panel, "Pulse").getByRole("cell", {
          name: "140 /min Above normal range",
        }),
      ).toBeVisible();
      await expect(
        vitalRow(panel, "SpO2").getByRole("cell", {
          name: "86 % Below normal range",
        }),
      ).toBeVisible();
      await expect(
        vitalRow(panel, "Temperature").getByRole("cell", {
          name: "39.9 Cel Abnormal",
        }),
      ).toBeVisible();
      // An interpretation that is not highlighted is no flag.
      await expect(
        vitalRow(panel, "Respiratory Rate").getByRole("cell", {
          name: "18 /min",
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Abnormal only shows the flagged rows", async () => {
      await panel.getByRole("switch", { name: "Abnormal only" }).click();
      await expect(panel.getByRole("row").getByRole("button")).toHaveText([
        "Pulse",
        "Temperature",
        "SpO2",
      ]);
    });
  });

  test("leaves readings of an entered-in-error response out of the panel", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const { responseId: first } = await submitObservationAnswers(encounter, {
      heartRate: 72,
    });
    const { responseId: second } = await submitObservationAnswers(encounter, {
      heartRate: 96,
    });
    await markResponseEnteredInError(encounter.patientId, second);
    const panel = vitalsPanel(page);

    await test.step("The panel and its history show only the valid reading", async () => {
      await openOverview(page, encounter.path, encounter.patientId);
      await expect(
        vitalRow(panel, "Pulse").getByRole("cell", {
          name: "72 /min",
          exact: true,
        }),
      ).toBeVisible();
      await expect(panel.getByText("96", { exact: true })).toHaveCount(0);
      await vitalRow(panel, "Pulse")
        .getByRole("button", { name: "Pulse", exact: true })
        .click();
      const sheet = historySheet(page, "Pulse");
      await expect(sheet).toContainText("1 recording");
      await sheet.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(
        sheet
          .getByRole("row")
          .filter({ hasText: VITAL_CODES.heartRate.display }),
      ).not.toContainText("96");
    });

    await test.step("With every reading entered in error, the panel is gone", async () => {
      await markResponseEnteredInError(encounter.patientId, first);
      await openOverview(page, encounter.path, encounter.patientId);
      await expect(
        page.getByRole("button", { name: "Forms", exact: true }),
      ).toBeVisible();
      await expect(panel).toHaveCount(0);
    });
  });

  test("shows a load error and loads the readings again with Try Again", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, { heartRate: 72 });
    const fail = (url: URL) => isAnalyse(url, encounter.patientId);
    await page.route(fail, (route) =>
      route.fulfill({ status: 500, json: { detail: "Server error" } }),
    );

    await test.step("Open the encounter's Overview", async () => {
      await openOverview(page, encounter.path, encounter.patientId);
    });

    const panel = vitalsPanel(page);

    await test.step("The panel shows the load error", async () => {
      await expect(
        panel.getByText(
          "Could not load this clinical information. Try again.",
          {
            exact: true,
          },
        ),
      ).toBeVisible();
      await expect(panel.getByRole("table")).toHaveCount(0);
    });

    await test.step("Try Again loads the readings", async () => {
      await page.unroute(fail);
      await panel.getByRole("button", { name: "Try Again" }).click();
      await expect(
        vitalRow(panel, "Pulse").getByRole("cell", {
          name: "72 /min",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        panel.getByText("Could not load this clinical information. Try again."),
      ).toHaveCount(0);
    });
  });
});
