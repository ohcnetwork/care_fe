import { expect, test, type Locator, type Page } from "@playwright/test";
import { setEncounterStatus } from "tests/helper/encounter";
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
  recordObservation,
} from "./observationSeed";

test.use({ storageState: "tests/.auth/user.json" });

const PRIMARY_PARAMETERS = [
  "Blood Pressure",
  "Pulse",
  "Temperature",
  "GRBS",
  "Body height",
  "Body weight",
  "Respiratory Rate",
  "SpO2",
  "FiO2",
  "Girth",
];

async function openPlots(page: Page, path: string) {
  await page.goto(`${path}/plots`);
  await expect(page.getByRole("tab", { name: "Plots" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

/** Opens a chart's tab (Graph, Recent Data or Full History). */
async function chartTab(card: Locator, name: string) {
  await card.getByRole("tab", { name, exact: true }).click();
  await expect(card.getByRole("tab", { name, exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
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

  test("switches chart sets and reads a chart on Graph, Recent Data and Full History", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const admin = await adminDisplayName();
    await submitObservationAnswers(
      encounter,
      { heartRate: 72 },
      { notes: { heartRate: "Resting" } },
    );
    await submitObservationAnswers(encounter, { heartRate: 80 });

    await openPlots(page, encounter.path);
    const pulse = chartCard(page, "Pulse");

    await test.step("The first chart set opens with its charts on Graph", async () => {
      await expect(
        page.getByRole("tab", { name: "Primary Parameters" }),
      ).toHaveAttribute("aria-selected", "true");
      for (const name of [
        "ABG Analysis",
        "Respiratory Support",
        "Nutrition",
        "Dialysis",
      ]) {
        await expect(
          page.getByRole("tab", { name, exact: true }),
        ).toBeVisible();
      }
      for (const title of PRIMARY_PARAMETERS) {
        await expect(chartCard(page, title)).toBeVisible();
      }
      await expect(pulse.getByRole("tab", { name: "Graph" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(pulse.locator(".recharts-line-curve")).toBeVisible();
      await expect(pulse.getByText("No data available")).toHaveCount(0);
      await expect(
        chartCard(page, "GRBS").getByText("No data available"),
      ).toBeVisible();
    });

    await test.step("Recent Data lists the values with who entered them and the notes", async () => {
      await chartTab(pulse, "Recent Data");
      await expect(pulse.getByRole("columnheader")).toHaveText([
        "Time",
        "Values",
        "Entered By",
        "Notes",
      ]);
      const rows = pulse.getByRole("row").filter({ hasText: "Pulse:" });
      await expect(rows).toHaveCount(2);
      const first = rows.filter({ hasText: "Pulse:72" });
      // Entered By shows the user's avatar initials and name.
      await expect(first.getByRole("cell").nth(2)).toContainText(admin);
      await expect(first.getByRole("cell").nth(3)).toHaveText("Pulse: Resting");
      await expect(rows.filter({ hasText: "Pulse:80" })).toHaveCount(1);
    });

    await test.step("Full History lists every value of the chart's codes, newest first", async () => {
      await chartTab(pulse, "Full History");
      await expect(pulse.getByRole("columnheader")).toHaveText([
        "Time",
        "Code",
        "Value",
        "Entered by",
        "Notes",
      ]);
      const rows = pulse.getByRole("row").filter({ hasText: admin });
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0).getByRole("cell").nth(1)).toHaveText("Pulse");
      await expect(rows.nth(0).getByRole("cell").nth(2)).toHaveText("80");
      await expect(rows.nth(1).getByRole("cell").nth(2)).toHaveText("72");
      await expect(rows.nth(1).getByRole("cell").nth(4)).toHaveText("Resting");
    });

    await test.step("Another chart set opens its own charts and stays chosen after a reload", async () => {
      await page
        .getByRole("tab", { name: "ABG Analysis", exact: true })
        .click();
      await expect(page).toHaveURL(/[?&]plot=abg-analysis(&|$)/);
      await page.reload();
      await expect(
        page.getByRole("tab", { name: "ABG Analysis", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(chartCard(page, "PH")).toBeVisible();
      await expect(
        chartCard(page, "PH").getByText("No data available"),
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

    await openPlots(page, encounter.path);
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
        sheet.getByRole("tab", { name: "Plots", exact: true }),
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

    await openPlots(page, encounter.path);
    const sheet = await openChartHistory(page, "Temperature");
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

  test("leaves entered-in-error readings out of Graph, Recent Data and the history panel but lists them in Full History", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const admin = await adminDisplayName();
    await submitObservationAnswers(encounter, { heartRate: 72 });
    const { responseId } = await submitObservationAnswers(encounter, {
      heartRate: 150,
    });
    await markResponseEnteredInError(encounter.patientId, responseId);

    await openPlots(page, encounter.path);
    const pulse = chartCard(page, "Pulse");

    await test.step("Recent Data (the values the graph draws) has only the valid reading", async () => {
      await chartTab(pulse, "Recent Data");
      const rows = pulse.getByRole("row").filter({ hasText: "Pulse:" });
      await expect(rows).toHaveCount(1);
      await expect(rows.getByRole("cell").nth(1)).toHaveText("Pulse:72");
    });

    await test.step("Full History still lists the entered-in-error value, unmarked", async () => {
      await chartTab(pulse, "Full History");
      const rows = pulse.getByRole("row").filter({ hasText: admin });
      await expect(rows).toHaveCount(2);
      expect(
        await rows.evaluateAll((items) =>
          items.map((row) => row.querySelectorAll("td")[2]?.textContent),
        ),
      ).toEqual(expect.arrayContaining(["150", "72"]));
      await expect(pulse.getByText(/entered in error/i)).toHaveCount(0);
    });

    await test.step("The history panel leaves it out", async () => {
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

    await page.goto(`${encounter.path}/observations`);
    await observationEntries(page)
      .filter({ hasText: PAIN_SEVERITY_CODE.display })
      .click();
    const sheet = historySheet(page, PAIN_SEVERITY_CODE.display);
    await expect(sheet).toContainText("1 recording");
    await expect(sheet.getByText("No plottable values")).toBeVisible();
    await sheet.getByRole("tab", { name: "Table", exact: true }).click();
    await expect(historyRow(sheet, PAIN_SEVERITY_CODE.display)).toContainText(
      "Moderate",
    );
  });

  test("retries a failed history load", async ({ page }) => {
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, { heartRate: 66 });
    const historyList = (url: URL) =>
      url.pathname === `/api/v1/patient/${encounter.patientId}/observation/` &&
      url.searchParams.get("codes") === VITAL_CODES.heartRate.code &&
      url.searchParams.has("status");
    await page.route(historyList, (route) =>
      route.fulfill({ status: 500, json: { detail: "Server error" } }),
    );

    await openPlots(page, encounter.path);
    const sheet = await openChartHistory(page, "Pulse");
    await expect(
      sheet.getByText("Could not load this clinical information. Try again.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(sheet).not.toContainText(/\d+ recordings?/);

    await page.unroute(historyList);
    await sheet.getByRole("button", { name: "Try Again" }).click();
    await expect(sheet).toContainText("1 recording");
    await expect(
      sheet.getByText("Could not load this clinical information. Try again."),
    ).toHaveCount(0);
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
      await openPlots(page, encounter.path);
      const sheet = await openChartHistory(page, "Pulse");
      await expect(sheet).toContainText("Current Encounter");
      await expect(sheet).toContainText("1 recording");
      await expect(
        sheet.getByRole("checkbox", {
          name: "Show current encounter recordings",
        }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
