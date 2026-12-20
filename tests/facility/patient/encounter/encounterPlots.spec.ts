import { expect, type Page, test } from "@playwright/test";
import { serveExampleObservationCharts } from "tests/helper/observationCharts";
import { guardRoute } from "tests/helper/route";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

const HOUR = 60 * 60 * 1000;
// One clock for every reading, so readings taken together share a time.
const NOW = Date.now();
const loinc = (code: string, display: string) => ({
  code,
  system: "http://loinc.org",
  display,
});
const enteredBy = {
  id: "user",
  first_name: "Test",
  last_name: "Doctor",
  username: "test",
};

/** A reading taken `hoursAgo` hours before the test runs, so it falls inside every window. */
function reading(
  code: ReturnType<typeof loinc>,
  value: string,
  hoursAgo: number,
) {
  return {
    id: `${code.code}-${hoursAgo}`,
    status: "final",
    main_code: code,
    effective_datetime: new Date(NOW - hoursAgo * HOUR).toISOString(),
    value: { value },
    note: "",
    data_entered_by: enteredBy,
  };
}

const PULSE = loinc("8867-4", "Pulse");
const SYSTOLIC = loinc("8480-6", "Systolic");
const DIASTOLIC = loinc("8462-4", "Diastolic");
const TEMPERATURE = loinc("8310-5", "Temperature");
const GRBS = loinc("2339-0", "GRBS");
const ucum = (code: string, display: string) => ({
  code,
  system: "http://unitsofmeasure.org",
  display,
});

const VITALS = [
  reading(PULSE, "112", 2),
  reading(PULSE, "108", 8),
  reading(PULSE, "84", 20),
  reading(SYSTOLIC, "88", 2),
  reading(DIASTOLIC, "56", 2),
  reading(SYSTOLIC, "128", 20),
  reading(DIASTOLIC, "82", 20),
  reading(TEMPERATURE, "37.2", 8),
  reading(GRBS, "not a number", 8),
];

/** Answers the observation list with `results`, counting the requests. */
async function stubObservationList(page: Page, results: unknown[]) {
  const requests: URL[] = [];
  await page.route(/\/api\/v1\/patient\/[^/]+\/observation\/\?/, (route) => {
    requests.push(new URL(route.request().url()));
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ count: results.length, results }),
    });
  });
  return requests;
}

/**
 * Serves the encounter under test as an ambulatory visit, whose time window is
 * picked from its readings, whatever class the setup's encounter has.
 */
async function asAmbulatoryVisit(page: Page) {
  await page.route(
    /\/api\/v1\/encounter\/[0-9a-f-]{36}\/(\?.*)?$/,
    guardRoute(async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const encounter = await response.json();
      await route.fulfill({
        response,
        json: { ...encounter, encounter_class: "amb" },
      });
    }),
  );
}

// Stop route handlers before the page closes. "wait" would hang on a route a
// handler leaves unanswered on purpose, so errors after the test are ignored.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.describe("Encounter Plots Tab", () => {
  let plotsUrl: string;

  test.beforeEach(async ({ page }) => {
    await serveExampleObservationCharts(page);
    const facilityId = getFacilityId();
    const patientId = getPatientId();
    const encounterId = getEncounterId();

    plotsUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/plots`;
  });

  const chartCard = (page: Page, title: string) =>
    page.locator('[data-slot="card"]').filter({
      has: page.getByRole("heading", { name: title, exact: true }),
    });

  test("renders empty state without crashing when plots config is empty", async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => {
      pageErrors.push(error);
    });

    await test.step("Stub the plots config endpoint with an empty array", async () => {
      await page.route("**/config/plots.json*", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: "[]",
        }),
      );
    });

    await test.step("Navigate to the observation charts tab", async () => {
      await page.goto(plotsUrl);
      await expect(
        page.getByRole("tab", { name: "Observation charts", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
    });

    await test.step("Verify the empty state renders", async () => {
      await expect(
        page.getByText("No observation charts configured"),
      ).toBeVisible();
    });

    await test.step("Verify the tab did not crash", async () => {
      expect(pageErrors).toHaveLength(0);
    });
  });

  test("lists every chart as having no readings when there are none", async ({
    page,
  }) => {
    const requests = await stubObservationList(page, []);

    await test.step("Navigate to the observation charts tab", async () => {
      await page.goto(plotsUrl);
    });

    await test.step("Verify the charts are listed without drawing them", async () => {
      await expect.poll(() => requests.length).toBeGreaterThan(0);
      await expect(page.getByText("No readings in this window.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Pulse" })).toBeVisible();
      await expect(page.locator("svg.recharts-surface")).toHaveCount(0);
    });
  });

  test("charts readings against their reference range", async ({ page }) => {
    const requests = await stubObservationList(page, VITALS);

    await test.step("Navigate to the observation charts tab", async () => {
      await page.goto(plotsUrl);
    });

    await test.step("Verify one list request loads every code of the plot", async () => {
      await expect.poll(() => requests.length).toBeGreaterThan(0);
      const codes = requests[0].searchParams.get("codes")?.split(",") ?? [];
      expect(codes).toEqual(expect.arrayContaining(["8867-4", "8480-6"]));
      expect(requests[0].searchParams.get("status")).toBe("final,amended");
    });

    await test.step("Verify the latest readings, flags and ranges", async () => {
      const pulse = chartCard(page, "Pulse");
      await expect(
        pulse.getByText("112", { exact: true }).first(),
      ).toBeVisible();
      await expect(pulse.getByText("High", { exact: true })).toBeVisible();
      // NEWS2's zero band, with the limits readings meet: a pulse of 50 is low.
      await expect(pulse.getByText("NEWS2 0: 51–90 bpm")).toBeVisible();
      await expect(pulse.getByText("+4", { exact: true })).toBeVisible();

      const bloodPressure = chartCard(page, "Blood Pressure");
      await expect(bloodPressure.getByText("88/56").first()).toBeVisible();
      await expect(bloodPressure.getByText("Critically low")).toBeVisible();

      await expect(
        chartCard(page, "Temperature").locator("svg.recharts-surface"),
      ).toBeVisible();
    });

    await test.step("Verify charts without numeric readings are listed", async () => {
      await expect(page.getByText("No readings in this window:")).toBeVisible();
      await expect(page.getByRole("button", { name: "GRBS" })).toBeVisible();
      await expect(chartCard(page, "GRBS")).toHaveCount(0);
    });
  });

  test("moves the shared cursor between readings from the keyboard", async ({
    page,
  }) => {
    await stubObservationList(page, VITALS);
    await page.goto(plotsUrl);

    const pulse = chartCard(page, "Pulse");
    const chart = pulse.getByRole("group", { name: /^Pulse: 3 readings/ });

    await test.step("Move back to the reading before the latest", async () => {
      await expect(pulse.getByRole("status")).toContainText("112");
      await chart.focus();
      await page.keyboard.press("ArrowLeft");
      await expect(pulse.getByRole("status")).toContainText("108");
    });

    await test.step("Verify other charts follow the cursor", async () => {
      // Under the cursor, a header shows when the reading was taken and by
      // whom, instead of how long ago.
      const temperature = chartCard(page, "Temperature").getByRole("status");
      await expect(temperature).toContainText("37.2");
      await expect(temperature).toContainText("Test Doctor");
      await page.keyboard.press("Home");
      await expect(
        chartCard(page, "Blood Pressure").getByText("128/82").first(),
      ).toBeVisible();
    });
  });

  test("shows the details of a reading", async ({ page }) => {
    await stubObservationList(page, [
      {
        ...VITALS[0],
        status: "amended",
        note: "Recheck after the fluid bolus",
      },
      ...VITALS.slice(1),
    ]);
    await page.goto(plotsUrl);

    await test.step("Open the latest pulse reading from the keyboard", async () => {
      await chartCard(page, "Pulse")
        .getByRole("group", { name: /^Pulse: 3 readings/ })
        .focus();
      await page.keyboard.press("Enter");
    });

    await test.step("Verify the reading, its range and who entered it", async () => {
      const details = page.getByRole("dialog");
      await expect(details).toContainText("112");
      await expect(details).toContainText("High");
      await expect(details).toContainText("Amended");
      await expect(details).toContainText(
        "NEWS2 0: 51–90 · default: NEWS2, adults (16 and over)",
      );
      await expect(details).toContainText("Recheck after the fluid bolus");
      await expect(details).toContainText("Entered by Test Doctor");
    });

    await test.step("Verify keys in the details stay with the details", async () => {
      await page.keyboard.press("ArrowLeft");
      await expect(chartCard(page, "Pulse").getByRole("status")).toContainText(
        "112",
      );
      await page.keyboard.press("Escape");
      const details = page.getByRole("dialog");
      await expect(details).toHaveCount(0);
    });
  });

  test("shows the readings as a table", async ({ page }) => {
    await stubObservationList(page, VITALS);
    await page.goto(plotsUrl);

    await test.step("Switch to the table", async () => {
      await page.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(page).toHaveURL(/view=table/);
    });

    await test.step("Verify one row per measurement, newest time first", async () => {
      const table = page.getByRole("table");
      const pulse = table.getByRole("row").filter({
        has: page.getByRole("rowheader", { name: /^Pulse/ }),
      });
      await expect(pulse.getByRole("cell").first()).toContainText("112");
      await expect(pulse.getByRole("cell").nth(1)).toContainText("108");
      const bloodPressure = table.getByRole("row").filter({
        has: page.getByRole("rowheader", { name: /^Blood Pressure/ }),
      });
      await expect(bloodPressure.getByRole("cell").first()).toContainText(
        "88/56",
      );
    });
  });

  test("marks critical readings apart from others out of range", async ({
    page,
  }) => {
    await stubObservationList(page, VITALS);
    await page.goto(`${plotsUrl}?view=table`);

    const row = (name: RegExp) =>
      page
        .getByRole("table")
        .getByRole("row")
        .filter({ has: page.getByRole("rowheader", { name }) });

    await test.step("Verify a reading out of range has one mark", async () => {
      const pulse = row(/^Pulse/)
        .getByRole("cell")
        .first();
      await expect(pulse).toContainText("High");
      await expect(pulse.locator("svg path")).toHaveCount(1);
    });

    await test.step("Verify a critical reading has two", async () => {
      // A systolic of 88 is critically low in NEWS2.
      const bloodPressure = row(/^Blood Pressure/)
        .getByRole("cell")
        .first();
      await expect(bloodPressure).toContainText("Critically low");
      await expect(bloodPressure.locator("svg path")).toHaveCount(2);
    });
  });

  test("shows where readings are missing", async ({ page }) => {
    await stubObservationList(page, [
      reading(PULSE, "84", 2),
      reading(PULSE, "82", 4),
      reading(PULSE, "80", 6),
      // Fourteen hours without a reading before this one.
      reading(PULSE, "78", 20),
    ]);
    await page.goto(`${plotsUrl}?window=24h`);

    await test.step("Verify the gap is labelled with its length", async () => {
      await expect(
        chartCard(page, "Pulse").getByText("14 h gap"),
      ).toBeVisible();
    });
  });

  test("keeps adult default ranges off a child's readings", async ({
    page,
  }) => {
    await stubObservationList(page, VITALS);
    const born = new Date(NOW - 8 * 365 * 24 * HOUR);
    await page.route(
      /\/api\/v1\/patient\/[0-9a-f-]{36}\/(\?.*)?$/,
      guardRoute(async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const response = await route.fetch();
        const patient = await response.json();
        await route.fulfill({
          response,
          json: {
            ...patient,
            date_of_birth: born.toISOString().slice(0, 10),
            year_of_birth: born.getFullYear(),
          },
        });
      }),
    );
    await page.goto(plotsUrl);

    await test.step("Verify the defaults are not applied, and why", async () => {
      const pulse = chartCard(page, "Pulse");
      await expect(
        pulse.getByText("112", { exact: true }).first(),
      ).toBeVisible();
      await expect(
        pulse.getByText("No default range for this patient"),
      ).toBeVisible();
      await expect(pulse.getByText("High", { exact: true })).toHaveCount(0);
      await expect(
        page.getByText(/^No default ranges are set for this patient, so/),
      ).toBeVisible();
    });
  });

  test("applies the ranges configured for a patient tag", async ({ page }) => {
    const tagId = "6f1c2b9e-0d4a-4c7e-9b8a-3e5f1a2d4c60";
    await stubObservationList(page, VITALS);
    // A pregnancy set above the adult one, as a deployment would add it.
    await page.route(
      "**/config/plots.json*",
      guardRoute(async (route) => {
        const response = await route.fetch();
        const plots = await response.json();
        const pulse = plots[0].groups.find(
          (group: { id: string }) => group.id === "pulse",
        ).series[0];
        pulse.qualified_ranges.unshift({
          title: "Pregnancy",
          conditions: [
            {
              metric: "encounter_tag",
              operation: "has_tag",
              value: { value: tagId, value_type: "patient" },
            },
          ],
          ranges: [
            {
              min: 60,
              max: 120,
              interpretation: {
                display: "Normal",
                code: {
                  system:
                    "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
                  code: "N",
                  display: "Normal",
                },
              },
            },
          ],
        });
        await route.fulfill({ response, json: plots });
      }),
    );
    await page.route(
      /\/api\/v1\/patient\/[0-9a-f-]{36}\/(\?.*)?$/,
      guardRoute(async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const response = await route.fetch();
        const patient = await response.json();
        await route.fulfill({
          response,
          json: {
            ...patient,
            instance_tags: [
              ...(patient.instance_tags ?? []),
              {
                id: tagId,
                display: "Pregnant",
                category: "clinical",
                description: "",
                level_cache: 0,
                cache_expiry: "",
                metadata: {},
                priority: 100,
                status: "active",
                system_generated: false,
                has_children: false,
                resource: "patient",
              },
            ],
          },
        });
      }),
    );
    await page.goto(plotsUrl);

    await test.step("Verify the tag's ranges replace the adult ones", async () => {
      const pulse = chartCard(page, "Pulse");
      await expect(
        pulse.getByText("112", { exact: true }).first(),
      ).toBeVisible();
      await expect(pulse.getByText("Normal: 60–120 bpm")).toBeVisible();
      await expect(pulse.getByText("High", { exact: true })).toHaveCount(0);
      await expect(
        page.getByText(
          "Default ranges: NEWS2, adults (16 and over); Pregnancy. They flag",
          { exact: false },
        ),
      ).toBeVisible();
    });
  });

  test("draws the fluid balance of the nutrition plot", async ({ page }) => {
    // Intake an hour before the rest, but in the same day's period: just
    // after midnight, when the day is younger than that, it moves closer.
    const latest = NOW - HOUR;
    const dayStart = new Date(latest).setHours(0, 0, 0, 0);
    const oralAt = Math.max(latest - HOUR, Math.ceil((dayStart + latest) / 2));
    await stubObservationList(page, [
      reading(loinc("8975-5", "IV"), "500", 1),
      {
        ...reading(loinc("9000-1", "Oral"), "250", 2),
        effective_datetime: new Date(oralAt).toISOString(),
      },
      reading(loinc("9187-6", "Urine"), "400", 1),
    ]);
    await page.goto(`${plotsUrl}?plot=nutrition&window=24h`);

    const balance = chartCard(page, "Fluid balance");

    await test.step("Verify the running balance and its sources", async () => {
      await expect(
        balance.getByText(/^Running balance since .+: \+350 mL$/),
      ).toBeVisible();
      await expect(balance.getByText("IV fluids")).toBeVisible();
      await expect(
        balance.getByRole("listitem").filter({ hasText: "Urine" }),
      ).toBeVisible();
    });
  });

  test("marks a fluid side without entries as not recorded", async ({
    page,
  }) => {
    await stubObservationList(page, [reading(loinc("8975-5", "IV"), "500", 1)]);
    await page.goto(`${plotsUrl}?plot=nutrition&window=24h`);

    await test.step("Verify the missing output is not taken as none", async () => {
      await expect(
        chartCard(page, "Fluid balance").getByText(
          /^In 500 · Out not recorded · /,
        ),
      ).toBeVisible();
    });
  });

  test("adds up fluid entries recorded for the same time", async ({ page }) => {
    const iv = loinc("8975-5", "IV");
    await stubObservationList(page, [
      reading(iv, "500", 1),
      // A second row of the same form: the same code at the same time.
      { ...reading(iv, "200", 1), id: "8975-5-1-second" },
      reading(loinc("9187-6", "Urine"), "400", 1),
    ]);
    await page.goto(`${plotsUrl}?plot=nutrition&window=24h`);

    await test.step("Verify the balance counts both entries", async () => {
      await expect(
        chartCard(page, "Fluid balance").getByText(
          /^Running balance since .+: \+300 mL$/,
        ),
      ).toBeVisible();
    });

    await test.step("Verify the table shows what the entries add up to", async () => {
      await page.getByRole("tab", { name: "Table", exact: true }).click();
      const intake = page
        .getByRole("table")
        .getByRole("row")
        .filter({
          has: page.getByRole("rowheader", {
            name: /^Fluid balance · IV fluids/,
          }),
        });
      await expect(intake.getByRole("cell").first()).toHaveText("700");
    });
  });

  test("adds up the whole period that a window starts in", async ({ page }) => {
    const iv = loinc("8975-5", "IV");
    // Just after midnight on the day the 24h window starts in: before the
    // window, but part of the day whose total the balance shows.
    const dayStart = new Date(NOW - 24 * HOUR);
    dayStart.setHours(0, 0, 30, 0);
    await stubObservationList(page, [
      reading(iv, "200", 1),
      {
        ...reading(iv, "500", 24),
        id: "8975-5-day-start",
        effective_datetime: dayStart.toISOString(),
      },
    ]);
    await page.goto(`${plotsUrl}?plot=nutrition&window=24h`);

    await test.step("Verify the day is not cut at the window's hour", async () => {
      await expect(
        chartCard(page, "Fluid balance").getByText(
          /^Running balance since .+: \+700 mL \(incomplete\)$/,
        ),
      ).toBeVisible();
    });
  });

  test("opens on the smallest window that holds the latest reading", async ({
    page,
  }) => {
    const requests = await stubObservationList(page, [
      reading(PULSE, "96", 100),
      reading(PULSE, "88", 130),
    ]);
    await asAmbulatoryVisit(page);
    await page.goto(plotsUrl);

    await test.step("Verify the window widens to 7 days and says so", async () => {
      await expect(
        page.getByRole("tab", { name: "7 days", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        page.getByText(
          "No readings in the last 72 hours, so this shows the last 7 days.",
        ),
      ).toBeVisible();
      await expect(
        chartCard(page, "Pulse").getByRole("group", {
          name: /^Pulse: 2 readings/,
        }),
      ).toBeVisible();
    });

    await test.step("Verify the window was picked without loading twice", async () => {
      expect(requests).toHaveLength(1);
    });
  });

  test("keeps the card height when a flag appears or goes", async ({
    page,
  }) => {
    await stubObservationList(page, VITALS);
    await page.goto(plotsUrl);
    const pulse = chartCard(page, "Pulse");

    await test.step("Compare the card with and without a flag", async () => {
      await expect(pulse.getByText("High", { exact: true })).toBeVisible();
      const flagged = (await pulse.boundingBox())!.height;
      await pulse.getByRole("group", { name: /^Pulse: 3 readings/ }).focus();
      await page.keyboard.press("Home");
      await expect(
        pulse.getByText("84", { exact: true }).first(),
      ).toBeVisible();
      await expect(pulse.getByText("High", { exact: true })).toHaveCount(0);
      expect((await pulse.boundingBox())!.height).toBe(flagged);
    });
  });

  test("changes the time window", async ({ page }) => {
    const requests = await stubObservationList(page, VITALS);
    await page.goto(plotsUrl);
    await expect.poll(() => requests.length).toBeGreaterThan(0);

    await test.step("Choose the last 24 hours", async () => {
      await page.getByRole("tab", { name: "24h", exact: true }).click();
      await expect(page).toHaveURL(/window=24h/);
      await expect(
        page.getByRole("tab", { name: "24h", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
    });
  });

  test("leaves readings in another unit off the chart", async ({ page }) => {
    await stubObservationList(page, [
      {
        ...reading(TEMPERATURE, "98.6", 1),
        value: { value: "98.6", unit: ucum("[degF]", "°F") },
      },
      {
        ...reading(TEMPERATURE, "37.2", 8),
        value: { value: "37.2", unit: ucum("Cel", "°C") },
      },
    ]);
    await page.goto(plotsUrl);
    const temperature = chartCard(page, "Temperature");

    await test.step("Verify the chart keeps to its own unit and says so", async () => {
      await expect(temperature.getByRole("status")).toContainText("37.2");
      await expect(
        temperature.getByText(
          "1 reading in °F is not drawn, as it is in another unit. The table lists it.",
        ),
      ).toBeVisible();
    });

    await test.step("Verify the table lists the reading with its unit", async () => {
      await page.getByRole("tab", { name: "Table", exact: true }).click();
      const latest = page
        .getByRole("table")
        .getByRole("row")
        .filter({ has: page.getByRole("rowheader", { name: /^Temperature/ }) })
        .getByRole("cell")
        .first();
      await expect(latest).toContainText("98.6");
      await expect(latest).toContainText("°F");
    });
  });

  test("lists a fluid balance with no readings in its unit", async ({
    page,
  }) => {
    await stubObservationList(page, [
      {
        ...reading(loinc("8975-5", "IV"), "1", 1),
        value: { value: "1", unit: ucum("L", "L") },
      },
    ]);
    await page.goto(`${plotsUrl}?plot=nutrition&window=24h`);

    await test.step("Verify the balance is listed without a chart", async () => {
      await expect(page.getByText("No readings in this window:")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Fluid balance", exact: true }),
      ).toBeVisible();
      await expect(chartCard(page, "Fluid balance")).toHaveCount(0);
    });

    await test.step("Verify the table lists the reading with its unit", async () => {
      await page.getByRole("tab", { name: "Table", exact: true }).click();
      const intake = page
        .getByRole("table")
        .getByRole("row")
        .filter({
          has: page.getByRole("rowheader", {
            name: /^Fluid balance · IV fluids/,
          }),
        });
      await expect(intake.getByRole("cell").first()).toHaveText("1L");
    });
  });
});
