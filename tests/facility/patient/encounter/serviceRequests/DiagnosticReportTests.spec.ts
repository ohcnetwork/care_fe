import { faker } from "@faker-js/faker";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";
import { expect, type Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

const CBC = {
  system: "http://loinc.org",
  code: "58410-2",
  display: "CBC panel",
};
const LIPID = {
  system: "http://loinc.org",
  code: "24331-1",
  display: "Lipid panel",
};

function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

const HEMOGLOBIN = {
  system: "http://loinc.org",
  code: "718-7",
  display: "Hemoglobin",
};

/** A hemoglobin result, flagged when `flag` names its interpretation. */
function hemoglobin(value: string, flag?: string, title = HEMOGLOBIN.display) {
  return {
    id: faker.string.uuid(),
    status: "final",
    main_code: HEMOGLOBIN,
    value_type: "decimal",
    value: { value, unit: { code: "g/dL", display: "g/dL" } },
    interpretation: flag
      ? { display: flag, highlight: true }
      : { code: { code: "N", display: "Normal" }, highlight: false },
    reference_range: [{ min: 12, max: 17.5 }],
    component: [],
    observation_definition: { title },
  };
}

function createReport(
  code: typeof CBC | null,
  createdDate: string,
  status = "final",
  observations: ReturnType<typeof hemoglobin>[] = [],
) {
  const user = {
    username: "lab",
    first_name: "Lab",
    last_name: "Technician",
    profile_picture_url: null,
  };
  return {
    id: faker.string.uuid(),
    status,
    code,
    category: { system: "test", code: "lab", display: "Laboratory" },
    conclusion: `Conclusion ${faker.string.alphanumeric(10)}`,
    note: "",
    observations,
    created_by: user,
    updated_by: user,
    encounter: {
      id: getEncounterId(),
      facility: { id: getFacilityId() },
      patient: {
        id: getPatientId(),
        name: faker.person.fullName(),
        gender: "male",
        date_of_birth: "1990-01-01",
        instance_identifiers: [],
      },
    },
    service_request: {
      id: faker.string.uuid(),
      title: `${code?.display ?? "Panel"} ${faker.string.alphanumeric(4)}`,
    },
    created_date: createdDate,
    modified_date: createdDate,
  };
}

type Report = ReturnType<typeof createReport>;

/**
 * Serves the patient's reports. Without `codeFilter`, the list ignores the
 * code params, as a server without the code filter does.
 */
async function mockReports(
  page: Page,
  reports: Report[],
  {
    codeFilter = true,
    failing = [],
  }: { codeFilter?: boolean; failing?: Report[] } = {},
) {
  const path = `/api/v1/patient/${getPatientId()}/diagnostic_report/`;
  const codes = reports
    .map(({ code }) => code)
    .filter(
      (code, index, all): code is typeof CBC =>
        !!code && all.findIndex((other) => other?.code === code.code) === index,
    );
  await page.route(
    (url) => url.pathname === `${path}get_unique_reports/`,
    (route) => route.fulfill({ json: codes }),
  );
  await page.route(
    (url) => url.pathname === path,
    (route) => {
      const params = new URL(route.request().url()).searchParams;
      const code = params.get("code");
      let results = reports.filter(
        (report) => !codeFilter || !code || report.code?.code === code,
      );
      if (params.get("ordering") === "-created_date") {
        results = [...results].sort((a, b) =>
          b.created_date.localeCompare(a.created_date),
        );
      }
      const offset = Number(params.get("offset") ?? 0);
      const limit = Number(params.get("limit") ?? results.length);
      return route.fulfill({
        json: {
          count: results.length,
          results: results.slice(offset, offset + limit),
        },
      });
    },
  );
  for (const report of reports) {
    await page.route(
      (url) => url.pathname === `${path}${report.id}/`,
      (route) =>
        failing.includes(report)
          ? route.fulfill({ status: 500, json: {} })
          : route.fulfill({ json: report }),
    );
  }
  await page.route("**/api/v1/files/?*", (route) =>
    route.fulfill({ json: { count: 0, results: [] } }),
  );
}

const tabUrl = () =>
  `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/diagnostic_reports`;

test.describe("Diagnostic reports grouped by test", () => {
  test("lists a repeated test once and shows its results side by side", async ({
    page,
  }) => {
    const cbcRuns = [
      createReport(CBC, hoursAgo(1), "final", [hemoglobin("13.1")]),
      createReport(CBC, hoursAgo(25), "final", [hemoglobin("11.2", "Low")]),
      createReport(CBC, hoursAgo(49), "preliminary"),
    ];
    const lipid = createReport(LIPID, hoursAgo(5));
    await mockReports(page, [lipid, ...cbcRuns]);

    await page.goto(tabUrl());

    const tests = page.getByRole("list", { name: "2 tests", exact: true });
    const testRows = tests.getByRole("listitem");
    await expect(testRows).toHaveCount(2);
    // Most recent first, each with its latest status and how often it ran
    await expect(testRows.first()).toContainText(CBC.display);
    await expect(testRows.first()).toContainText("3 results");
    await expect(testRows.nth(1)).toContainText(LIPID.display);
    // The most recent result opens beside the list
    await expect(page.getByText(cbcRuns[0].conclusion)).toBeVisible();

    await tests.getByRole("button", { name: new RegExp(CBC.display) }).click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get("test"))
      .toBe(`${CBC.system}|${CBC.code}`);
    const runs = page.getByRole("list", { name: CBC.display, exact: true });
    await expect(runs.getByRole("listitem")).toHaveCount(3);
    await expect(runs.getByText(lipid.service_request.title)).toHaveCount(0);

    // Every result at once, newest first, rather than one report at a time
    const overview = page.getByRole("button", { name: "Results over time" });
    await expect(overview).toHaveAttribute("aria-current", "true");
    const table = page.getByRole("table", { name: "Results over time" });
    // The results' column, then one per report
    await expect(table.getByRole("columnheader")).toHaveCount(4);
    await expect(table.getByRole("columnheader").nth(3)).toContainText(
      "Preliminary",
    );
    const hemoglobinCells = table
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /Hemoglobin/ }) })
      .getByRole("cell");
    await expect(hemoglobinCells).toHaveCount(3);
    // The reports share one range, so the row states it once
    await expect(
      table.getByRole("rowheader", { name: /Hemoglobin/ }),
    ).toHaveText("Hemoglobing/dL12 - 17.5");
    await expect(hemoglobinCells.nth(0)).toHaveText("13.1");
    await expect(hemoglobinCells.nth(1)).toHaveText("11.2Low");
    // The preliminary report has no hemoglobin yet
    await expect(hemoglobinCells.nth(2)).toHaveText("–No results");
    // Each report's conclusion is read alongside its results
    await expect(
      table
        .getByRole("row")
        .filter({ has: page.getByRole("rowheader", { name: "Conclusion" }) })
        .getByRole("cell"),
    ).toHaveText(cbcRuns.map(({ conclusion }) => conclusion));

    // A report's date opens it in full
    await table.getByRole("columnheader").nth(2).getByRole("button").click();
    await expect(table).toHaveCount(0);
    await expect(page.getByText(cbcRuns[1].conclusion)).toBeVisible();
    await expect
      .poll(() => new URL(page.url()).searchParams.get("reportId"))
      .toBe(cbcRuns[1].id);
    await expect(
      runs.getByRole("button", {
        name: new RegExp(cbcRuns[1].service_request.title),
      }),
    ).toHaveAttribute("aria-current", "true");

    await runs
      .getByRole("button", {
        name: new RegExp(cbcRuns[2].service_request.title),
      })
      .click();
    await expect(page.getByText(cbcRuns[2].conclusion)).toBeVisible();

    await overview.click();
    await expect(table).toBeVisible();

    await page.getByRole("button", { name: "All tests" }).click();
    await expect(testRows).toHaveCount(2);

    await page.getByRole("button", { name: "All reports" }).click();
    await expect(
      page
        .getByRole("list", { name: "All reports", exact: true })
        .getByRole("listitem"),
    ).toHaveCount(4);
  });

  test("keeps each test's results apart when the server ignores the code filter", async ({
    page,
  }) => {
    const cbcRuns = [
      createReport(CBC, hoursAgo(2), "final", [hemoglobin("13.1")]),
      createReport(CBC, hoursAgo(26), "final", [hemoglobin("12.8")]),
    ];
    const lipid = createReport(LIPID, hoursAgo(1));
    await mockReports(page, [lipid, ...cbcRuns], { codeFilter: false });

    await page.goto(
      `${tabUrl()}?${new URLSearchParams({ test: `${CBC.system}|${CBC.code}` })}`,
    );

    const runs = page.getByRole("list", { name: CBC.display, exact: true });
    await expect(runs.getByRole("listitem")).toHaveCount(2);
    await expect(runs.getByText(lipid.service_request.title)).toHaveCount(0);
    // Only the test's own reports become columns
    await expect(
      page
        .getByRole("table", { name: "Results over time" })
        .getByRole("columnheader"),
    ).toHaveCount(3);
  });

  test("opens a test that ran once beside the list", async ({ page }) => {
    const lipid = createReport(LIPID, hoursAgo(1));
    const cbc = createReport(CBC, hoursAgo(2));
    await mockReports(page, [lipid, cbc]);

    await page.goto(tabUrl());
    const tests = page.getByRole("list", { name: "2 tests", exact: true });
    await expect(page.getByText(lipid.conclusion)).toBeVisible();
    await tests.getByRole("button", { name: new RegExp(CBC.display) }).click();

    await expect(page.getByText(cbc.conclusion)).toBeVisible();
    // Nothing to drill into: the other tests stay in reach
    await expect(tests.getByRole("listitem")).toHaveCount(2);
  });

  test("lists a report without a test code among the tests", async ({
    page,
  }) => {
    // Only orders whose activity definition lists report codes give one
    const scan = createReport(null, hoursAgo(1));
    const cbcRuns = [
      createReport(CBC, hoursAgo(2), "final", [hemoglobin("13.1")]),
      createReport(CBC, hoursAgo(26), "final", [hemoglobin("12.8")]),
    ];
    await mockReports(page, [scan, ...cbcRuns]);

    await page.goto(tabUrl());

    const entries = page
      .getByRole("list", { name: "2 tests", exact: true })
      .getByRole("listitem");
    await expect(entries).toHaveCount(2);
    await expect(entries.first()).toContainText(scan.service_request.title);
    await expect(entries.nth(1)).toContainText(CBC.display);
    // It is the newest result, so it is the one shown
    await expect(page.getByText(scan.conclusion)).toBeVisible();

    await entries.nth(1).getByRole("button").click();
    await expect(
      page.getByRole("table", { name: "Results over time" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "All tests" }).click();
    await entries.first().getByRole("button").click();
    await expect(page.getByText(scan.conclusion)).toBeVisible();
    await expect(entries).toHaveCount(2);
  });

  test("keeps every value when a report has a result twice", async ({
    page,
  }) => {
    await mockReports(page, [
      createReport(CBC, hoursAgo(1), "final", [
        hemoglobin("13.1"),
        hemoglobin("12.9"),
        hemoglobin("9.4", "Low", "Hemoglobin, cord blood"),
      ]),
      // The same code under another name first: it must not take its row
      createReport(CBC, hoursAgo(25), "final", [
        hemoglobin("9.9", "Low", "Hemoglobin, cord blood"),
        hemoglobin("12.5"),
      ]),
    ]);

    await page.goto(
      `${tabUrl()}?${new URLSearchParams({ test: `${CBC.system}|${CBC.code}` })}`,
    );

    const rows = page
      .getByRole("table", { name: "Results over time" })
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /Hemoglobin/ }) });
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).getByRole("cell")).toHaveText(["13.1", "12.5"]);
    await expect(rows.nth(1).getByRole("cell")).toHaveText([
      "12.9",
      "–No results",
    ]);
    await expect(rows.nth(2).getByRole("rowheader")).toContainText(
      "Hemoglobin, cord blood",
    );
    await expect(rows.nth(2).getByRole("cell")).toHaveText([
      "9.4Low",
      "9.9Low",
    ]);
  });

  test("shows each result's own range when the reports' ranges differ", async ({
    page,
  }) => {
    await mockReports(page, [
      createReport(CBC, hoursAgo(1), "final", [hemoglobin("13.1")]),
      createReport(CBC, hoursAgo(25), "final", [
        {
          ...hemoglobin("125"),
          value: { value: "125", unit: { code: "g/L", display: "g/L" } },
          reference_range: [{ min: 120, max: 175 }],
        },
      ]),
    ]);

    await page.goto(
      `${tabUrl()}?${new URLSearchParams({ test: `${CBC.system}|${CBC.code}` })}`,
    );

    const row = page
      .getByRole("table", { name: "Results over time" })
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /Hemoglobin/ }) });
    await expect(row.getByRole("rowheader")).toHaveText("Hemoglobin");
    await expect(row.getByRole("cell")).toHaveText([
      "13.1g/dL12 - 17.5",
      "125g/L120 - 175",
    ]);
  });

  test("does not pass off a report that failed to load as having no results", async ({
    page,
  }) => {
    const cbcRuns = [
      createReport(CBC, hoursAgo(1), "final", [hemoglobin("13.1")]),
      createReport(CBC, hoursAgo(25), "final", [hemoglobin("12.5")]),
    ];
    const failing = [cbcRuns[1]];
    await mockReports(page, cbcRuns, { failing });

    await page.goto(
      `${tabUrl()}?${new URLSearchParams({ test: `${CBC.system}|${CBC.code}` })}`,
    );

    const cells = page
      .getByRole("table", { name: "Results over time" })
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /Hemoglobin/ }) })
      .getByRole("cell");
    await expect(cells.first()).toHaveText("13.1");
    await expect(
      cells
        .nth(1)
        .getByRole("img", { name: "This report could not be loaded" }),
    ).toBeVisible();

    failing.length = 0;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(cells).toHaveText(["13.1", "12.5"]);
  });

  test("finds a test's earlier results past the first page when the server ignores the code filter", async ({
    page,
  }) => {
    const cbcRuns = [1, 40, 80].map((hours) =>
      createReport(CBC, hoursAgo(hours), "final", [hemoglobin("13.1")]),
    );
    const lipids = Array.from({ length: 30 }, (_, index) =>
      createReport(LIPID, hoursAgo(index + 2)),
    );
    await mockReports(page, [...cbcRuns, ...lipids], { codeFilter: false });

    await page.goto(
      `${tabUrl()}?${new URLSearchParams({ test: `${CBC.system}|${CBC.code}` })}`,
    );

    await expect(
      page
        .getByRole("table", { name: "Results over time" })
        .getByRole("columnheader"),
    ).toHaveCount(4);
  });

  test("stops at a page that fails, and offers to try again", async ({
    page,
  }) => {
    const cbc = createReport(CBC, hoursAgo(90));
    const lipids = Array.from({ length: 20 }, (_, index) =>
      createReport(LIPID, hoursAgo(index + 2)),
    );
    await mockReports(page, [...lipids, cbc], { codeFilter: false });
    let failures = 0;
    let isDown = true;
    await page.route(
      (url) =>
        url.pathname ===
          `/api/v1/patient/${getPatientId()}/diagnostic_report/` &&
        Number(url.searchParams.get("offset")) > 0,
      (route) => {
        if (!isDown) return route.fallback();
        failures += 1;
        return route.fulfill({ status: 500, json: {} });
      },
    );

    await page.goto(
      `${tabUrl()}?${new URLSearchParams({ test: `${CBC.system}|${CBC.code}` })}`,
    );

    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await expect(page.getByText("No diagnostic reports found")).toHaveCount(0);
    expect(failures).toBe(1);

    isDown = false;
    await retry.click();
    await expect(page.getByText(cbc.conclusion)).toBeVisible();
  });

  test("filters all reports by order past the first page", async ({ page }) => {
    const scan = createReport(null, hoursAgo(90));
    const lipids = Array.from({ length: 20 }, (_, index) =>
      createReport(LIPID, hoursAgo(index + 2)),
    );
    await mockReports(page, [...lipids, scan]);

    await page.goto(
      `${tabUrl()}?${new URLSearchParams({
        test: "all",
        activityDefinition: scan.service_request.title,
      })}`,
    );

    const list = page.getByRole("list", { name: "All reports", exact: true });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(page.getByText(scan.conclusion)).toBeVisible();
  });

  test("names an interpretation that has neither a code nor a highlight", async ({
    page,
  }) => {
    await mockReports(page, [
      createReport(CBC, hoursAgo(1), "final", [
        {
          ...hemoglobin("18.9"),
          interpretation: { display: "High", highlight: false },
        },
      ]),
      createReport(CBC, hoursAgo(25), "final", [hemoglobin("13.1")]),
    ]);

    await page.goto(
      `${tabUrl()}?${new URLSearchParams({ test: `${CBC.system}|${CBC.code}` })}`,
    );

    await expect(
      page
        .getByRole("table", { name: "Results over time" })
        .getByRole("row")
        .filter({ has: page.getByRole("rowheader", { name: /Hemoglobin/ }) })
        .getByRole("cell"),
    ).toHaveText(["18.9High", "13.1"]);
  });

  test("says when a test's earlier results could not be loaded", async ({
    page,
  }) => {
    const cbcRuns = [1, 90].map((hours) => createReport(CBC, hoursAgo(hours)));
    const lipids = Array.from({ length: 20 }, (_, index) =>
      createReport(LIPID, hoursAgo(index + 2)),
    );
    await mockReports(page, [...cbcRuns, ...lipids], { codeFilter: false });
    let isDown = true;
    await page.route(
      (url) =>
        url.pathname ===
          `/api/v1/patient/${getPatientId()}/diagnostic_report/` &&
        Number(url.searchParams.get("offset")) > 0,
      (route) =>
        isDown ? route.fulfill({ status: 500, json: {} }) : route.fallback(),
    );

    await page.goto(
      `${tabUrl()}?${new URLSearchParams({ test: `${CBC.system}|${CBC.code}` })}`,
    );

    // The one report found is shown, but not as if it were the only one
    await expect(page.getByText(cbcRuns[0].conclusion)).toBeVisible();
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();

    isDown = false;
    await retry.click();
    await expect(
      page
        .getByRole("table", { name: "Results over time" })
        .getByRole("columnheader"),
    ).toHaveCount(3);
  });

  test("dates a test that last ran before the recent reports when the server ignores the code filter", async ({
    page,
  }) => {
    const lipids = Array.from({ length: 160 }, (_, index) =>
      createReport(LIPID, hoursAgo(index + 1)),
    );
    const cbc = createReport(CBC, hoursAgo(24 * 30), "preliminary");
    await mockReports(page, [...lipids, cbc], { codeFilter: false });

    await page.goto(tabUrl());

    const entry = page
      .getByRole("list", { name: "2 tests", exact: true })
      .getByRole("button", { name: new RegExp(CBC.display) });
    await expect(entry).toContainText("Preliminary");
    await expect(entry).toContainText("Latest a month ago");
  });

  test("opens a linked report that is not loaded yet, but not another encounter's", async ({
    page,
  }) => {
    const lipids = Array.from({ length: 20 }, (_, index) =>
      createReport(LIPID, hoursAgo(index + 1)),
    );
    const linked = createReport(CBC, hoursAgo(90));
    const elsewhere = createReport(CBC, hoursAgo(91));
    elsewhere.encounter = { ...elsewhere.encounter, id: faker.string.uuid() };
    await mockReports(page, [...lipids, linked]);
    await page.route(
      (url) => url.pathname.endsWith(`/diagnostic_report/${elsewhere.id}/`),
      (route) => route.fulfill({ json: elsewhere }),
    );
    const link = (reportId: string) =>
      `${tabUrl()}?${new URLSearchParams({ test: "all", reportId })}`;

    await page.goto(link(linked.id));
    await expect(page.getByText(linked.conclusion)).toBeVisible();

    await page.goto(link(elsewhere.id));
    await expect(page.getByText(lipids[0].conclusion)).toBeVisible();
    await expect(page.getByText(elsewhere.conclusion)).toHaveCount(0);
  });

  test("does not open another patient's report from a link", async ({
    page,
  }) => {
    const own = createReport(CBC, hoursAgo(1));
    const linked = createReport(CBC, hoursAgo(2));
    const foreign = createReport(CBC, hoursAgo(3));
    foreign.encounter = {
      ...foreign.encounter,
      patient: { ...foreign.encounter.patient, id: faker.string.uuid() },
    };
    await mockReports(page, [own]);
    for (const report of [linked, foreign]) {
      await page.route(
        (url) => url.pathname.endsWith(`/diagnostic_report/${report.id}/`),
        (route) => route.fulfill({ json: report }),
      );
    }
    // The patient's history names no encounter to check the report against
    const link = (reportId: string) =>
      `/facility/${getFacilityId()}/patient/${getPatientId()}/history/diagnostic_reports?${new URLSearchParams({ test: "all", reportId })}`;

    await test.step("Open a link to the patient's own report", async () => {
      await page.goto(link(linked.id));
      await expect(page.getByText(linked.conclusion)).toBeVisible();
    });

    await test.step("Open a link to another patient's report", async () => {
      await page.goto(link(foreign.id));
      await expect(page.getByText(own.conclusion)).toBeVisible();
      await expect(page.getByText(foreign.conclusion)).toHaveCount(0);
    });
  });

  test("lists the reports directly when none has a test code", async ({
    page,
  }) => {
    const reports = [
      createReport(null, hoursAgo(1)),
      createReport(null, hoursAgo(2)),
    ];
    await mockReports(page, reports);

    await page.goto(tabUrl());

    await expect(
      page
        .getByRole("list", { name: "Diagnostic Reports", exact: true })
        .getByRole("listitem"),
    ).toHaveCount(2);
    await expect(page.getByRole("button", { name: "All reports" })).toHaveCount(
      0,
    );
    await expect(page.getByText(reports[0].conclusion)).toBeVisible();
  });
});
