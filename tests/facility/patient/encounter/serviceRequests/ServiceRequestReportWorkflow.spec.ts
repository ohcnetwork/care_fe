import { faker } from "@faker-js/faker";
import { expect, Page, test } from "@playwright/test";
import { mockTestPlugin } from "tests/helper/testPlugin";
import {
  expectEscapeRestoresFocus,
  openOverlayFromMenu,
} from "tests/helper/ui";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

import { reportTypeCombobox } from "./serviceRequest";

test.use({ storageState: "tests/.auth/user.json" });

interface ReportWorkflowOptions {
  hasEncounter?: boolean;
  orderStatus?: "active" | "completed";
  hasReportCode?: boolean;
  hasExistingReport?: boolean;
  reportStatus?: "preliminary" | "final";
  specimenScenario?:
    "fractional-template" | "draft-without-quantity" | "collected";
}

async function mockReportWorkflow(
  page: Page,
  {
    hasEncounter = true,
    orderStatus = "active",
    hasReportCode = false,
    hasExistingReport = false,
    reportStatus = "preliminary",
    specimenScenario,
  }: ReportWorkflowOptions = {},
) {
  const facilityId = getFacilityId();
  const patientId = getPatientId();
  const serviceRequestId = faker.string.uuid();
  const code = {
    system: "test",
    code: faker.string.alphanumeric(8),
    display: faker.word.words(3),
  };
  const specimenDefinition = {
    id: faker.string.uuid(),
    slug: faker.string.uuid(),
    title: faker.word.words(3),
    type_collected: code,
    collection: {
      quantity: {
        value: specimenScenario === "fractional-template" ? "0.5" : "4",
        unit: code,
      },
    },
  };
  const draft = {
    id: faker.string.uuid(),
    status: "draft",
    accession_identifier: faker.string.uuid(),
    specimen_definition: specimenDefinition,
    specimen_type: code,
    collection: { quantity: null },
  };
  const collected = {
    ...draft,
    id: faker.string.uuid(),
    status: "available",
    processing: [],
  };
  const discarded = {
    ...collected,
    id: faker.string.uuid(),
    status: "unavailable",
    note: faker.lorem.sentence(),
  };
  const specimens = {
    "fractional-template": [],
    "draft-without-quantity": [draft],
    collected: [collected, discarded],
  };
  const activity = {
    id: faker.string.uuid(),
    slug: faker.string.uuid(),
    title: faker.word.words(3),
    classification: "laboratory",
    diagnostic_report_codes: hasReportCode ? [code] : [],
    specimen_requirements: specimenScenario ? [specimenDefinition] : [],
    observation_result_requirements: [],
  };
  const encounter = {
    id: getEncounterId(),
    patient: {
      id: patientId,
      name: faker.person.fullName(),
      gender: "male",
      date_of_birth: "1990-01-01",
      instance_identifiers: [],
    },
    status: "in_progress",
    encounter_class: "imp",
    priority: "routine",
    period: { start: "2026-09-19T09:00:00Z" },
    facility: { id: facilityId, name: faker.company.name() },
    status_history: { history: [] },
    created_date: "2026-09-19T09:00:00Z",
  };
  const user = {
    username: "reviewer",
    first_name: "Review",
    last_name: "Clinician",
    profile_picture_url: null,
  };
  const report = {
    id: faker.string.uuid(),
    status: reportStatus,
    code,
    category: { system: "test", code: "lab", display: "Laboratory" },
    conclusion: faker.lorem.sentence(),
    note: "",
    observations: [],
    created_by: user,
    updated_by: user,
    encounter,
    service_request: { id: serviceRequestId, title: activity.title },
    created_date: "2026-09-19T10:00:01Z",
    modified_date: "2026-09-19T10:00:45Z",
  };
  const reports = hasExistingReport ? [report] : [];
  const reportCollectionUrl = `**/api/v1/patient/${patientId}/diagnostic_report/`;
  const serviceRequestUrl = `**/api/v1/facility/${facilityId}/service_request/${serviceRequestId}/`;

  await page.route(reportCollectionUrl, (route) => {
    reports.push(report);
    return route.fulfill({ status: 201, json: report });
  });
  await page.route(`${reportCollectionUrl}${report.id}/`, (route) =>
    route.fulfill({ json: report }),
  );
  await page.route(serviceRequestUrl, (route) =>
    route.fulfill({
      json: {
        id: serviceRequestId,
        title: activity.title,
        category: "laboratory",
        status: orderStatus,
        intent: "order",
        priority: "routine",
        activity_definition: activity,
        encounter: hasEncounter ? encounter : null,
        diagnostic_reports: reports,
        specimens: specimenScenario ? specimens[specimenScenario] : [],
        locations: [],
        tags: [],
      },
    }),
  );
  await page.route(
    `**/api/v1/facility/${facilityId}/activity_definition/${activity.slug}/`,
    (route) => route.fulfill({ json: activity }),
  );
  for (const resource of ["charge_item", "account"]) {
    await page.route(
      `**/api/v1/facility/${facilityId}/${resource}/?*`,
      (route) => route.fulfill({ json: { count: 0, results: [] } }),
    );
  }
  await page.route("**/api/v1/files/?*", (route) =>
    route.fulfill({ json: { count: 0, results: [] } }),
  );

  return {
    url: `/facility/${facilityId}/service_requests/${serviceRequestId}`,
    serviceRequestUrl,
    serviceRequestId,
    activity,
    report,
    reportCollectionUrl,
    batchUrl: "**/api/v1/batch_requests/",
    updateSpecimenUrl: `**/specimen/${draft.id}/`,
    discarded,
    discardSpecimenUrl: `**/specimen/${collected.id}/`,
  };
}

test.describe("Service request report workflow", () => {
  for (const orderStatus of ["active", "completed"] as const) {
    test(`exposes the order action before a report exists for a request with status ${orderStatus}`, async ({
      page,
    }) => {
      const fixture =
        await test.step("Open the order before a report exists", async () => {
          await mockTestPlugin(page);
          const fixture = await mockReportWorkflow(page, { orderStatus });
          await page.goto(fixture.url);
          return fixture;
        });

      await test.step("Verify patient context and edit permissions for the order action", async () => {
        const action = page.getByRole("button", {
          name: "Order action " + fixture.serviceRequestId,
          exact: true,
        });
        await expect(action).toHaveAttribute("data-patient", getPatientId());
        if (orderStatus === "completed") await expect(action).toBeDisabled();
        else await expect(action).toBeEnabled();
        await expect(
          page.locator("#service-request-section-review"),
        ).toHaveCount(0);
      });
    });
  }

  test("keeps an order without an encounter readable without offering patient actions", async ({
    page,
  }) => {
    const fixture =
      await test.step("Open an order with no encounter on mobile", async () => {
        await page.setViewportSize({ width: 390, height: 844 });
        const fixture = await mockReportWorkflow(page, {
          hasEncounter: false,
          hasReportCode: true,
          specimenScenario: "fractional-template",
        });
        await page.goto(fixture.url);
        return fixture;
      });

    await test.step("Verify the order stays readable without report tabs or specimen creation", async () => {
      await expect(
        page.getByText(
          "Reporting is unavailable here because patient details are missing.",
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          name: fixture.activity.title,
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: /^(Results|Review)$/ }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Print All QR Codes" }),
      ).toBeDisabled();
      await expect(
        page.locator("#service-request-section-results"),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Open report panel" }),
      ).toHaveCount(0);
    });
  });

  test("does not copy a fractional template quantity into the draft", async ({
    page,
  }) => {
    const fixture = await mockReportWorkflow(page, {
      specimenScenario: "fractional-template",
    });
    await page.route(fixture.batchUrl, (route) =>
      route.fulfill({ json: { results: [] } }),
    );
    await page.goto(fixture.url);
    // The tube row keeps the template's quantity editable.
    await expect(
      page.getByRole("spinbutton", { name: "Quantity" }),
    ).toHaveValue("0.5");
    const created = page.waitForRequest(fixture.batchUrl);
    await page.getByRole("button", { name: "Print All QR Codes" }).click();
    const [{ body }] = (await created).postDataJSON().requests;
    expect(body.specimen.collection.quantity).toBeNull();
  });

  test("sends null when a collector clears the optional quantity", async ({
    page,
  }) => {
    const fixture = await mockReportWorkflow(page, {
      specimenScenario: "draft-without-quantity",
    });
    await page.route(fixture.updateSpecimenUrl, (route) =>
      route.fulfill({ json: {} }),
    );
    await page.goto(fixture.url);
    const value = page.getByRole("spinbutton", { name: "Quantity" });
    // Reopening the draft must not reapply the definition's quantity.
    await expect(value).toHaveValue("");
    await value.fill("2");
    await value.fill("");
    const updated = page.waitForRequest(fixture.updateSpecimenUrl);
    await page.getByRole("button", { name: "Collect", exact: true }).click();
    expect((await updated).postDataJSON().collection.quantity).toBeNull();
  });

  test("shows discarded specimens in the history sheet opened from the menu", async ({
    page,
  }) => {
    const fixture = await mockReportWorkflow(page, {
      specimenScenario: "collected",
    });
    await page.goto(fixture.url);
    const history = page.getByRole("button", {
      name: "View Specimen History",
      exact: true,
    });
    const sheet = page.getByRole("dialog", {
      name: "Specimen History",
      exact: true,
    });
    await openOverlayFromMenu(page, history, "View Specimen History", sheet);
    await expect(sheet.getByText("Unavailable", { exact: true })).toBeVisible();
    await expect(sheet.getByText(fixture.discarded.note)).toBeVisible();
    await expectEscapeRestoresFocus(page, sheet, history);
  });

  test("discards a collected specimen with the reason chosen in the confirmation", async ({
    page,
  }) => {
    const fixture = await mockReportWorkflow(page, {
      specimenScenario: "collected",
    });
    await page.route(fixture.discardSpecimenUrl, (route) =>
      route.fulfill({ json: {} }),
    );
    await page.goto(fixture.url);
    const actions = page.getByRole("button", { name: "Actions", exact: true });
    const confirmation = page.getByRole("alertdialog", {
      name: "Are you sure?",
      exact: true,
    });

    await test.step("Dismiss the confirmation after choosing a reason", async () => {
      await openOverlayFromMenu(page, actions, "Discard", confirmation);
      await confirmation
        .getByRole("radio", { name: /^Unsatisfactory/ })
        .click();
      await expectEscapeRestoresFocus(page, confirmation, actions);
    });

    await test.step("Discard with a reason", async () => {
      await openOverlayFromMenu(page, actions, "Discard", confirmation);
      const discard = confirmation.getByRole("button", {
        name: "Discard",
        exact: true,
      });
      // The dismissed reason must not carry over into the reopened dialog.
      await expect(
        confirmation.getByRole("radio", { checked: true }),
      ).toHaveCount(0);
      await expect(discard).toBeDisabled();
      await confirmation
        .getByRole("radio", { name: /^Unsatisfactory/ })
        .click();
      const updated = page.waitForRequest(fixture.discardSpecimenUrl);
      await discard.click();
      expect((await updated).postDataJSON().status).toBe("unsatisfactory");
      await expect(confirmation).toBeHidden();
    });
  });

  test("hides report entry for a template without observations, report codes, or existing reports", async ({
    page,
  }) => {
    const fixture = await mockReportWorkflow(page);
    await page.goto(fixture.url);
    await expect(
      page.getByRole("heading", { name: fixture.activity.title, exact: true }),
    ).toBeVisible();

    await expect(
      page.getByRole("button", { name: "Test Results Entry", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Create Report", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Save Results", exact: true }),
    ).toHaveCount(0);
  });

  test("allows report creation for a code-only template", async ({ page }) => {
    const fixture = await mockReportWorkflow(page, { hasReportCode: true });
    await page.goto(fixture.url);
    await expect(
      page.getByRole("button", { name: "Test Results Entry", exact: true }),
    ).toBeVisible();
    await reportTypeCombobox(page).click();
    await page
      .getByRole("option", {
        name: `${fixture.report.code.display} (${fixture.report.code.code})`,
        exact: true,
      })
      .click();

    const created = page.waitForRequest(fixture.reportCollectionUrl);
    await page
      .getByRole("button", { name: "Create Report", exact: true })
      .click();
    expect((await created).postDataJSON()).toMatchObject({
      code: fixture.report.code,
      service_request: fixture.report.service_request.id,
      status: "preliminary",
    });
    await expect(
      page.getByRole("button", { name: "Save Results", exact: true }),
    ).toBeVisible();
  });

  test("keeps an existing report editable after its template requirements are removed", async ({
    page,
  }) => {
    const fixture = await mockReportWorkflow(page, { hasExistingReport: true });
    await page.goto(fixture.url);
    await expect(
      page.getByRole("button", { name: "Save Results", exact: true }),
    ).toBeEnabled();
    await expect(
      page.getByRole("textbox", { name: "Conclusion", exact: true }),
    ).toHaveText(fixture.report.conclusion);
    await expect(
      page.getByRole("button", { name: "Create Report", exact: true }),
    ).toHaveCount(0);
  });

  test("shows updates within the creation minute in collapsed and expanded reports", async ({
    page,
  }) => {
    const fixture = await mockReportWorkflow(page, {
      hasExistingReport: true,
      reportStatus: "final",
    });
    await page.goto(fixture.url);
    const expand = page
      .locator("#service-request-section-review")
      .getByRole("button", {
        name: `Expand ${fixture.report.code.display}`,
        exact: true,
      });
    await expect(expand).toContainText("Updated:");
    await expect(expand.locator("time")).toHaveAttribute(
      "datetime",
      fixture.report.modified_date,
    );
    await expand.click();

    const review = page.locator("#service-request-section-review");
    await expect(
      review.getByRole("button", {
        name: `Collapse ${fixture.report.code.display}`,
        exact: true,
      }),
    ).toBeVisible();
    await expect(review.getByText(/^Created:/)).toBeVisible();
    await expect(review.getByText(/^Last Updated:/)).toBeVisible();
    await expect(review.locator("time")).toHaveCount(2);
    await expect(review.locator("time").first()).toHaveAttribute(
      "datetime",
      fixture.report.created_date,
    );
    await expect(review.locator("time").last()).toHaveAttribute(
      "datetime",
      fixture.report.modified_date,
    );
  });
});

test.describe("Service request encounter", () => {
  test("links to the request's encounter", async ({ page }) => {
    const fixture = await mockReportWorkflow(page);
    await page.goto(fixture.url);
    await expect(
      page.getByRole("link", { name: "View Encounter" }),
    ).toHaveAttribute(
      "href",
      `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/updates`,
    );
  });

  test.describe("without encounter access", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("shows the encounter without the link", async ({ page }) => {
      const fixture = await mockReportWorkflow(page);
      const facilityLoaded = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
          `/api/v1/facility/${getFacilityId()}/`,
      );
      // Hold the request until the facility's permissions have loaded
      await page.route(fixture.serviceRequestUrl, async (route) => {
        await facilityLoaded;
        await route.fallback();
      });
      await page.goto(fixture.url);
      await expect(
        page.getByRole("region", { name: "Encounter" }),
      ).toContainText("Inpatient");
      await expect(
        page.getByRole("link", { name: "View Encounter" }),
      ).toHaveCount(0);
    });
  });
});
