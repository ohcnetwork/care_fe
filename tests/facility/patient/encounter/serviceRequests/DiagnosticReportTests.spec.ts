import { faker } from "@faker-js/faker";
import { expect, Page, test } from "@playwright/test";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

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
function hemoglobin(value: string, flag?: string) {
  return {
    id: faker.string.uuid(),
    status: "final",
    main_code: HEMOGLOBIN,
    value_type: "decimal",
    value: { value, unit: { code: "g/dL", display: "g/dL" } },
    interpretation: flag
      ? { display: flag, highlight: true }
      : { display: "Normal", highlight: false },
    reference_range: [{ min: 12, max: 17.5 }],
    component: [],
    observation_definition: { title: HEMOGLOBIN.display },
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
  { codeFilter = true } = {},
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
      (route) => route.fulfill({ json: report }),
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
    await expect(hemoglobinCells.nth(0)).toHaveText("13.1");
    await expect(hemoglobinCells.nth(1)).toHaveText("11.2Low");
    // The preliminary report has no hemoglobin yet
    await expect(hemoglobinCells.nth(2)).toHaveText("–No results");
    await expect(page.getByText(cbcRuns[0].conclusion)).toHaveCount(0);

    // A report's date opens it in full
    await table.getByRole("columnheader").nth(2).getByRole("button").click();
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
    await expect(page.getByText(cbcRuns[2].conclusion)).toHaveCount(0);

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

  test("opens a test that ran once on its report", async ({ page }) => {
    const lipid = createReport(LIPID, hoursAgo(1));
    const cbc = createReport(CBC, hoursAgo(2));
    await mockReports(page, [lipid, cbc]);

    await page.goto(tabUrl());
    await page
      .getByRole("list", { name: "2 tests", exact: true })
      .getByRole("button", { name: new RegExp(CBC.display) })
      .click();

    await expect(page.getByText(cbc.conclusion)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Results over time" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("table", { name: "Results over time" }),
    ).toHaveCount(0);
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
