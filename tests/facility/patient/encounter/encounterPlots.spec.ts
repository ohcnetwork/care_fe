import { expect, type Page, test } from "@playwright/test";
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

function administration(
  name: string,
  hoursAgo: number,
  untilHoursAgo?: number,
) {
  return {
    id: `${name}-${hoursAgo}`,
    status: "completed",
    medication: { system: "", code: name, display: name },
    occurrence_period_start: new Date(NOW - hoursAgo * HOUR).toISOString(),
    ...(untilHoursAgo !== undefined
      ? {
          occurrence_period_end: new Date(
            NOW - untilHoursAgo * HOUR,
          ).toISOString(),
        }
      : {}),
    dosage: {
      dose: { value: "650", unit: { system: "", code: "mg", display: "mg" } },
      route: { system: "", code: "oral", display: "Oral" },
    },
    encounter: "encounter",
    request: "request",
    created_by: enteredBy,
    updated_by: enteredBy,
  };
}

/** Answers the medication administration list with `results`. */
async function stubAdministrations(page: Page, results: unknown[]) {
  const requests: URL[] = [];
  await page.route(
    /\/api\/v1\/patient\/[^/]+\/medication\/administration\/\?/,
    (route) => {
      requests.push(new URL(route.request().url()));
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ count: results.length, results }),
      });
    },
  );
  return requests;
}

test.describe("Encounter Plots Tab", () => {
  let plotsUrl: string;

  test.beforeEach(() => {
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

    await test.step("Navigate to the Plots tab", async () => {
      await page.goto(plotsUrl);
      await expect(page.getByRole("tab", { name: "Plots" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    await test.step("Verify the empty state renders", async () => {
      await expect(page.getByText("No plots configured")).toBeVisible();
    });

    await test.step("Verify the tab did not crash", async () => {
      expect(pageErrors).toHaveLength(0);
    });
  });

  test("lists every chart as having no readings when there are none", async ({
    page,
  }) => {
    const requests = await stubObservationList(page, []);

    await test.step("Navigate to the Plots tab", async () => {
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

    await test.step("Navigate to the Plots tab", async () => {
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
      await expect(pulse.getByText("Normal 50–90 bpm")).toBeVisible();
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
      await chart.focus();
      await page.keyboard.press("ArrowLeft");
      await expect(
        pulse.getByText("108", { exact: true }).first(),
      ).toBeVisible();
    });

    await test.step("Verify other charts follow the cursor", async () => {
      await expect(
        chartCard(page, "Temperature").getByText("37.2").first(),
      ).toBeVisible();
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
      await expect(details).toContainText("Default range 50–90");
      await expect(details).toContainText("Recheck after the fluid bolus");
      await expect(details).toContainText("Entered by Test Doctor");
      await page.keyboard.press("Escape");
      await expect(details).toHaveCount(0);
    });
  });

  test("shows the readings as a table", async ({ page }) => {
    await stubObservationList(page, VITALS);
    await page.goto(plotsUrl);

    await test.step("Switch to the table", async () => {
      await page.getByRole("button", { name: "Table" }).click();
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

  test("shows the medicines given on the time axis", async ({ page }) => {
    await stubObservationList(page, VITALS);
    const requests = await stubAdministrations(page, [
      administration("Paracetamol", 3),
      administration("Paracetamol", 9),
      administration("Normal saline", 12, 6),
    ]);
    await page.goto(`${plotsUrl}?window=24h`);

    const lane = page.locator('[data-slot="card"]').filter({
      has: page.getByRole("heading", { name: "Medicines given" }),
    });

    await test.step("Verify one row per medicine", async () => {
      await expect(
        lane.getByRole("listitem", { name: /^Paracetamol: 2 doses/ }),
      ).toBeVisible();
      await expect(
        lane.getByRole("listitem", { name: /^Normal saline: 1 doses/ }),
      ).toBeVisible();
    });

    await test.step("Verify only given doses in the window are loaded", async () => {
      expect(requests[0].searchParams.get("status")).toBe(
        "completed,in_progress",
      );
      expect(
        requests[0].searchParams.get("occurrence_period_start_after"),
      ).toBeTruthy();
    });
  });

  test("draws the fluid balance of the nutrition plot", async ({ page }) => {
    await stubObservationList(page, [
      reading(loinc("8975-5", "IV"), "500", 1),
      reading(loinc("9000-1", "Oral"), "250", 2),
      reading(loinc("9187-6", "Urine"), "400", 1),
    ]);
    await page.goto(`${plotsUrl}?plot=nutrition&window=24h`);

    const balance = chartCard(page, "Fluid balance");

    await test.step("Verify the running balance and its sources", async () => {
      await expect(balance.getByText("Running balance +350 mL")).toBeVisible();
      await expect(balance.getByText("IV fluids")).toBeVisible();
      await expect(
        balance.getByRole("listitem").filter({ hasText: "Urine" }),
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
    await page.goto(plotsUrl);

    await test.step("Verify the window widens to 7 days and says so", async () => {
      await expect(
        page.getByRole("button", { name: "7 days", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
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

  test("changes the time window", async ({ page }) => {
    const requests = await stubObservationList(page, VITALS);
    await page.goto(plotsUrl);
    await expect.poll(() => requests.length).toBeGreaterThan(0);

    await test.step("Choose the last 24 hours", async () => {
      await page.getByRole("button", { name: "24h" }).click();
      await expect(page).toHaveURL(/window=24h/);
      await expect(page.getByRole("button", { name: "24h" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
  });
});
