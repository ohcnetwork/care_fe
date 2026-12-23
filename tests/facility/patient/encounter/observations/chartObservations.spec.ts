import { expect, test, type Locator, type Page } from "@playwright/test";
import { subHours } from "date-fns";
import { setEncounterStatus } from "tests/helper/encounter";
import { serveExampleObservationCharts } from "tests/helper/observationCharts";
import {
  markResponseEnteredInError,
  PAIN_SEVERITY_CODE,
  submitObservationAnswers,
  VITAL_CODES,
} from "tests/helper/observations";
import { createTestPatient } from "tests/helper/patient";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

import {
  adminDisplayName,
  chartCard,
  FAHRENHEIT,
  historySheet,
  newObservationEncounter,
  observationEntries,
  PER_MIN,
  recordObservation,
} from "./observationSeed";

test.use({ storageState: "tests/.auth/user.json" });

/** The charts of the shipped Primary Parameters set, other than Pulse. */
const OTHER_PRIMARY_CHARTS = [
  "Blood Pressure",
  "Temperature",
  "Respiratory Rate",
  "SpO2",
];

async function openCharts(page: Page, path: string) {
  await page.goto(`${path}/plots`);
  await expect(
    page.getByRole("tab", { name: "Observation charts", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
}

/** The chart of a card, named by its summary of the readings drawn. */
function chartOf(card: Locator, summary: string | RegExp) {
  return card.getByRole("group", { name: summary });
}

/** A row of the charts' table, by the start of its measurement name. */
function tableRow(page: Page, name: RegExp) {
  return page
    .getByRole("table")
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name }) });
}

/** Opens the history panel from a chart's title. */
async function openChartHistory(page: Page, title: string) {
  await chartCard(page, title)
    .getByRole("button", { name: title, exact: true })
    .click();
  const sheet = historySheet(page, title);
  await expect(sheet).toBeVisible();
  return sheet;
}

/** The Table tab row of a code in the history panel. */
function historyRow(sheet: Locator, name: string) {
  return sheet.getByRole("row").filter({
    has: sheet.page().getByText(name, { exact: true }),
  });
}

test.describe("Chart observations over time", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("charts recorded readings against the default range, with each reading's note and who entered it, and lists them in the table", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const admin = await adminDisplayName();
    // Two hours apart, so the readings are two points and two table columns.
    await recordObservation(encounter, {
      code: VITAL_CODES.heartRate,
      value: "72",
      unit: PER_MIN,
      effectiveAt: subHours(new Date(), 2),
      note: "Resting",
    });
    await submitObservationAnswers(encounter, { heartRate: 80 });

    await openCharts(page, encounter.path);
    const pulse = chartCard(page, "Pulse");

    await test.step("The shipped chart set charts the readings against the adult default range", async () => {
      await expect(
        page.getByRole("tab", { name: "Primary Parameters", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        chartOf(
          pulse,
          "Pulse: 2 readings, latest 80 bpm, 0 outside the normal range. Use the arrow keys to move between readings.",
        ),
      ).toBeVisible();
      await expect(pulse.getByText("NEWS2 0: 51–90 bpm")).toBeVisible();
      await expect(
        pulse.getByTitle("Change since the previous reading"),
      ).toHaveText("+8");
    });

    await test.step("Charts without readings are listed by name, not drawn", async () => {
      await expect(page.getByText("No readings in this window:")).toBeVisible();
      for (const title of OTHER_PRIMARY_CHARTS) {
        await expect(
          page.getByRole("button", { name: title, exact: true }),
        ).toBeVisible();
        await expect(chartCard(page, title)).toHaveCount(0);
      }
    });

    await test.step("The earlier reading shows its note and who entered it", async () => {
      await chartOf(pulse, /^Pulse: 2 readings/).focus();
      await page.keyboard.press("ArrowLeft");
      await expect(pulse.getByRole("status")).toContainText("72");
      await expect(pulse.getByRole("status")).toContainText(admin);
      await page.keyboard.press("Enter");
      const details = page.getByRole("dialog");
      await expect(details).toContainText("72");
      await expect(details).toContainText("Resting");
      await expect(details).toContainText(`Entered by ${admin}`);
      await page.keyboard.press("Escape");
      await expect(details).toHaveCount(0);
    });

    await test.step("The table lists only the charted measurement, newest reading first", async () => {
      await page.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(page).toHaveURL(/[?&]view=table(&|$)/);
      await expect(page.getByRole("rowheader")).toHaveText([
        "Pulsebpm · NEWS2 0: 51–90",
      ]);
      await expect(tableRow(page, /^Pulse/).getByRole("cell")).toHaveText([
        "80",
        "72",
      ]);
    });
  });

  test("switches chart sets, and the chosen set stays after a reload", async ({
    page,
  }) => {
    // The shipped file has one chart set; an instance's own file has more.
    await serveExampleObservationCharts(page);
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, { heartRate: 76 });

    await openCharts(page, encounter.path);

    await test.step("The first chart set opens, with a tab for each set", async () => {
      await expect(
        page.getByRole("tab", { name: "Primary Parameters", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      for (const name of [
        "ABG Analysis",
        "Respiratory Support",
        "Intake & output",
      ]) {
        await expect(
          page.getByRole("tab", { name, exact: true }),
        ).toBeVisible();
      }
      await expect(
        chartOf(chartCard(page, "Pulse"), /^Pulse: 1 readings, latest 76 bpm/),
      ).toBeVisible();
    });

    await test.step("Another set shows its own charts and stays chosen after a reload", async () => {
      await page
        .getByRole("tab", { name: "ABG Analysis", exact: true })
        .click();
      await expect(page).toHaveURL(/[?&]plot=abg-analysis(&|$)/);
      await page.reload();
      await expect(
        page.getByRole("tab", { name: "ABG Analysis", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        page.getByText(
          "No readings in this window. Open a chart to see its history:",
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "PH", exact: true }),
      ).toBeVisible();
      await expect(chartCard(page, "Pulse")).toHaveCount(0);
    });
  });

  test("opens the history panel from a chart title and limits it to the current encounter", async ({
    page,
  }) => {
    const patientId = await createTestPatient("Observations");
    const earlier = await newObservationEncounter(facilityId, patientId);
    await submitObservationAnswers(earlier, { systolic: 130, diastolic: 85 });
    await setEncounterStatus(earlier.encounterId, "completed");
    const encounter = await newObservationEncounter(facilityId, patientId);
    await submitObservationAnswers(encounter, { systolic: 120 });
    await submitObservationAnswers(encounter, { systolic: 118, diastolic: 76 });

    await openCharts(page, encounter.path);
    const sheet = await openChartHistory(page, "Blood Pressure");
    const currentOnly = sheet.getByRole("checkbox", {
      name: "Show current encounter recordings",
    });
    const systolic = historyRow(sheet, VITAL_CODES.systolic.display);
    const diastolic = historyRow(sheet, VITAL_CODES.diastolic.display);

    await test.step("The panel opens on all encounters, with a chart for each code", async () => {
      await expect(sheet).toContainText("All Encounters");
      await expect(sheet).toContainText("5 recordings");
      await expect(currentOnly).not.toBeChecked();
      await expect(
        sheet.getByRole("tab", { name: "Charts", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(sheet.getByRole("heading", { level: 3 })).toHaveCount(2);
      for (const name of [
        VITAL_CODES.systolic.display,
        VITAL_CODES.diastolic.display,
      ]) {
        await expect(
          sheet.getByRole("heading", { level: 3, name, exact: true }),
        ).toBeVisible();
      }
      await expect(
        sheet.getByRole("button", { name: "Newest →" }).first(),
      ).toBeVisible();
      // With every value loaded, the last one carries the Latest label.
      await expect(sheet.getByText("Latest", { exact: true })).toHaveCount(2);
    });

    await test.step("The Table tab has one row per code and one column per time", async () => {
      await sheet.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(
        sheet.getByRole("heading", { name: "Observation History" }),
      ).toBeVisible();
      await expect(sheet.getByText("Showing all 5 recordings")).toBeVisible();
      await expect(sheet.getByRole("columnheader").first()).toHaveText(
        "Component",
      );
      await expect(systolic).toContainText("118");
      await expect(systolic).toContainText("120");
      await expect(systolic).toContainText("130");
      await expect(diastolic).toContainText("76");
      await expect(diastolic).toContainText("85");
      // A code without a value at a time shows "-".
      await expect(
        diastolic.getByRole("cell", { name: "-", exact: true }).first(),
      ).toBeVisible();
    });

    await test.step("Show current encounter recordings leaves out the earlier encounter", async () => {
      await currentOnly.check();
      await expect(sheet).toContainText("Current Encounter");
      await expect(sheet).toContainText("3 recordings");
      await sheet.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(systolic).toContainText("118");
      await expect(systolic).not.toContainText("130");
      await expect(diastolic).not.toContainText("85");

      await currentOnly.uncheck();
      await expect(sheet).toContainText("All Encounters");
      await expect(sheet).toContainText("5 recordings");
    });
  });

  test("draws one chart per unit in the history panel", async ({ page }) => {
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, { temperature: 37.1 });
    await recordObservation(encounter, {
      code: VITAL_CODES.temperature,
      value: "99.1",
      unit: FAHRENHEIT,
    });

    const sheet = await test.step("Open the Temperature history", async () => {
      await openCharts(page, encounter.path);
      return openChartHistory(page, "Temperature");
    });

    await test.step("The panel draws one chart per unit", async () => {
      await expect(sheet).toContainText("2 recordings");
      await expect(sheet.getByRole("heading", { level: 3 })).toHaveText([
        /^Body temperature\s*\(degree (Celsius|Fahrenheit)\)$/,
        /^Body temperature\s*\(degree (Celsius|Fahrenheit)\)$/,
      ]);
      await expect(
        sheet.getByRole("heading", { level: 3, name: /degree Celsius/ }),
      ).toHaveCount(1);
      await expect(
        sheet.getByRole("heading", { level: 3, name: /degree Fahrenheit/ }),
      ).toHaveCount(1);
    });
  });

  test("leaves entered-in-error readings out of the chart, its table and the history panel", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, { heartRate: 72 });
    const { responseId } = await submitObservationAnswers(encounter, {
      heartRate: 150,
    });
    await markResponseEnteredInError(encounter.patientId, responseId);

    await openCharts(page, encounter.path);
    const pulse = chartCard(page, "Pulse");

    await test.step("The chart draws only the valid reading, so nothing is flagged", async () => {
      // 150 would be Critically high on the adult default range.
      await expect(
        chartOf(
          pulse,
          /^Pulse: 1 readings, latest 72 bpm, 0 outside the normal range\./,
        ),
      ).toBeVisible();
      await expect(pulse.getByRole("status")).not.toContainText("150");
      await expect(pulse.getByText("Critically high")).toHaveCount(0);
    });

    await test.step("The table lists only the valid reading", async () => {
      await page.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(tableRow(page, /^Pulse/).getByRole("cell")).toHaveText([
        "72",
      ]);
    });

    await test.step("The history panel leaves it out", async () => {
      await page.getByRole("tab", { name: "Chart", exact: true }).click();
      const sheet = await openChartHistory(page, "Pulse");
      await expect(sheet).toContainText("1 recording");
      await sheet.getByRole("tab", { name: "Table", exact: true }).click();
      const row = historyRow(sheet, VITAL_CODES.heartRate.display);
      await expect(row).toContainText("72");
      await expect(row).not.toContainText("150");
    });
  });

  test("shows No plottable values for a code with only text values", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, { painSeverity: "Moderate" });

    await test.step("Open the pain severity history", async () => {
      await page.goto(`${encounter.path}/observations`);
      await observationEntries(page)
        .filter({ hasText: PAIN_SEVERITY_CODE.display })
        .click();
    });

    const sheet = historySheet(page, PAIN_SEVERITY_CODE.display);

    await test.step("The chart says No plottable values", async () => {
      await expect(sheet).toContainText("1 recording");
      await expect(sheet.getByText("No plottable values")).toBeVisible();
    });

    await test.step("The Table tab lists the text value", async () => {
      await sheet.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(historyRow(sheet, PAIN_SEVERITY_CODE.display)).toContainText(
        "Moderate",
      );
    });
  });

  test("retries a failed history load", async ({ page }) => {
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, { heartRate: 66 });
    // The Pulse history panel lists the Pulse chart's codes only; the board
    // above it lists every chart's codes at once.
    const historyList = (url: URL) => {
      const codes = url.searchParams.get("codes")?.split(",") ?? [];
      return (
        url.pathname ===
          `/api/v1/patient/${encounter.patientId}/observation/` &&
        codes.includes(VITAL_CODES.heartRate.code) &&
        !codes.includes(VITAL_CODES.systolic.code)
      );
    };
    await page.route(historyList, (route) =>
      route.fulfill({ status: 500, json: { detail: "Server error" } }),
    );

    const sheet = await test.step("Open the Pulse history", async () => {
      await openCharts(page, encounter.path);
      return openChartHistory(page, "Pulse");
    });

    await test.step("The failed load says so", async () => {
      await expect(
        sheet.getByText(
          "Could not load this clinical information. Try again.",
          {
            exact: true,
          },
        ),
      ).toBeVisible();
      await expect(sheet).not.toContainText(/\d+ recordings?/);
    });

    await test.step("Try Again loads the history", async () => {
      await page.unroute(historyList);
      await sheet.getByRole("button", { name: "Try Again" }).click();
      await expect(sheet).toContainText("1 recording");
      await expect(
        sheet.getByText("Could not load this clinical information. Try again."),
      ).toHaveCount(0);
    });
  });

  test("an encounter-only reader sees no encounter checkbox", async ({
    browser,
  }) => {
    // A Doctor in the facility's root department reads every encounter of
    // the facility. A closed encounter gives no role on the patient, so the
    // Doctor reads only this encounter's history.
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, { heartRate: 64 });
    await setEncounterStatus(encounter.encounterId, "completed");
    const doctor = await createRoleUser({ role: "Doctor" });
    const { context, page } = await newSignedInPage(browser, doctor);
    try {
      const sheet = await test.step("Open the Pulse history", async () => {
        await openCharts(page, encounter.path);
        return openChartHistory(page, "Pulse");
      });

      await test.step("The panel shows only this encounter, with no checkbox", async () => {
        await expect(sheet).toContainText("Current Encounter");
        await expect(sheet).toContainText("1 recording");
        await expect(
          sheet.getByRole("checkbox", {
            name: "Show current encounter recordings",
          }),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});
