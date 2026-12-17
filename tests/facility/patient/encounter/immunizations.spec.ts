import { faker } from "@faker-js/faker";
import {
  APIRequestContext,
  expect,
  Page,
  Request,
  test,
} from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { rowBadge } from "tests/helper/immunizationUi";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

import { BatchRequestBody } from "../../../../src/types/base/batch/batch";
import { ImmunizationRead } from "../../../../src/types/emr/immunization/immunization";
import {
  ImmunizationPolicyRead,
  ImmunizationPolicyTemplate,
} from "../../../../src/types/emr/immunizationPolicy/immunizationPolicy";
import {
  ImmunizationRecommendationCreate,
  ImmunizationRecommendationRead,
} from "../../../../src/types/emr/immunizationRecommendation/immunizationRecommendation";

test.use({ storageState: "tests/.auth/user.json" });

const vaccine = {
  system: "http://hl7.org/fhir/sid/cvx",
  code: "08",
  display: "Hepatitis B vaccine",
};
const disease = {
  system: "http://snomed.info/sct",
  code: "66071002",
  display: "Hepatitis B",
};

function recommendation(
  overrides: Partial<ImmunizationRecommendationRead> = {},
): ImmunizationRecommendationRead {
  return {
    id: faker.string.uuid(),
    forecast_status: "due",
    is_group: false,
    codes: [vaccine],
    diseases: [disease],
    series: "Hepatitis B primary series",
    dose_number: "1",
    series_number: "3",
    earliest_date: "2020-01-01",
    due_date: "2099-01-01",
    overdue_date: null,
    description: null,
    ...overrides,
  };
}

/** Isolate record-entry and error-state controls from backend persistence.
 * Policy application tests below use the real batch and recommendation APIs.
 */
async function routeImmunizations(
  page: Page,
  patientId: string,
  initial: {
    recommendations?: ImmunizationRecommendationRead[];
    records?: ImmunizationRead[];
  } = {},
) {
  const recommendations = [...(initial.recommendations ?? [])];
  const records = [...(initial.records ?? [])];
  const writes: Request[] = [];
  const base = `/api/v1/patient/${patientId}/immunization/`;
  await page.route(
    (url) => url.pathname.startsWith(base),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const resource = path.slice(base.length).split("/")[0];
      const store =
        resource === "recommendation"
          ? recommendations
          : resource === "record"
            ? records
            : undefined;
      if (!store) return route.abort();
      if (request.method() === "GET") {
        return route.fulfill({
          json: { count: store.length, results: store },
        });
      }
      writes.push(request);
      const body = request.postDataJSON();
      if (request.method() === "POST") {
        const created = { ...body, id: faker.string.uuid() };
        store.push(created);
        return route.fulfill({ json: created });
      }
      const id = path.split("/").at(-2);
      const index = store.findIndex((item) => item.id === id);
      store[index] = { ...store[index], ...body };
      return route.fulfill({ json: store[index] });
    },
  );
  return writes;
}

/** Serves one coding per value set slug; slugs not listed get the vaccine. */
async function routeTerminology(
  page: Page,
  codings: Record<string, typeof vaccine> = {},
) {
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/valueset/"),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/api/v1/valueset/expand_slug/") {
        const { slug } = request.postDataJSON() as { slug: string };
        await route.fulfill({
          json: {
            valueset: { id: faker.string.uuid(), slug },
            results: [{ ...(codings[slug] ?? vaccine), designation: [] }],
          },
        });
      } else if (request.method() === "GET") {
        // The value set list is paginated; favourites and recent views are arrays.
        await route.fulfill({
          json: path === "/api/v1/valueset/" ? { count: 0, results: [] } : [],
        });
      } else {
        await route.fulfill({ json: { message: "Recorded" } });
      }
    },
  );
}

function isWrite(request: Request, method: string, resource: string) {
  return (
    request.method() === method &&
    new URL(request.url()).pathname.includes(`/immunization/${resource}/`)
  );
}

// A real system-medication coding accepted by the existing recommendation API.
const policyVaccine = {
  system: "http://snomed.info/sct",
  code: "871822003",
  display: "Hepatitis B virus antigen only vaccine product",
};

function dosePolicy(series: string, count: number): ImmunizationPolicyRead {
  const doses: ImmunizationPolicyTemplate[] = Array.from(
    { length: count },
    (_, index) => ({
      codes: [policyVaccine],
      is_group: false,
      children: [],
      series,
      dose_number: String(index + 1),
      series_number: String(count),
      due_date: index * 28,
      ...(index === 0 ? { earliest_date: -1, overdue_date: 14 } : {}),
    }),
  );
  return {
    id: faker.string.uuid(),
    name: `${series} (${count} doses)`,
    policy_template: {
      is_group: true,
      codes: [],
      children: [
        { is_group: true, codes: [], children: doses.slice(0, 2) },
        ...doses.slice(2),
      ],
    },
  };
}

async function routePolicies(page: Page, policies: ImmunizationPolicyRead[]) {
  await page.route(
    (url) => url.pathname === "/api/v1/immunization/policy/",
    (route) =>
      route.fulfill({ json: { count: policies.length, results: policies } }),
  );
}

async function savedPolicyRecommendations(
  request: APIRequestContext,
  patientId: string,
  series: string,
): Promise<ImmunizationRecommendationRead[]> {
  const saved: ImmunizationRecommendationRead[] = [];
  const limit = 100;
  // The existing endpoint does not filter by series; read every page so other
  // tests' recommendations cannot hide rows or create a false empty result.
  for (let offset = 0; ; offset += limit) {
    const response = await request.get(
      `${apiBaseUrl()}/api/v1/patient/${patientId}/immunization/recommendation/?limit=${limit}&offset=${offset}`,
      { headers: adminApiHeaders() },
    );
    expect(response.ok()).toBeTruthy();
    const data = (await response.json()) as {
      count: number;
      results: ImmunizationRecommendationRead[];
    };
    saved.push(...data.results.filter((item) => item.series === series));
    if (offset + data.results.length >= data.count) return saved;
    expect(data.results.length).toBeGreaterThan(0);
  }
}

function isBatch(request: Request) {
  return (
    request.method() === "POST" &&
    new URL(request.url()).pathname === "/api/v1/batch_requests/"
  );
}

test.describe("Encounter immunizations", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let tabUrl: string;

  // A patient per test: the policy tests save real recommendations, which
  // would otherwise pile up on the shared fixture patient.
  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Immunizations");
    encounterId = await createTestEncounter(facilityId, patientId);
    tabUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/immunizations`;
  });

  test("applies 20 policy doses atomically and blocks policies above the batch limit", async ({
    page,
    request,
  }) => {
    test.slow();
    const series = `Policy ${faker.string.uuid()}`;
    const policy = dosePolicy(series, 20);
    const oversizedPolicy = dosePolicy(series, 21);
    await routePolicies(page, [policy, oversizedPolicy]);
    const writes: Request[] = [];
    page.on("request", (request) => {
      if (isBatch(request) || isWrite(request, "POST", "recommendation")) {
        writes.push(request);
      }
    });
    await page.goto(tabUrl);
    await page.getByRole("button", { name: "Apply policy" }).click();
    const dialog = page.getByRole("dialog", { name: "Apply policy" });
    await dialog.getByRole("combobox", { name: "Policy" }).click();
    await page.getByRole("option", { name: oversizedPolicy.name }).click();
    await dialog.getByLabel("Start date").fill("2026-01-01");

    const preview = dialog.getByRole("region", { name: "Schedule preview" });
    const limitError = dialog.getByText(
      "This policy has more than 20 recommendations. Choose a policy with at most 20 recommendations.",
    );
    await expect(preview.getByRole("listitem")).toHaveCount(21);
    await expect(limitError).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Add 21 recommendations" }),
    ).toBeDisabled();
    await dialog.getByLabel("Start date").press("Enter");
    await expect(dialog).toBeVisible();
    expect(writes).toHaveLength(0);

    await dialog.getByRole("combobox", { name: "Policy" }).click();
    await page.getByRole("option", { name: policy.name }).click();
    await expect(limitError).toBeHidden();
    await expect(preview.getByRole("listitem")).toHaveCount(20);
    await expect(preview).toContainText("Due 01 Jan 2026");
    await expect(preview).toContainText("Due 29 Jan 2026");

    const [response] = await Promise.all([
      // Twenty creates in one batch can take longer than the default wait
      // on a busy backend.
      page.waitForResponse((response) => isBatch(response.request()), {
        timeout: 30_000,
      }),
      dialog.getByRole("button", { name: "Add 20 recommendations" }).click(),
    ]);
    expect(response.ok()).toBeTruthy();
    await expectToast(page, "Immunization policy applied");
    await expect(dialog).toBeHidden();
    expect(writes).toHaveLength(1);
    const body =
      writes[0].postDataJSON() as BatchRequestBody<ImmunizationRecommendationCreate>;
    expect(body.requests).toHaveLength(20);
    for (const entry of body.requests) {
      expect(entry).toMatchObject({
        url: `/api/v1/patient/${patientId}/immunization/recommendation/`,
        method: "POST",
        body: {
          patient: patientId,
          encounter: encounterId,
          is_group: false,
          forecast_status: "due",
        },
      });
      expect(entry.body).not.toHaveProperty("children");
      expect(entry.body.parent ?? null).toBeNull();
    }

    const saved = await savedPolicyRecommendations(request, patientId, series);
    expect(saved).toHaveLength(20);
    expect(new Set(saved.map((item) => item.id)).size).toBe(20);
    expect(
      saved.every((item) => !item.is_group && item.forecast_status === "due"),
    ).toBe(true);
    expect(saved.find((item) => item.dose_number === "1")).toMatchObject({
      codes: [policyVaccine],
      earliest_date: "2025-12-31",
      due_date: "2026-01-01",
      overdue_date: "2026-01-15",
      series_number: "20",
    });
    expect(saved.find((item) => item.dose_number === "2")).toMatchObject({
      due_date: "2026-01-29",
    });
    await expect(
      page
        .getByRole("list", { name: "Schedule" })
        .getByRole("listitem")
        .filter({ hasText: series }),
    ).toHaveCount(20);
  });

  test("rolls back every policy dose when a later dose fails and retries without duplicates", async ({
    page,
    request,
  }) => {
    const series = `Policy retry ${faker.string.uuid()}`;
    const policy = dosePolicy(series, 2);
    await routePolicies(page, [policy]);
    let attempts = 0;
    await page.route(
      (url) => url.pathname === "/api/v1/batch_requests/",
      async (route) => {
        const body = route
          .request()
          .postDataJSON() as BatchRequestBody<ImmunizationRecommendationCreate>;
        if (!body.requests.some((item) => item.body.series === series)) {
          return route.continue();
        }
        attempts++;
        if (attempts === 1) {
          // Let the real backend accept the first dose and reject the second;
          // the subsequent GET proves rollback, not a simulated mock store.
          return route.continue({
            postData: JSON.stringify({
              ...body,
              requests: body.requests.map((item, index) =>
                index === 1
                  ? {
                      ...item,
                      body: { ...item.body, forecast_status: "invalid-status" },
                    }
                  : item,
              ),
            }),
          });
        }
        return route.continue();
      },
    );
    await page.goto(tabUrl);
    await page.getByRole("button", { name: "Apply policy" }).click();
    const dialog = page.getByRole("dialog", { name: "Apply policy" });
    await dialog.getByRole("combobox", { name: "Policy" }).click();
    await page.getByRole("option", { name: policy.name }).click();
    await dialog.getByLabel("Start date").fill("2026-01-01");
    const apply = dialog.getByRole("button", { name: "Add 2 recommendations" });
    const [failed] = await Promise.all([
      page.waitForResponse((response) => isBatch(response.request())),
      apply.click(),
    ]);
    expect(failed.status()).toBe(400);
    const failure = await failed.json();
    expect(failure.results).toHaveLength(2);
    expect(failure.results[0].status_code).toBeGreaterThanOrEqual(200);
    expect(failure.results[0].status_code).toBeLessThan(300);
    expect(failure.results[1].status_code).toBe(400);
    await expectAndDismissToast(
      page,
      "The policy could not be applied. Please try again.",
    );
    expect(
      await savedPolicyRecommendations(request, patientId, series),
    ).toEqual([]);
    await expect(dialog).toBeVisible();
    await expect(apply).toBeEnabled();
    await expect(
      dialog
        .getByRole("region", { name: "Schedule preview" })
        .getByRole("listitem"),
    ).toHaveCount(2);

    const [retried] = await Promise.all([
      page.waitForResponse((response) => isBatch(response.request())),
      apply.click(),
    ]);
    expect(retried.ok()).toBeTruthy();
    await expectToast(page, "Immunization policy applied");
    await expect(dialog).toBeHidden();
    expect(attempts).toBe(2);
    const saved = await savedPolicyRecommendations(request, patientId, series);
    expect(saved).toHaveLength(2);
    expect(new Set(saved.map((item) => item.id)).size).toBe(2);
    expect(saved.map((item) => item.dose_number).sort()).toEqual(["1", "2"]);
    expect(saved.every((item) => item.forecast_status === "due")).toBe(true);
    await expect(
      page
        .getByRole("list", { name: "Schedule" })
        .getByRole("listitem")
        .filter({ hasText: series }),
    ).toHaveCount(2);
  });

  test("switches the linked recommendation, records its vaccine and completes it", async ({
    page,
  }) => {
    const due = recommendation();
    const nextVaccine = { ...vaccine, code: "03", display: "MMR vaccine" };
    const selected = recommendation({ codes: [nextVaccine], diseases: [] });
    const writes = await routeImmunizations(page, patientId, {
      recommendations: [due, selected],
    });
    await page.goto(tabUrl);

    const item = page
      .getByRole("list", { name: "Schedule" })
      .getByRole("listitem", { name: vaccine.display });
    await expect(item).toContainText("Dose 1 of 3");
    await item
      .getByRole("button", { name: `Record dose of ${vaccine.display}` })
      .click();

    const sheet = page.getByRole("dialog", { name: "Record immunization" });
    await expect(
      sheet.getByRole("combobox", { name: "Vaccine", exact: true }),
    ).toContainText(vaccine.display);
    await expect(
      sheet.getByRole("checkbox", {
        name: "Mark the recommendation as complete",
      }),
    ).toBeChecked();
    await sheet.getByRole("combobox", { name: "For recommendation" }).click();
    await page.getByRole("option", { name: /MMR vaccine/ }).click();
    await expect(
      sheet.getByRole("combobox", { name: "Vaccine", exact: true }),
    ).toContainText(nextVaccine.display);
    await sheet.getByRole("spinbutton", { name: "Dose" }).fill("0.5");

    const [record] = await Promise.all([
      page.waitForRequest((request) => isWrite(request, "POST", "record")),
      sheet.getByRole("button", { name: "Save immunization" }).click(),
    ]);
    expect(record.postDataJSON()).toMatchObject({
      encounter: encounterId,
      status: "completed",
      primary_source: true,
      recommendation: selected.id,
      code: nextVaccine,
      dose_quantity: {
        value: "0.5",
        unit: { code: "mL", system: "http://unitsofmeasure.org" },
      },
      is_subpotent: false,
    });
    expect(record.postDataJSON().administered_by).toEqual(expect.any(String));
    expect(record.postDataJSON()).not.toHaveProperty("reason");

    await expect(sheet).toBeHidden();
    const update = writes.find((request) =>
      isWrite(request, "PUT", "recommendation"),
    );
    expect(update?.postDataJSON()).toMatchObject({
      forecast_status: "complete",
      codes: [nextVaccine],
      due_date: selected.due_date,
    });
    expect(new URL(update!.url()).pathname).toBe(
      `/api/v1/patient/${patientId}/immunization/recommendation/${selected.id}/`,
    );
    await expectToast(page, "Immunization recorded");
    await expect(
      page
        .getByRole("list", { name: "Administered" })
        .getByRole("listitem", { name: nextVaccine.display }),
    ).toContainText("Completed");
    const schedule = page.getByRole("list", { name: "Schedule" });
    const completed = schedule.getByRole("listitem", {
      name: nextVaccine.display,
    });
    await expect(rowBadge(completed)).toHaveText("Complete");
    await expect(
      completed.getByRole("button", {
        name: `Record dose of ${nextVaccine.display}`,
      }),
    ).toHaveCount(0);
    // Settled recommendations sort after the active ones.
    await expect(schedule.getByRole("listitem").last()).toHaveAccessibleName(
      nextVaccine.display,
    );
    await expect(rowBadge(item)).toHaveText("Due");
    await expect(
      item.getByRole("button", { name: `Record dose of ${vaccine.display}` }),
    ).toBeVisible();
  });

  test("shows load failures separately from empty clinical lists and policy catalogues, with retry", async ({
    page,
  }) => {
    await routeImmunizations(page, patientId);
    const unavailable = new Set(["recommendation", "record"]);
    await page.route(
      (url) =>
        ["recommendation", "record"].some(
          (resource) =>
            url.pathname ===
            `/api/v1/patient/${patientId}/immunization/${resource}/`,
        ),
      (route) => {
        const resource = new URL(route.request().url()).pathname
          .split("/")
          .at(-2)!;
        return unavailable.has(resource)
          ? route.fulfill({
              status: 503,
              json: { detail: "Temporarily unavailable" },
            })
          : route.fallback();
      },
    );
    let catalogueUnavailable = true;
    await page.route(
      (url) => url.pathname === "/api/v1/immunization/policy/",
      (route) =>
        catalogueUnavailable
          ? route.fulfill({
              status: 503,
              json: { detail: "Temporarily unavailable" },
            })
          : route.fulfill({ json: { count: 0, results: [] } }),
    );
    await page.goto(tabUrl);
    for (const [resource, name, empty] of [
      ["recommendation", "Schedule", "No recommendations scheduled"],
      ["record", "Administered", "No immunizations recorded"],
    ]) {
      const section = page.getByRole("region", { name, exact: true });
      await expect(section.getByRole("alert")).toContainText(
        "Could not load this clinical information.",
      );
      await expect(section.getByText(empty, { exact: true })).toBeHidden();
      unavailable.delete(resource);
      await section
        .getByRole("button", { name: "Try Again", exact: true })
        .click();
      await expect(section.getByText(empty, { exact: true })).toBeVisible();
      await expect(section.getByRole("alert")).toBeHidden();
    }

    await page.getByRole("button", { name: "Apply policy" }).click();
    const dialog = page.getByRole("dialog", { name: "Apply policy" });
    await expect(dialog.getByRole("alert")).toContainText(
      "Unable to load immunization policies.",
    );
    await expect(
      dialog.getByText("No immunization policies yet", { exact: true }),
    ).toBeHidden();
    await expect(
      dialog.getByRole("combobox", { name: "Policy" }),
    ).toBeDisabled();
    catalogueUnavailable = false;
    await dialog
      .getByRole("button", { name: "Try Again", exact: true })
      .click();
    await expect(
      dialog.getByText("No immunization policies yet", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByRole("alert")).toBeHidden();
    await expect(
      dialog.getByRole("combobox", { name: "Policy" }),
    ).toBeEnabled();
  });

  test("requires a reason when an immunization was not given", async ({
    page,
  }) => {
    await routeTerminology(page);
    await routeImmunizations(page, patientId);
    await page.goto(tabUrl);

    await page.getByRole("button", { name: "Record immunization" }).click();
    const sheet = page.getByRole("dialog", { name: "Record immunization" });
    const save = sheet.getByRole("button", { name: "Save immunization" });

    await save.click();
    await expect(sheet.getByText("Select the vaccine.")).toBeVisible();

    await sheet.getByRole("combobox", { name: "Vaccine", exact: true }).click();
    // routeTerminology serves no starred or recent codes, so the picker's
    // only options are its search results.
    await page.getByRole("option").filter({ hasText: vaccine.display }).click();
    await sheet.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "Not given" }).click();
    await expect(
      sheet.getByRole("region", { name: "Administration details" }),
    ).toBeHidden();

    await save.click();
    await expect(
      sheet.getByText("Select why the immunization was not given."),
    ).toBeVisible();

    await sheet.getByRole("combobox", { name: "Reason not given" }).click();
    await page.getByRole("option", { name: "Patient objection" }).click();
    const [record] = await Promise.all([
      page.waitForRequest((request) => isWrite(request, "POST", "record")),
      save.click(),
    ]);
    const body = record.postDataJSON();
    expect(body).toMatchObject({
      encounter: encounterId,
      status: "not_done",
      reason: "PATOBJ",
      code: vaccine,
    });
    for (const field of [
      "dose_quantity",
      "administered_by",
      "location",
      "is_subpotent",
      "recommendation",
    ]) {
      expect(body).not.toHaveProperty(field);
    }
  });

  test("keeps long vaccine, route and site names inside their fields", async ({
    page,
  }) => {
    const longVaccine = {
      ...vaccine,
      display:
        "Aspirin 75 mg and atorvastatin (as atorvastatin calcium) 20 mg and clopidogrel (as clopidogrel bisulfate) 75 mg oral capsule",
    };
    const codings = {
      Route: {
        system: "http://snomed.info/sct",
        code: "418821007",
        display: "Intracorporus cavernosum route",
      },
      Site: {
        system: "http://snomed.info/sct",
        code: "368209003",
        display: "Structure of right deltoid muscle",
      },
    };
    await routeTerminology(page, {
      "system-route": codings.Route,
      "system-body-site": codings.Site,
    });
    await routeImmunizations(page, patientId, {
      recommendations: [recommendation({ codes: [longVaccine] })],
    });
    await page.goto(tabUrl);
    await page
      .getByRole("button", { name: `Record dose of ${longVaccine.display}` })
      .click();
    const sheet = page.getByRole("dialog", { name: "Record immunization" });
    await expect(
      sheet.getByRole("combobox", { name: "For recommendation" }),
    ).toContainText(longVaccine.display);
    await expect(
      sheet.getByRole("combobox", { name: "Vaccine", exact: true }),
    ).toHaveText(longVaccine.display);
    for (const [name, coding] of Object.entries(codings)) {
      const picker = sheet.getByRole("combobox", { name, exact: true });
      await picker.click();
      await page
        .getByRole("option")
        .filter({ hasText: coding.display })
        .click();
      await expect(picker).toHaveText(coding.display);
    }

    // A long name stays inside its column rather than widening the sheet.
    const body = sheet.locator('[data-slot="sheet-body"]');
    await expect
      .poll(() => body.evaluate((node) => node.scrollWidth - node.clientWidth))
      .toBe(0);
    for (const name of ["For recommendation", "Vaccine", "Route", "Site"]) {
      const control = (await sheet
        .getByRole("combobox", { name, exact: true })
        .boundingBox())!;
      const column = (await sheet
        .locator('[data-slot="form-item"]')
        .filter({ has: page.getByRole("combobox", { name, exact: true }) })
        .boundingBox())!;
      expect(control.x, name).toBeGreaterThanOrEqual(column.x - 0.5);
      expect(control.x + control.width, name).toBeLessThanOrEqual(
        column.x + column.width + 0.5,
      );
    }
    // The pickers wrap the whole name, clear of the border.
    for (const name of ["Vaccine", "Route", "Site"]) {
      const picker = sheet.getByRole("combobox", { name, exact: true });
      const text = picker.locator("span").first();
      const button = (await picker.boundingBox())!;
      const lines = (await text.boundingBox())!;
      expect(lines.y - button.y, name).toBeGreaterThanOrEqual(6);
      expect(
        button.y + button.height - (lines.y + lines.height),
        name,
      ).toBeGreaterThanOrEqual(6);
      expect(
        await text.evaluate((node) => node.scrollWidth - node.clientWidth),
        name,
      ).toBe(0);
    }
  });

  test("renders every schedule and record state", async ({ page }) => {
    const coding = (display: string, code: string) => ({
      ...vaccine,
      code,
      display,
    });
    // Dates far from today keep each derived status stable.
    const overdue = recommendation({
      codes: [coding("Overdue vaccine", "01")],
      diseases: [],
      due_date: "2024-01-01",
      overdue_date: "2024-02-01",
    });
    const due = recommendation({
      earliest_date: "2020-01-01",
      due_date: "2098-01-01",
      description: "Give with the 6 week visit",
    });
    const upcoming = recommendation({
      codes: [coding("Upcoming vaccine", "02")],
      diseases: [],
      series: null,
      dose_number: "2",
      series_number: null,
      earliest_date: "2099-01-01",
      due_date: null,
    });
    const settled = (
      [
        ["complete", "Complete vaccine", "2023-01-01"],
        ["immune", "Immune vaccine", "2023-02-01"],
      ] as const
    ).map(([forecast_status, display, due_date], index) =>
      recommendation({
        forecast_status,
        codes: [coding(display, `1${index}`)],
        diseases: [],
        earliest_date: null,
        due_date,
      }),
    );
    const unspecified = recommendation({
      forecast_status: "contraindicated",
      codes: [],
      diseases: [],
      series: null,
      dose_number: null,
      earliest_date: null,
      due_date: null,
    });
    const group = recommendation({
      is_group: true,
      codes: [],
      series: "Childhood schedule",
    });
    const record = (
      display: string,
      fields: Partial<ImmunizationRead>,
    ): ImmunizationRead => ({
      id: faker.string.uuid(),
      status: "completed",
      code: coding(display, faker.string.numeric(3)),
      occurrence: "2025-01-01T09:30:00Z",
      primary_source: true,
      ...fields,
    });
    const records = [
      record("Entered in error vaccine", {
        status: "entered_in_error",
        occurrence: "2025-01-01T09:30:00Z",
      }),
      record("Given vaccine", {
        occurrence: "2025-03-01T09:30:00Z",
        dose_quantity: {
          value: "0.5",
          unit: {
            code: "mL",
            display: "milliliter",
            system: "http://unitsofmeasure.org",
          },
        },
        route: coding("Intramuscular route", "78421000"),
        site: coding("Structure of deltoid muscle", "35259002"),
        note: "Tolerated well",
      }),
      record("Undated vaccine", { occurrence: null }),
      record("Not given vaccine", {
        status: "not_done",
        reason: "OSTOCK",
        occurrence: "2025-02-01T09:30:00Z",
      }),
      record("Draft vaccine", {
        status: "draft",
        occurrence: "2024-12-01T09:30:00Z",
      }),
      record("Subpotent vaccine", {
        occurrence: "2024-11-01T09:30:00Z",
        primary_source: false,
        is_subpotent: true,
        subpotent_reason: "Cold chain broken",
      }),
    ];
    await routeImmunizations(page, patientId, {
      recommendations: [unspecified, ...settled, group, upcoming, due, overdue],
      records,
    });
    await page.goto(tabUrl);

    await test.step("The schedule lists active rows by date, then the settled ones, without groups", async () => {
      const rows = page
        .getByRole("list", { name: "Schedule" })
        .getByRole("listitem");
      await expect(rows).toHaveCount(6);
      const expected = [
        ["Overdue vaccine", "Overdue"],
        [vaccine.display, "Due"],
        ["Upcoming vaccine", "Upcoming"],
        ["Complete vaccine", "Complete"],
        ["Immune vaccine", "Immune"],
        ["Vaccine not specified", "Contraindicated"],
      ];
      for (const [index, [name, status]] of expected.entries()) {
        await expect(rows.nth(index)).toHaveAccessibleName(name);
        await expect(rowBadge(rows.nth(index))).toHaveText(status);
      }
      await expect(rows.nth(1)).toContainText(
        "Hepatitis B primary series · Dose 1 of 3 · Protects against Hepatitis B",
      );
      await expect(rows.nth(1)).toContainText(/Earliest:\s*01 Jan 2020/);
      await expect(rows.nth(1)).toContainText(/Due:\s*01 Jan 2098/);
      await expect(rows.nth(1)).toContainText("Give with the 6 week visit");
      await expect(rows.nth(0)).toContainText(/Overdue:\s*01 Feb 2024/);
      await expect(rows.nth(2)).toContainText("Dose 2");
      await expect(rows.nth(2)).not.toContainText("Dose 2 of");
      await expect(
        page.getByRole("list", { name: "Schedule" }),
      ).not.toContainText("Childhood schedule");
      await expect(page.getByText("1 overdue", { exact: true })).toBeVisible();
      await expect(page.getByText("1 due", { exact: true })).toBeVisible();
      // Record dose only on active rows; Status on every row.
      for (const index of [0, 1, 2]) {
        await expect(
          rows.nth(index).getByRole("button", { name: /^Record dose of / }),
        ).toBeVisible();
      }
      for (const index of [3, 4, 5]) {
        await expect(
          rows.nth(index).getByRole("button", { name: /^Record dose of / }),
        ).toHaveCount(0);
      }
      await expect(
        page.getByRole("button", { name: /^Update status of / }),
      ).toHaveCount(6);
    });

    await test.step("The records list newest first with each status and detail", async () => {
      const rows = page
        .getByRole("list", { name: "Administered" })
        .getByRole("listitem");
      await expect(rows).toHaveCount(6);
      const expected = [
        ["Given vaccine", "Completed"],
        ["Not given vaccine", "Not given"],
        ["Entered in error vaccine", "Entered in error"],
        ["Draft vaccine", "Draft"],
        ["Subpotent vaccine", "Completed"],
        ["Undated vaccine", "Completed"],
      ];
      for (const [index, [name, status]] of expected.entries()) {
        await expect(rows.nth(index)).toHaveAccessibleName(name);
        await expect(rowBadge(rows.nth(index))).toHaveText(status);
      }
      await expect(rows.nth(0)).toContainText(
        "0.5 milliliter · Intramuscular route · Structure of deltoid muscle",
      );
      await expect(rows.nth(0)).toContainText("Tolerated well");
      await expect(rows.nth(1)).toContainText(
        "Not given: Vaccine out of stock",
      );
      await expect(rows.nth(4)).toContainText("Reported");
      await expect(rows.nth(4)).toContainText("Subpotent");
      await expect(rows.nth(4)).toContainText("Cold chain broken");
      await expect(rows.nth(5)).toContainText("Date not recorded");

      const enteredInError = rows.nth(2);
      await expect(
        enteredInError.getByText("Entered in error vaccine", { exact: true }),
      ).toHaveCSS("text-decoration-line", "line-through");
      await expect(enteredInError.getByRole("button")).toHaveCount(0);
      await expect(
        page
          .getByRole("list", { name: "Administered" })
          .getByRole("button", { name: /^Edit / }),
      ).toHaveCount(5);
    });
  });

  test("opens the Immunizations tab with G then I", async ({ page }) => {
    await test.step("Open the encounter's Overview", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
      );
      await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    await test.step("Press G then I", async () => {
      await page.keyboard.press("g");
      await page.keyboard.press("i");
    });

    await test.step("The Immunizations tab opens", async () => {
      await expect(
        page.getByRole("tab", { name: "Immunizations" }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(page).toHaveURL(tabUrl);
      await expect(
        page.getByText("No recommendations scheduled", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Apply policy" }),
      ).toBeVisible();
    });
  });
});

test.describe("Patient immunization history", () => {
  test("shows the forecast and administered doses read only", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const patientId = getPatientId();
    const overdue = recommendation({
      due_date: "2024-01-01",
      overdue_date: "2024-02-01",
    });
    const complete = recommendation({
      codes: [{ ...vaccine, display: "MMR vaccine", code: "03" }],
      forecast_status: "complete",
    });
    const group = recommendation({
      is_group: true,
      codes: [],
      series: "Childhood schedule",
    });
    const reported: ImmunizationRead = {
      id: faker.string.uuid(),
      status: "completed",
      code: vaccine,
      occurrence: "2024-01-10T09:30:00Z",
      primary_source: false,
      note: "Card shown by the parent",
    };
    await routeImmunizations(page, patientId, {
      recommendations: [complete, group, overdue],
      records: [reported],
    });
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/history/immunizations`,
    );

    const schedule = page.getByRole("list", { name: "Schedule" });
    await expect(schedule.getByRole("listitem")).toHaveCount(2);
    // Active recommendations sort before settled ones.
    await expect(schedule.getByRole("listitem").first()).toContainText(
      "Overdue",
    );
    await expect(schedule).not.toContainText("Childhood schedule");
    await expect(page.getByText("1 overdue")).toBeVisible();

    const administered = page
      .getByRole("list", { name: "Administered" })
      .getByRole("listitem", { name: vaccine.display });
    await expect(administered).toContainText("Reported");
    await expect(administered).toContainText("Card shown by the parent");

    for (const name of [
      "Apply policy",
      "Record immunization",
      `Record dose of ${vaccine.display}`,
      `Update status of ${vaccine.display}`,
      "Update status of MMR vaccine",
      `Edit ${vaccine.display}`,
    ]) {
      await expect(page.getByRole("button", { name })).toHaveCount(0);
    }
  });
});
