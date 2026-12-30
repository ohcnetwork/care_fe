import { faker } from "@faker-js/faker";
import { mockTestPlugin } from "tests/helper/testPlugin";
import { openOverlayFromMenu } from "tests/helper/ui";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";
import { expect, Locator, Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

function createObservation() {
  return {
    id: faker.string.uuid(),
    status: "final",
    value_type: "decimal",
    value: { value: "101" },
    component: [],
    effective_datetime: new Date().toISOString(),
    observation_definition: {
      id: faker.string.uuid(),
      title: faker.word.words(3),
      status: "active",
      description: "",
      category: "laboratory",
      code: { system: "test", code: "glucose", display: "Glucose" },
      permitted_data_type: "decimal",
      component: [],
      body_site: null,
      method: null,
      permitted_unit: null,
      qualified_ranges: [],
    },
  };
}

function createReport(
  observations: ReturnType<typeof createObservation>[] = [],
) {
  const serviceRequestId = faker.string.uuid();
  return {
    id: faker.string.uuid(),
    status: "preliminary",
    code: { system: "test", code: "panel", display: faker.word.words(3) },
    category: { system: "test", code: "lab", display: "Laboratory" },
    conclusion: "",
    note: "",
    observations,
    created_by: {
      username: "reviewer",
      first_name: "Review",
      last_name: "Clinician",
      profile_picture_url: null,
    },
    updated_by: {
      username: "reviewer",
      first_name: "Review",
      last_name: "Clinician",
      profile_picture_url: null,
    },
    encounter: {
      id: getEncounterId(),
      patient: {
        id: getPatientId(),
        name: faker.person.fullName(),
        gender: "male",
        date_of_birth: "1990-01-01",
        instance_identifiers: [],
      },
      status: "in_progress",
      encounter_class: "imp",
      priority: "routine",
      period: { start: new Date().toISOString() },
      facility: { id: getFacilityId(), name: faker.company.name() },
      status_history: { history: [] },
      created_date: new Date().toISOString(),
    },
    service_request: { id: serviceRequestId, title: faker.word.words(3) },
    created_date: new Date().toISOString(),
    modified_date: new Date().toISOString(),
  };
}

function createFile(reportId: string) {
  return {
    id: faker.string.uuid(),
    name: faker.word.words(2),
    file_type: "diagnostic_report",
    associating_id: reportId,
    mime_type: "application/pdf",
    extension: "pdf",
    is_archived: false,
    upload_completed: true,
    created_date: new Date().toISOString(),
    uploaded_by: {
      username: "reviewer",
      first_name: "Review",
      last_name: "Clinician",
    },
  };
}

const imageUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function createImageFile(reportId: string) {
  return {
    ...createFile(reportId),
    extension: "png",
    mime_type: "image/png",
    read_signed_url: imageUrl,
  };
}

interface ReportListSnapshot extends Omit<
  ReturnType<typeof createReport>,
  "observations"
> {
  observations?: ReturnType<typeof createObservation>[];
}

interface ReportOptions {
  otherReports?: ReturnType<typeof createReport>[];
  requiresResults?: boolean;
}

async function mockReviewPage(
  page: Page,
  report: ReturnType<typeof createReport>,
  listReport: ReportListSnapshot = report,
  { otherReports = [], requiresResults }: ReportOptions = {},
) {
  const facilityId = getFacilityId();
  const activity = {
    id: faker.string.uuid(),
    slug: faker.string.uuid(),
    title: faker.word.words(3),
    classification: "laboratory",
    diagnostic_report_codes: [
      report.code,
      ...otherReports.map((other) => other.code),
    ],
    specimen_requirements: [],
    observation_result_requirements: requiresResults
      ? [createObservation().observation_definition]
      : [],
  };
  for (const other of otherReports) {
    await page.route(
      `**/api/v1/patient/${getPatientId()}/diagnostic_report/${other.id}/`,
      (route) => route.fulfill({ json: other }),
    );
  }
  let reportRequests = 0;
  const reportUrl = `**/api/v1/patient/${getPatientId()}/diagnostic_report/${report.id}/`;
  await page.route(reportUrl, (route) => {
    if (route.request().method() === "PUT") {
      Object.assign(report, route.request().postDataJSON());
    } else {
      reportRequests += 1;
    }
    return route.fulfill({ json: report });
  });
  await page.route(
    `**/api/v1/facility/${facilityId}/service_request/${report.service_request.id}/`,
    (route) =>
      route.fulfill({
        json: {
          id: report.service_request.id,
          title: activity.title,
          category: "laboratory",
          status: "active",
          intent: "order",
          priority: "routine",
          activity_definition: activity,
          encounter: report.encounter,
          diagnostic_reports: [listReport, ...otherReports],
          specimens: [],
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

  return {
    url: `/facility/${facilityId}/service_requests/${report.service_request.id}`,
    reportUrl,
    reportRequests: () => reportRequests,
    canLeave: () =>
      page.evaluate(() =>
        window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
      ),
    entry: page
      .locator("#service-request-section-results")
      .locator('[data-slot="collapsible"]')
      .filter({
        has: page.locator('[data-slot="collapsible-trigger"]').filter({
          hasText: listReport.code.display,
        }),
      }),
    review: page
      .locator("#service-request-section-review")
      .locator('[data-slot="collapsible"]')
      .filter({
        has: page.getByRole("button", {
          name: new RegExp(`^(Expand|Collapse) ${report.code.display}$`),
        }),
      }),
  };
}

test.describe("Diagnostic report review", () => {
  test("keeps additional observation history available after every result is entered in error", async ({
    page,
  }) => {
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );

    for (const observationsInList of [true, false]) {
      await test.step(`History from ${observationsInList ? "list" : "fetched"} report observations`, async () => {
        const observation = createObservation();
        observation.status = "entered_in_error";
        const report = createReport([observation]);
        report.status = "final";
        const { observations, ...listReport } = report;
        const fixture = await mockReviewPage(
          page,
          report,
          observationsInList ? { ...listReport, observations } : listReport,
        );

        await page.goto(fixture.url);
        const expand = fixture.review.getByRole("button", {
          name: `Expand ${report.code.display}`,
          exact: true,
        });
        await expect(expand).toBeVisible();
        const history = fixture.review.getByRole("button", {
          name: "View Observation History",
          exact: true,
        });
        if (observationsInList) {
          await expect(history).toBeVisible();
        } else {
          await expect(history).toHaveCount(0);
        }
        expect(fixture.reportRequests()).toBe(0);

        await expand.click();
        await expect(
          fixture.review.getByRole("link", { name: "Print Report" }),
        ).toBeVisible();
        await expect(
          fixture.review.getByText(observation.observation_definition.title),
        ).toHaveCount(0);
        await history.click();
        await page
          .getByRole("menuitem", {
            name: "View Observation History",
            exact: true,
          })
          .click();
        const historySheet = page.getByRole("dialog");
        await expect(
          historySheet.getByRole("heading", {
            name: observation.observation_definition.title,
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          historySheet.getByText("Entered in Error", { exact: true }),
        ).toBeVisible();
        await expect(
          historySheet.getByText("101", { exact: true }),
        ).toBeVisible();
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(historySheet).toBeHidden();
        await expect(history).toBeFocused();
      });
    }
  });

  test("shows loading and error states in observation history before the report loads", async ({
    page,
  }) => {
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );
    const observation = createObservation();
    observation.status = "entered_in_error";
    const report = createReport([observation]);
    report.status = "final";
    const fixture = await mockReviewPage(page, report);
    let failReport = () => {};
    const reportHeld = new Promise<void>((resolve) => {
      failReport = resolve;
    });
    await page.route(fixture.reportUrl, async (route) => {
      await reportHeld;
      await route.fulfill({ status: 500, json: { detail: "Server error" } });
    });

    await page.goto(fixture.url);
    const history = fixture.review.getByRole("button", {
      name: "View Observation History",
      exact: true,
    });
    const historySheet = page.getByRole("dialog", {
      name: "Observation History",
      exact: true,
    });
    const emptyState = historySheet.getByText("No Deleted Observation", {
      exact: true,
    });

    await test.step("Show a skeleton while the report loads", async () => {
      await openOverlayFromMenu(
        page,
        history,
        "View Observation History",
        historySheet,
      );
      await expect(
        historySheet.locator('[data-slot="skeleton"]').first(),
      ).toBeVisible();
      await expect(emptyState).toHaveCount(0);
    });

    await test.step("Show an error instead of the empty state", async () => {
      failReport();
      await expect(
        historySheet.getByText("Unable to load observation history.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(emptyState).toHaveCount(0);
      await expect(historySheet.locator('[data-slot="skeleton"]')).toHaveCount(
        0,
      );
    });
  });

  test("saves fetched report metadata when the service request snapshot is stale", async ({
    page,
  }) => {
    const listReport = createReport();
    listReport.status = "modified";
    const report = {
      ...listReport,
      status: "preliminary",
      code: {
        system: "test",
        code: "updated-panel",
        display: faker.word.words(3),
      },
      category: { system: "test", code: "updated-lab", display: "Updated lab" },
      note: faker.lorem.sentence(),
    };
    const fixture = await mockReviewPage(page, report, listReport);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );
    await page.route("**/api/v1/batch_requests/", (route) =>
      route.fulfill({
        json: {
          results: [
            { reference_id: "update-report", status_code: 200, data: report },
          ],
        },
      }),
    );

    await page.goto(fixture.url);
    const entry = fixture.entry;
    await entry
      .getByRole("textbox", { name: "Conclusion", exact: true })
      .fill("Updated conclusion");
    const saved = page.waitForRequest("**/api/v1/batch_requests/");
    await entry.getByRole("button", { name: "Save Results" }).click();
    const { requests } = (await saved).postDataJSON();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      reference_id: "update-report",
      body: {
        id: report.id,
        status: "preliminary",
        code: report.code,
        category: report.category,
        note: report.note,
        conclusion: "Updated conclusion",
      },
    });
  });

  test("prevents approving unsaved Results and clears the draft if another reviewer approves", async ({
    page,
  }) => {
    const report = createReport();
    report.conclusion = "Saved conclusion";
    const listReport = { ...report };
    const fixture = await mockReviewPage(page, report, listReport);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );
    let batchRequests = 0;
    await page.route("**/api/v1/batch_requests/", (route) => {
      batchRequests += 1;
      return route.fulfill({ status: 400, json: {} });
    });

    await page.goto(fixture.url);
    const entry = fixture.entry;
    const save = entry.getByRole("button", { name: "Save Results" });
    const conclusion = entry.getByRole("textbox", {
      name: "Conclusion",
      exact: true,
    });
    await conclusion.fill("Unsubmitted entry draft");
    await expect(save).toBeEnabled();
    await expect.poll(fixture.canLeave).toBe(false);
    await fixture.review
      .getByRole("button", {
        name: `Expand ${report.code.display}`,
        exact: true,
      })
      .click();
    await expect(
      fixture.review.getByRole("button", {
        name: "Approve Results",
        exact: true,
      }),
    ).toBeDisabled();
    await expect(
      fixture.review.getByText("Unsubmitted entry draft"),
    ).toBeVisible();
    expect(report.conclusion).toBe("Saved conclusion");

    // A different tab can still approve the persisted version.
    await fixture.review
      .getByRole("button", {
        name: `Collapse ${report.code.display}`,
        exact: true,
      })
      .click();
    report.status = "final";
    const response = page.waitForResponse(fixture.reportUrl);
    await fixture.review
      .getByRole("button", {
        name: `Expand ${report.code.display}`,
        exact: true,
      })
      .click();
    await response;
    await expect(
      fixture.review.getByRole("link", { name: "Print Report" }),
    ).toBeVisible();
    await expect(save).toHaveCount(0);
    await expect(conclusion).not.toBeEditable();
    await expect(conclusion).toHaveText("Saved conclusion");
    await expect.poll(fixture.canLeave).toBe(true);
    await expect(
      fixture.review.getByText("Saved conclusion", { exact: true }),
    ).toBeVisible();
    expect(listReport.status).toBe("preliminary");
    expect(report.status).toBe("final");
    expect(batchRequests).toBe(0);
  });

  test("blocks approval during result entry and cancels a pending save on remote finalization", async ({
    page,
  }) => {
    const observation = createObservation();
    const report = createReport([observation]);
    report.conclusion = "Saved conclusion";
    const fixture = await mockReviewPage(page, report, { ...report });
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );
    let batchRequests = 0;
    await page.route("**/api/v1/batch_requests/", (route) => {
      batchRequests += 1;
      return route.fulfill({ status: 400, json: {} });
    });
    let releaseCatalog = () => {};
    const catalogGate = new Promise<void>((resolve) => {
      releaseCatalog = resolve;
    });
    const catalogUrl = "**/api/v1/observation_definition/?*";
    await page.route(catalogUrl, async (route) => {
      await catalogGate;
      await route.fulfill({
        json: {
          count: 1,
          results: [
            {
              ...observation.observation_definition,
              slug: faker.string.uuid(),
            },
          ],
        },
      });
    });

    try {
      await page.goto(fixture.url);
      const entry = fixture.entry;
      const group = entry.getByRole("group", {
        name: observation.observation_definition.title,
        exact: true,
      });
      await group
        .getByRole("button", { name: "Result actions 1", exact: true })
        .click();
      await page
        .getByRole("menuitem", { name: "Add Another Result", exact: true })
        .click();
      await group.getByPlaceholder("Result value").nth(1).fill("102");
      await expect.poll(fixture.canLeave).toBe(false);
      await fixture.review
        .getByRole("button", {
          name: `Expand ${report.code.display}`,
          exact: true,
        })
        .click();
      const approve = fixture.review.getByRole("button", {
        name: "Approve Results",
        exact: true,
      });
      await expect(approve).toBeDisabled();
      const catalogRequested = page.waitForRequest(catalogUrl);
      await entry.getByRole("button", { name: "Save Results" }).click();
      await catalogRequested;

      await expect(approve).toBeDisabled();
      // Simulate an independent approval in another session while the
      // observation catalog response is still in flight.
      await fixture.review
        .getByRole("button", {
          name: `Collapse ${report.code.display}`,
          exact: true,
        })
        .click();
      report.status = "final";
      const refresh = page.waitForResponse(fixture.reportUrl);
      await fixture.review
        .getByRole("button", {
          name: `Expand ${report.code.display}`,
          exact: true,
        })
        .click();
      await refresh;
      await expect(
        fixture.review.getByRole("link", { name: "Print Report" }),
      ).toBeVisible();
      const catalogResponse = page.waitForResponse(catalogUrl);
      releaseCatalog();
      await catalogResponse;
      // A save that ignored the approval would be sent as soon as the page
      // handles the catalog response; give it a bounded window to show up.
      const lateSave = await page
        .waitForRequest("**/api/v1/batch_requests/", { timeout: 2_000 })
        .then(
          () => true,
          () => false,
        );
      expect(lateSave).toBe(false);

      await expect(
        entry.getByRole("button", { name: "Save Results" }),
      ).toHaveCount(0);
      await expect(group.getByPlaceholder("Result value")).toHaveCount(1);
      await expect(group.getByPlaceholder("Result value")).toBeDisabled();
      await expect.poll(fixture.canLeave).toBe(true);
      expect(report.status).toBe("final");
      expect(batchRequests).toBe(0);
    } finally {
      releaseCatalog();
    }
  });

  test("requires report content and uses the edited conclusion for approval", async ({
    page,
  }) => {
    const report = createReport();
    const fixture = await mockReviewPage(page, report);
    let releaseFiles = () => {};
    const filesGate = new Promise<void>((resolve) => {
      releaseFiles = resolve;
    });
    await page.route("**/api/v1/files/?*", async (route) => {
      await filesGate;
      await route.fulfill({ json: { count: 0, results: [] } });
    });
    try {
      await page.goto(fixture.url);
      await fixture.review
        .getByRole("button", {
          name: `Expand ${report.code.display}`,
          exact: true,
        })
        .click();
      const approve = fixture.review.getByRole("button", {
        name: "Approve Results",
      });
      await expect(approve).toBeDisabled();
      releaseFiles();
      await expect(approve).toBeDisabled();

      const conclusion = fixture.review.getByRole("textbox", {
        name: "Conclusion",
        exact: true,
      });
      await conclusion.click();
      await fixture.review
        .getByRole("button", { name: "Bulleted list", exact: true })
        .click();
      await expect(conclusion.getByRole("listitem")).toHaveCount(1);
      await expect(approve).toBeDisabled();
      await conclusion.press("Enter");
      await expect(conclusion.getByRole("listitem")).toHaveCount(0);
      await fixture.review
        .getByRole("button", { name: "Check list", exact: true })
        .click();
      await expect(conclusion.getByRole("checkbox")).toHaveCount(1);
      await expect(approve).toBeDisabled();
      await conclusion.press("Enter");
      await expect(conclusion.getByRole("checkbox")).toHaveCount(0);
      await conclusion.fill("Review conclusion without observations");
      await expect(approve).toBeEnabled();
      await conclusion.fill("   ");
      await expect(approve).toBeDisabled();
      await conclusion.fill("");
      await expect(conclusion).toHaveText("");
      await fixture.review
        .getByRole("button", { name: "Bold", exact: true })
        .click();
      await conclusion.pressSequentially("Final clinical conclusion");
      await expect(conclusion.locator("strong")).toHaveText(
        "Final clinical conclusion",
      );
      await conclusion.press("Enter");
      await expect(conclusion.locator("p")).toHaveCount(2);
      await fixture.review
        .getByRole("button", { name: "Bold", exact: true })
        .click();
      await fixture.review
        .getByRole("button", { name: "Bulleted list", exact: true })
        .click();
      await conclusion.pressSequentially("First finding");
      await conclusion.press("Enter");
      await conclusion.pressSequentially("Second finding");
      await expect(conclusion.getByRole("listitem")).toHaveText([
        "First finding",
        "Second finding",
      ]);
      await expect(conclusion.locator("strong")).toHaveText(
        "Final clinical conclusion",
      );
      await approve.click();
      const approvalRequest = page.waitForRequest(
        (request) =>
          request.method() === "PUT" && request.url().includes(report.id),
      );
      await page
        .getByRole("alertdialog", { name: "Confirm", exact: true })
        .getByRole("button", { name: /^Approve(?:\s|$)/ })
        .click();
      const savedReport = (await approvalRequest).postDataJSON();
      expect(savedReport.status).toBe("final");
      expect(savedReport.conclusion).toMatch(
        /\*\*Final clinical conclusion\*\*/,
      );
      expect(savedReport.conclusion).toMatch(
        /[-*] First finding\n[-*] Second finding/,
      );
      await expect(
        fixture.review.locator("strong", {
          hasText: "Final clinical conclusion",
        }),
      ).toBeVisible();
    } finally {
      releaseFiles();
    }
  });

  test("allows text-only approval when the attachment list fails", async ({
    page,
  }) => {
    const report = createReport();
    report.conclusion = "Saved conclusion";
    const fixture = await mockReviewPage(page, report);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ status: 503, json: {} }),
    );

    await test.step("Open Review without a working file list", async () => {
      const failure = page.waitForResponse("**/api/v1/files/?*");
      await page.goto(fixture.url);
      await fixture.review
        .getByRole("button", {
          name: `Expand ${report.code.display}`,
          exact: true,
        })
        .click();
      expect((await failure).status()).toBe(503);
    });

    await test.step("Allow approval without an attachment warning", async () => {
      await expect(
        fixture.review.getByRole("button", { name: "Approve Results" }),
      ).toBeEnabled();
      await expect(
        fixture.review.getByText("A report attachment is missing"),
      ).toHaveCount(0);
    });
  });

  test("retries a failed attachment list before approving an illustrated report", async ({
    page,
  }) => {
    const report = createReport();
    const file = createImageFile(report.id);
    report.conclusion = `![Evidence](care-report-image:${file.id}/100/center)`;
    const fixture = await mockReviewPage(page, report);
    let failFiles = true;
    await page.route("**/api/v1/files/?*", (route) =>
      failFiles
        ? route.fulfill({ status: 503, json: {} })
        : route.fulfill({ json: { count: 1, results: [file] } }),
    );
    await page.route(`**/api/v1/files/${file.id}/`, (route) =>
      route.fulfill({ json: file }),
    );
    const approve = fixture.review.getByRole("button", {
      name: "Approve Results",
      exact: true,
    });
    const retry = fixture.review
      .getByRole("alert")
      .filter({ hasText: "A report attachment is missing" })
      .getByRole("button", { name: "Try Again", exact: true });

    await test.step("Block approval when attachments cannot be checked", async () => {
      await page.goto(fixture.url);
      await fixture.review
        .getByRole("button", {
          name: `Expand ${report.code.display}`,
          exact: true,
        })
        .click();
      await expect(retry).toBeVisible();
      await expect(approve).toBeDisabled();
    });

    await test.step("Recover without leaving the review", async () => {
      failFiles = false;
      await retry.click();
      await expect(retry).toHaveCount(0);
      await expect(approve).toBeEnabled();
    });
  });

  test("locks Results and the report panel while approval is in progress", async ({
    page,
  }) => {
    await mockTestPlugin(page);
    const report = createReport();
    report.conclusion = "Saved conclusion";
    const fixture = await mockReviewPage(page, report);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );
    let releaseApproval = () => {};
    const approvalGate = new Promise<void>((resolve) => {
      releaseApproval = resolve;
    });
    await page.route(fixture.reportUrl, async (route) => {
      if (route.request().method() === "PUT") await approvalGate;
      await route.fallback();
    });
    const conclusion = fixture.entry.getByRole("textbox", {
      name: "Conclusion",
      exact: true,
    });

    try {
      await test.step("Approve a report while Results is also open", async () => {
        await page.goto(fixture.url);
        await expect(conclusion).toBeEditable();
        await fixture.review
          .getByRole("button", {
            name: `Expand ${report.code.display}`,
            exact: true,
          })
          .click();
        await fixture.review
          .getByRole("button", { name: "Approve Results", exact: true })
          .click();
        const pending = page.waitForRequest(
          (request) =>
            request.method() === "PUT" && request.url().includes(report.id),
        );
        await page
          .getByRole("alertdialog", { name: "Confirm", exact: true })
          .getByRole("button", { name: /^Approve(?:\s|$)/ })
          .click();
        await pending;
      });

      await test.step("Prevent new edits and saves until the server responds", async () => {
        await expect(
          fixture.entry.getByRole("button", {
            name: "Save Results",
            exact: true,
          }),
        ).toBeDisabled();
        await expect(conclusion).not.toBeEditable();
        await expect(conclusion).toHaveText(report.conclusion);
        await reportAction(page, report).click();
        const panel = page.getByRole("dialog", {
          name: report.encounter.patient.name,
        });
        await expect(
          panel.getByText(report.conclusion, { exact: true }),
        ).toBeVisible();
        await expect(
          panel.getByRole("textbox", { name: "Report", exact: true }),
        ).toHaveCount(0);
        await expect(
          panel.getByRole("button", { name: "Add observation" }),
        ).toHaveCount(0);
        await page.keyboard.press("Escape");
      });
    } finally {
      releaseApproval();
    }
    await expect(
      fixture.review.getByRole("link", { name: "Print Report" }),
    ).toBeVisible();
  });

  test("ignores archived and incomplete attachments when checking approval readiness", async ({
    page,
  }) => {
    const report = createReport();
    const fixture = await mockReviewPage(page, report);
    const completeFile = createFile(report.id);
    let files = [
      { ...createFile(report.id), is_archived: true },
      { ...createFile(report.id), upload_completed: false },
    ];
    let filesGate = Promise.resolve();
    await page.route("**/api/v1/files/?*", async (route) => {
      await filesGate;
      await route.fulfill({ json: { count: files.length, results: files } });
    });

    await page.goto(fixture.url);
    await fixture.review
      .getByRole("button", {
        name: `Expand ${report.code.display}`,
        exact: true,
      })
      .click();
    const approve = fixture.review.getByRole("button", {
      name: "Approve Results",
    });
    await expect(
      fixture.review
        .getByText(files[0].name + files[0].extension, { exact: true })
        .last(),
    ).toBeVisible();
    await expect(approve).toBeDisabled();

    files = [completeFile];
    await fixture.review
      .getByRole("button", {
        name: `Collapse ${report.code.display}`,
        exact: true,
      })
      .click();
    const fileResponse = page.waitForResponse("**/api/v1/files/?*");
    await fixture.review
      .getByRole("button", {
        name: `Expand ${report.code.display}`,
        exact: true,
      })
      .click();
    await fileResponse;
    await expect(approve).toBeEnabled();

    files = [];
    let releaseFiles = () => {};
    filesGate = new Promise<void>((resolve) => {
      releaseFiles = resolve;
    });
    try {
      await fixture.review
        .getByRole("button", {
          name: `Collapse ${report.code.display}`,
          exact: true,
        })
        .click();
      const pendingFiles = page.waitForRequest("**/api/v1/files/?*");
      await fixture.review
        .getByRole("button", {
          name: `Expand ${report.code.display}`,
          exact: true,
        })
        .click();
      await pendingFiles;
      await expect(approve).toBeDisabled();
      const emptyFiles = page.waitForResponse("**/api/v1/files/?*");
      releaseFiles();
      await emptyFiles;
      await expect(approve).toBeDisabled();
    } finally {
      releaseFiles();
    }
  });

  test("keeps the same report draft in Results and Review across a refetch", async ({
    page,
  }) => {
    const report = createReport();
    report.conclusion = "Saved conclusion";
    const fixture = await mockReviewPage(page, report);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );
    await page.goto(fixture.url);
    await fixture.review
      .getByRole("button", {
        name: `Expand ${report.code.display}`,
        exact: true,
      })
      .click();
    const conclusion = fixture.review.getByRole("textbox", {
      name: "Conclusion",
      exact: true,
    });
    await expect(conclusion).toHaveText("Saved conclusion");
    const entryConclusion = fixture.entry.getByRole("textbox", {
      name: "Conclusion",
      exact: true,
    });
    await expect(
      page.getByRole("textbox", { name: "Conclusion", exact: true }),
    ).toHaveCount(2);
    await expect(entryConclusion).toHaveText("Saved conclusion");
    await conclusion.fill("Unsaved review draft");
    await expect(entryConclusion).toHaveText("Unsaved review draft");
    report.conclusion = "Saved by another reviewer";
    await fixture.review
      .getByRole("button", {
        name: `Collapse ${report.code.display}`,
        exact: true,
      })
      .click();
    const reportResponse = page.waitForResponse(fixture.reportUrl);
    await fixture.review
      .getByRole("button", {
        name: `Expand ${report.code.display}`,
        exact: true,
      })
      .click();
    await reportResponse;
    await expect(conclusion).toHaveText("Unsaved review draft");
    await expect(entryConclusion).toHaveText("Unsaved review draft");
    expect(report.conclusion).toBe("Saved by another reviewer");
  });

  test("keeps mobile formatting within the card and preserves the draft through its menus", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const report = createReport();
    const fixture = await mockReviewPage(page, report);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );
    await page.goto(fixture.url);
    await fixture.review
      .getByRole("button", {
        name: `Expand ${report.code.display}`,
        exact: true,
      })
      .click();
    const conclusion = fixture.review.getByRole("textbox", {
      name: "Conclusion",
      exact: true,
    });
    await conclusion.click();
    await conclusion.pressSequentially("Draft assessment");
    const toolbar = fixture.review.getByRole("toolbar");
    // Text style with lists, formatting, undo, redo and clear.
    const textStyle = toolbar.getByRole("button", { name: /^Text style/ });
    const formatting = toolbar.getByRole("button", {
      name: "Formatting",
      exact: true,
    });
    await expect(textStyle).toBeVisible();
    await expect(toolbar.locator("button:visible")).toHaveCount(5);
    // One row on a typical phone. On the narrowest phones the review card is
    // too narrow for the 44px controls, so they may wrap to a second row, but
    // every control stays visible and nothing overflows the toolbar or page.
    for (const { width, oneRow } of [
      { width: 390, oneRow: true },
      { width: 320, oneRow: false },
    ]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(toolbar.locator("button:visible")).toHaveCount(5);
      const geometry = await toolbar.evaluate((element) => {
        const controls = Array.from(element.querySelectorAll("button")).filter(
          (control) => control.checkVisibility(),
        );
        const centers = controls.map((control) => {
          const rect = control.getBoundingClientRect();
          return rect.top + rect.height / 2;
        });
        return {
          rowHeightDifference: Math.max(...centers) - Math.min(...centers),
          hasHorizontalOverflow: element.scrollWidth > element.clientWidth,
          pageHasHorizontalOverflow:
            document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      if (oneRow) {
        expect(
          geometry.rowHeightDifference,
          `Controls at ${width}px`,
        ).toBeLessThanOrEqual(1);
      }
      expect(geometry.hasHorizontalOverflow, `Toolbar at ${width}px`).toBe(
        false,
      );
      expect(geometry.pageHasHorizontalOverflow, `Page at ${width}px`).toBe(
        false,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });

    await conclusion.press("ControlOrMeta+a");
    await expect(
      toolbar.getByRole("button", { name: "Undo", exact: true }),
    ).toBeEnabled();
    await formatting.click();
    await page
      .getByRole("menuitemcheckbox", { name: "Highlight", exact: true })
      .click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await textStyle.press("Enter");
    await page
      .getByRole("menuitemcheckbox", { name: "Heading 2", exact: true })
      .press("Enter");
    await expect(
      conclusion.getByRole("heading", { name: "Draft assessment", level: 2 }),
    ).toBeVisible();
    await expect(
      conclusion
        .getByRole("heading", { name: "Draft assessment", level: 2 })
        .locator("mark"),
    ).toBeVisible();

    await conclusion.press("ControlOrMeta+a");
    await conclusion.press("ArrowRight");
    await conclusion.press("Enter");
    await conclusion.pressSequentially("Follow-up finding");
    await textStyle.click();
    await page
      .getByRole("menuitemcheckbox", { name: "Bulleted list", exact: true })
      .click();
    await expect(
      toolbar.getByRole("button", { name: "Undo", exact: true }),
    ).toBeEnabled();
    await expect(conclusion.getByRole("listitem")).toHaveText([
      "Follow-up finding",
    ]);
    await expect(
      conclusion.getByRole("heading", { name: "Draft assessment", level: 2 }),
    ).toBeVisible();
    await expect(
      conclusion
        .getByRole("heading", { name: "Draft assessment", level: 2 })
        .locator("mark"),
    ).toBeVisible();
    await expect(
      fixture.review.getByRole("button", { name: "Approve Results" }),
    ).toBeEnabled();
  });

  test("protects referenced images from archive on the final report page", async ({
    page,
  }) => {
    const report = createReport();
    const file = createImageFile(report.id);
    const other = createFile(report.id);
    report.status = "final";
    report.conclusion = `![Evidence](care-report-image:${file.id}/100/center)`;
    await mockReviewPage(page, report);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 2, results: [file, other] } }),
    );
    await page.route(`**/api/v1/files/${file.id}/`, (route) =>
      route.fulfill({ json: file }),
    );
    const actions = (attachment: ReturnType<typeof createFile>) =>
      page
        .locator('[data-slot="card-content"] [data-slot="card"]')
        .filter({ hasText: attachment.name + attachment.extension })
        .getByRole("button", { name: "Actions", exact: true });
    const archive = page.getByRole("menuitem", {
      name: "Archive",
      exact: true,
    });

    await test.step("Allow renaming the image while keeping it available to print", async () => {
      await page.goto(
        `/facility/${getFacilityId()}/patient/${getPatientId()}/diagnostic_reports/${report.id}`,
      );
      await expect(page.getByRole("img", { name: "Evidence" })).toBeVisible();
      await actions(file).click();
      await expect(
        page.getByRole("menuitem", { name: "Rename", exact: true }),
      ).toBeVisible();
      await expect(archive).toHaveCount(0);
      await page.keyboard.press("Escape");
    });

    await test.step("Leave Archive available for unrelated files", async () => {
      await actions(other).click();
      await expect(archive).toBeVisible();
    });
  });

  test("loads final report details only after keyboard expansion and keeps attachments read-only", async ({
    page,
  }) => {
    const report = createReport();
    report.status = "final";
    report.conclusion =
      "## **Clinical interpretation**\n\n<u>Underlined detail</u> and ==Highlighted detail==\n\n- First finding\n- Second finding\n\n- [ ] Follow up\n- [x] Sample reviewed\n\nValues <left> and <medication> remain visible.";
    const fixture = await mockReviewPage(page, report);
    let fileRequests = 0;
    await page.route("**/api/v1/files/?*", (route) => {
      fileRequests += 1;
      return route.fulfill({
        json: { count: 1, results: [createFile(report.id)] },
      });
    });
    await page.goto(fixture.url);
    const toggle = fixture.review.getByRole("button", {
      name: `Expand ${report.code.display}`,
      exact: true,
    });
    await expect(toggle).toBeVisible();
    expect(fixture.reportRequests()).toBe(0);
    expect(fileRequests).toBe(0);
    await toggle.focus();
    await toggle.press("Enter");
    await expect(
      fixture.review.getByRole("link", { name: "Print Report" }),
    ).toBeVisible();
    await expect(
      fixture.review.getByRole("button", { name: "Actions", exact: true }),
    ).toBeVisible();
    expect(fixture.reportRequests()).toBe(1);
    expect(fileRequests).toBe(1);
    await expect(
      fixture.review.locator("strong", { hasText: "Clinical interpretation" }),
    ).toBeVisible();
    await expect(fixture.review.getByRole("listitem")).toHaveText([
      "First finding",
      "Second finding",
      "Follow up",
      "Sample reviewed",
    ]);
    await expect(
      fixture.review.getByRole("heading", {
        name: "Clinical interpretation",
        level: 2,
      }),
    ).toBeVisible();
    await expect(
      fixture.review.locator("u", { hasText: "Underlined detail" }),
    ).toBeVisible();
    await expect(
      fixture.review.locator("mark", { hasText: "Highlighted detail" }),
    ).toBeVisible();
    const checkboxes = fixture.review.getByRole("checkbox");
    await expect(checkboxes).toHaveCount(2);
    await expect(checkboxes.nth(0)).toBeDisabled();
    await expect(checkboxes.nth(0)).not.toBeChecked();
    await expect(checkboxes.nth(1)).toBeDisabled();
    await expect(checkboxes.nth(1)).toBeChecked();
    await expect(
      fixture.review.getByText(
        "Values <left> and <medication> remain visible.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      fixture.review.getByRole("textbox", { name: "Conclusion", exact: true }),
    ).toHaveCount(0);
    await fixture.review
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await expect(
      page.getByRole("menuitem", { name: "Download", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Archive", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("menuitem", { name: "Rename", exact: true }),
    ).toHaveCount(0);
  });
});

test("report authors can pair and separate ordinary report attachments", async ({
  page,
}) => {
  const report = createReport();
  const files = ["First", "Second"].map((name) => ({
    ...createImageFile(report.id),
    name,
  }));
  await page.route("**/api/v1/files/?*", (route) =>
    route.fulfill({ json: { count: 2, results: files } }),
  );
  for (const file of files) {
    await page.route("**/api/v1/files/" + file.id + "/", (route) =>
      route.fulfill({ json: file }),
    );
  }
  const { url, entry } = await mockReviewPage(page, report);
  await page.goto(url);
  const trigger = entry.locator('[data-slot="collapsible-trigger"]').first();
  await expect(trigger).toBeVisible();
  if ((await trigger.getAttribute("aria-expanded")) !== "true")
    await trigger.click();

  await test.step("Insert both images from CARE attachments", async () => {
    for (const [index, file] of files.entries()) {
      await entry
        .getByRole("button", { name: "Insert image", exact: true })
        .click();
      await page.getByRole("button", { name: file.name, exact: true }).click();
      await expect(entry.locator("[data-report-figure]")).toHaveCount(
        index + 1,
      );
    }
  });

  await test.step("Keep captions when pairing and stacking", async () => {
    const captions = files.map((file) => ({
      field: entry
        .locator(`[data-report-figure="${file.id}"]`)
        .getByRole("textbox", { name: "Image caption", exact: true }),
      text: `${file.name} view`,
    }));
    for (const { field, text } of captions) {
      await field.fill(text);
      await field.blur();
    }
    await entry.getByRole("button", { name: "Pair with next" }).click();
    await expect(entry.locator('[data-report-row="2"]')).toHaveCount(1);
    for (const { field, text } of captions)
      await expect(field).toHaveValue(text);
    await entry.getByRole("button", { name: "Stack", exact: true }).click();
    await expect(entry.locator('[data-report-row="2"]')).toHaveCount(0);
    await expect(entry.locator("[data-report-figure]")).toHaveCount(2);
    for (const { field, text } of captions)
      await expect(field).toHaveValue(text);
  });
});

test("keeps Results and Review inline without a plugin action", async ({
  page,
}) => {
  const report = createReport();
  const fixture = await mockReviewPage(page, report);
  await page.route("**/api/v1/plug_config/", (route) =>
    route.fulfill({ json: { configs: [] } }),
  );
  await page.route("**/api/v1/files/?*", (route) =>
    route.fulfill({ json: { count: 0, results: [] } }),
  );
  await page.goto(fixture.url);
  await expect(
    fixture.entry.getByRole("textbox", { name: "Conclusion", exact: true }),
  ).toBeEditable();
  await expect(fixture.review).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open report panel" }),
  ).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a plugin action opens the report sheet and saves a preliminary draft", async ({
  page,
}) => {
  const report = createReport();

  const { panel: dialog, fixture } =
    await test.step("Open the report from the plugin's own action", () =>
      openReportPanel(page, report));

  await test.step("Save the draft and verify it in Results", async () => {
    const text = faker.lorem.sentence();
    const saved = page.waitForRequest(
      (request) =>
        request.method() === "PUT" && request.url().includes(report.id),
    );
    await dialog
      .getByRole("textbox", { name: "Report", exact: true })
      .fill(text);
    expect((await saved).postDataJSON()).toEqual({
      id: report.id,
      category: report.category,
      code: report.code,
      note: report.note,
      conclusion: text,
      status: "preliminary",
    });
    await expect(dialog.getByText("Saved", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(
      fixture.entry.getByRole("textbox", { name: "Conclusion", exact: true }),
    ).toHaveText(text);
  });
});

test("requires a decodable attachment before approving an illustrated report", async ({
  page,
}) => {
  const { fixture, file, retry, approve } =
    await test.step("Open an illustrated report with a BMP mislabeled as PNG", async () => {
      const report = createReport();
      const file = {
        ...createImageFile(report.id),
        // A 1×1 BMP that Chromium can decode but the PDF compiler cannot use.
        read_signed_url:
          "data:image/png;base64,Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAD/AA==",
      };
      await page.evaluate(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
      }, file.read_signed_url);
      report.conclusion = `![Evidence](care-report-image:${file.id}/100/center)`;
      const fixture = await mockReviewPage(page, report);
      await page.route("**/api/v1/files/?*", (route) =>
        route.fulfill({ json: { count: 1, results: [file] } }),
      );
      await page.route("**/api/v1/files/" + file.id + "/", (route) =>
        route.fulfill({ json: file }),
      );
      await page.goto(fixture.url);
      await fixture.review
        .getByRole("button", {
          name: `Expand ${report.code.display}`,
          exact: true,
        })
        .click();
      const approve = fixture.review.getByRole("button", {
        name: "Approve Results",
        exact: true,
      });
      const retry = fixture.review.getByRole("button", {
        name: "Try Again",
        exact: true,
      });
      return { fixture, file, retry, approve };
    });

  await test.step("Reject the BMP and a truncated PNG with a valid signature", async () => {
    await expect(retry).toBeEnabled();
    await expect(approve).toBeDisabled();
    file.read_signed_url = "data:image/png;base64,iVBORw0KGgo=";
    const response = page.waitForResponse(`**/api/v1/files/${file.id}/`);
    await retry.click();
    await response;
    await expect(retry).toBeEnabled();
    await expect(approve).toBeDisabled();
  });

  await test.step("Require a successful retry before approval", async () => {
    file.read_signed_url = imageUrl;
    await retry.click();
    await expect(
      fixture.review.getByRole("img", { name: "Evidence", exact: true }),
    ).toBeVisible();
    await expect(approve).toBeEnabled();
  });
});

/** Choose a report from the panel's report picker by its visible label. */
async function chooseReport(
  page: Page,
  panel: Locator,
  report: ReturnType<typeof createReport>,
) {
  await panel.getByRole("combobox", { name: "Select a report" }).click();
  await page
    .getByRole("option")
    .filter({ hasText: report.code.display })
    .click();
}

function reportAction(page: Page, report: ReturnType<typeof createReport>) {
  return page.getByRole("button", {
    name: "Order action " + report.service_request.id,
    exact: true,
  });
}

async function openReportPanel(
  page: Page,
  report: ReturnType<typeof createReport>,
  options?: ReportOptions,
) {
  await mockTestPlugin(page);
  const fixture = await mockReviewPage(page, report, report, options);
  await page.route("**/api/v1/files/?*", (route) =>
    route.fulfill({ json: { count: 0, results: [] } }),
  );
  await page.goto(fixture.url);
  const open = reportAction(page, report);
  await open.click();
  const panel = page.getByRole("dialog", {
    name: report.encounter.patient.name,
  });
  const editor = panel.getByRole("textbox", { name: "Report", exact: true });
  await expect(panel).toBeVisible();
  return { fixture, panel, editor, canLeave: fixture.canLeave, open };
}

test("requires ordered results before saving a conclusion in the panel", async ({
  page,
}) => {
  await page.clock.install();
  const report = createReport();
  const { panel, editor, canLeave } = await openReportPanel(page, report, {
    requiresResults: true,
  });
  const error = panel.getByText("Cannot add conclusion without results");

  await test.step("Block both Save draft and autosave", async () => {
    await editor.fill(faker.lorem.sentence());
    await expect(error).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Save draft" }),
    ).toBeDisabled();
    await page.clock.runFor(2_000);
    await expect.poll(canLeave).toBe(false);
    expect(report.conclusion).toBe("");
  });

  await test.step("Allow the conclusion and result to be saved together", async () => {
    await panel.getByPlaceholder("Result value").fill("101");
    await expect(error).toBeHidden();
    await expect(
      panel.getByRole("button", { name: "Save Results" }),
    ).toBeEnabled();
  });
});

test("leaving the order without saving discards the inline panel edit", async ({
  page,
}) => {
  const now = new Date();
  await page.clock.install({ time: now });
  await mockTestPlugin(page);
  const report = createReport();
  const fixture = await mockReviewPage(page, report);
  await page.route("**/api/v1/files/?*", (route) =>
    route.fulfill({ json: { count: 0, results: [] } }),
  );
  const editor = page.getByRole("textbox", { name: "Report", exact: true });

  await test.step("Edit the inline report before the autosave timer fires", async () => {
    await page.goto(`${fixture.url}?inlineReport=true`);
    await expect(editor).toBeEditable();
    await page.clock.pauseAt(new Date(now.getTime() + 60_000));
    await editor.fill(faker.lorem.sentence());
    await expect(
      page.getByRole("button", { name: "Save draft" }),
    ).toBeEnabled();
    await expect.poll(fixture.canLeave).toBe(false);
  });

  await test.step("Confirm discard and check the persisted text after navigation", async () => {
    let prompt = "";
    page.once("dialog", (dialog) => {
      prompt = dialog.message();
      void dialog.accept();
    });
    await page.getByRole("link", { name: "View Encounter" }).press("Enter");
    await expect(page).toHaveURL(/\/updates$/);
    expect(prompt).toBe("You have unsaved changes. Leave without saving?");
    await expect(editor).toHaveCount(0);
    await page.clock.runFor(2_000);
    expect(report.conclusion).toBe("");
  });
});

test("keeps preview and save available while refreshing cached files", async ({
  page,
}) => {
  const report = createReport();
  const { panel, open, editor } = await openReportPanel(page, report);
  const preview = panel.getByRole("button", { name: "Preview", exact: true });
  await expect(preview).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  const filesUrl = "**/api/v1/files/?*";
  let releaseFiles = () => {};
  const held = new Promise<void>((resolve) => {
    releaseFiles = resolve;
  });
  await page.route(filesUrl, async (route) => {
    await held;
    await route.fallback();
  });
  try {
    await test.step("Reopen the panel and hold the background file request", async () => {
      const refreshing = page.waitForRequest(filesUrl);
      await open.click();
      await refreshing;
      await expect(preview).toBeEnabled();
    });

    await test.step("Close with unsaved text before the refresh returns", async () => {
      const text = faker.lorem.sentence();
      await editor.fill(text);
      await expect(
        panel.getByRole("button", { name: "Save draft" }),
      ).toBeEnabled();
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect.poll(() => report.conclusion).toBe(text);
    });
  } finally {
    releaseFiles();
  }
});

test("a finalized order summary prevents editing cached preliminary details", async ({
  page,
}) => {
  await mockTestPlugin(page);
  const report = createReport();
  const fixture = await mockReviewPage(page, report, {
    ...report,
    status: "final",
  });
  await page.route("**/api/v1/files/?*", (route) =>
    route.fulfill({ json: { count: 0, results: [] } }),
  );
  await page.goto(fixture.url);
  await reportAction(page, report).click();
  const panel = page.getByRole("dialog", {
    name: report.encounter.patient.name,
  });
  await expect(panel.getByText("Read only", { exact: true })).toBeVisible();
  await expect(
    panel.getByRole("textbox", { name: "Report", exact: true }),
  ).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Save draft" })).toHaveCount(
    0,
  );
});

test("preview takes keyboard focus and returns it to the panel", async ({
  page,
}) => {
  const { panel } = await openReportPanel(page, createReport());
  const trigger = panel.getByRole("button", { name: "Preview", exact: true });
  await trigger.click();
  const preview = page.getByRole("dialog", { name: "Preview", exact: true });
  await expect(
    preview.getByRole("button", { name: "Back to report" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await expect(trigger).toBeFocused();
});

for (const { title, editOnReturn, expectedWrites } of [
  {
    title: "saves newer panel text after switching reports",
    editOnReturn: null,
    expectedWrites: ["First edit", "Latest edit"],
  },
  {
    title:
      "drops queued panel text when returning to the in-flight edit after switching reports",
    editOnReturn: "First edit",
    expectedWrites: ["First edit"],
  },
  {
    title:
      "saves an undo to the original text while a previous save is pending",
    editOnReturn: "Original",
    expectedWrites: ["First edit", "Original"],
  },
  {
    title: "queues only the newest panel text after switching reports twice",
    editOnReturn: "Replacement edit",
    expectedWrites: ["First edit", "Replacement edit"],
  },
]) {
  test(title, async ({ page }) => {
    const report = createReport();
    report.conclusion = "Original";
    const second = {
      ...createReport(),
      encounter: report.encounter,
      service_request: report.service_request,
    };
    const { editor, panel, fixture, canLeave } = await openReportPanel(
      page,
      report,
      { otherReports: [second] },
    );
    let finish = () => {};
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const writes: { conclusion: string }[] = [];
    await page.route(fixture.reportUrl, async (route) => {
      if (route.request().method() !== "PUT") return route.fallback();
      const payload = route.request().postDataJSON();
      writes.push(payload);
      if (writes.length === 1) await pending;
      report.conclusion = payload.conclusion;
      await route.fulfill({ json: report });
    });

    try {
      await test.step("Leave the first report with a newer edit while its save is in flight", async () => {
        await chooseReport(page, panel, report);
        await expect(editor).toHaveText("Original");
        await editor.fill("First edit");
        await panel.getByRole("button", { name: "Save draft" }).click();
        await expect.poll(() => writes.length).toBe(1);
        await editor.fill("Latest edit");
        await chooseReport(page, panel, second);
        await expect(editor).toHaveText("");
        await expect.poll(canLeave).toBe(false);
        expect(writes).toHaveLength(1);
      });

      if (editOnReturn) {
        await test.step("Revise the queued text before the first save responds", async () => {
          await chooseReport(page, panel, report);
          await expect(editor).toHaveText("Latest edit");
          await editor.fill(editOnReturn);
          await expect(editor).toHaveText(editOnReturn);
          if (editOnReturn !== "First edit") {
            await chooseReport(page, panel, second);
            await expect(editor).toHaveText("");
          }
          expect(writes).toHaveLength(1);
          await expect.poll(canLeave).toBe(false);
        });
      }

      await test.step("Acknowledge only the latest draft and release the navigation guard", async () => {
        const expectedText = editOnReturn ?? "Latest edit";
        finish();
        await expect.poll(() => report.conclusion).toBe(expectedText);
        await expect.poll(canLeave).toBe(true);
        if (editOnReturn !== "First edit") {
          await expect(editor).toHaveText("");
          await chooseReport(page, panel, report);
        }
        await expect(editor).toHaveText(expectedText);
        await expect(panel.getByText("Saved", { exact: true })).toBeVisible();
        expect(writes).toEqual(
          expectedWrites.map((conclusion) =>
            expect.objectContaining({ id: report.id, conclusion }),
          ),
        );
      });
    } finally {
      finish();
    }
  });
}

test("reverting report text removes the unsaved navigation warning", async ({
  page,
}) => {
  const { panel, editor, canLeave } =
    await test.step("Open the saved conclusion", async () => {
      const report = createReport();
      report.conclusion = "Saved text";
      const workspace = await openReportPanel(page, report);
      await expect(workspace.editor).toHaveText(report.conclusion);
      return workspace;
    });

  await test.step("Revert the edit and verify the navigation guard is released", async () => {
    await editor.fill("Temporary note");
    await expect(
      panel.getByText("Unsaved changes", { exact: true }),
    ).toBeVisible();
    await expect.poll(canLeave).toBe(false);
    await editor.fill("Saved text");
    await expect(panel.getByText("Saved", { exact: true })).toBeVisible();
    await expect.poll(canLeave).toBe(true);
    await expect(
      panel.getByRole("button", { name: "Save draft" }),
    ).toBeDisabled();
  });
});

for (const action of ["close", "switch"] as const) {
  test(`saves pending text on report panel ${action}`, async ({ page }) => {
    const now = new Date();
    await page.clock.install({ time: now });
    const report = createReport();
    const second = {
      ...createReport(),
      encounter: report.encounter,
      service_request: report.service_request,
    };

    const { panel, editor, canLeave } =
      await test.step("Choose a preliminary report", async () => {
        const workspace = await openReportPanel(page, report, {
          otherReports: action === "switch" ? [second] : [],
        });
        if (action === "switch") {
          await workspace.panel
            .getByRole("combobox", { name: "Select a report" })
            .click();
          await expect(page.getByRole("option")).toHaveCount(2);
          for (const option of await page.getByRole("option").all())
            await expect(option).toContainText("Preliminary");
          await page
            .getByRole("option")
            .filter({ hasText: report.code.display })
            .click();
        }
        await expect(
          workspace.panel.getByText("Preliminary", { exact: true }),
        ).toBeVisible();
        await expect(
          workspace.panel.getByRole("button", { name: "Preview", exact: true }),
        ).toBeEnabled();
        return workspace;
      });

    await test.step("Leave the editor before the debounce and check the outgoing report", async () => {
      const text = faker.lorem.sentence();
      await page.clock.pauseAt(new Date(now.getTime() + 60_000));
      await editor.fill(text);
      // Step the select animation without letting the autosave timer fire.
      if (action === "switch") {
        await panel
          .getByRole("combobox", { name: "Select a report" })
          .press("Enter");
        await page.clock.runFor(200);
        await page
          .getByRole("option")
          .filter({ hasText: second.code.display })
          .press("Enter");
      } else {
        await page.keyboard.press("Escape");
      }
      await page.clock.runFor(350);
      if (action === "switch") await expect(editor).toHaveText("");
      else await expect(panel).toBeHidden();
      await expect.poll(() => report.conclusion).toBe(text);
      await expect.poll(canLeave).toBe(true);
    });
  });
}

test("keeps optional observations local until Save Results", async ({
  page,
}) => {
  const report = createReport();
  const definition = {
    ...createObservation().observation_definition,
    slug: faker.string.uuid(),
  };
  const text = faker.lorem.sentence();
  const batchUrl = "**/api/v1/batch_requests/";
  let batches = 0;
  let releaseBatch = () => {};
  const pendingBatch = new Promise<void>((resolve) => {
    releaseBatch = resolve;
  });

  const { panel, editor, open, canLeave } =
    await test.step("Add an observation without an ordered definition", async () => {
      await page.route("**/api/v1/observation_definition/?*", (route) =>
        route.fulfill({ json: { count: 1, results: [definition] } }),
      );
      await page.route(batchUrl, async (route) => {
        batches++;
        await pendingBatch;
        report.conclusion = text;
        return route.fulfill({
          json: {
            results: [
              {
                reference_id: "upsert-observations",
                status_code: 200,
                data: {},
              },
              {
                reference_id: "update-report",
                status_code: 200,
                data: { ...report, conclusion: text },
              },
            ],
          },
        });
      });
      const workspace = await openReportPanel(page, report);
      await workspace.panel
        .getByRole("button", { name: "Add observation" })
        .click();
      await page.getByRole("option", { name: definition.title }).click();
      await workspace.panel.getByPlaceholder("Result value").fill("101");
      await workspace.editor.fill(text);
      return workspace;
    });

  await test.step("Reopen the unsaved results and explicitly submit the batch", async () => {
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await open.click();
    await expect(editor).toHaveText(text);
    await expect(panel.getByPlaceholder("Result value")).toHaveValue("101");
    expect(report.conclusion).toBe("");
    expect(batches).toBe(0);
    const saved = page.waitForRequest(batchUrl);
    await panel.getByRole("button", { name: "Save Results" }).click();
    expect((await saved).postDataJSON().requests).toMatchObject([
      {
        reference_id: "upsert-observations",
        body: {
          observations: [
            {
              observation_definition: definition.slug,
              observation: { value: { value: "101" } },
            },
          ],
        },
      },
      { reference_id: "update-report", body: { conclusion: text } },
    ]);
    try {
      await expect(editor).not.toBeEditable();
      await expect.poll(canLeave).toBe(false);
    } finally {
      releaseBatch();
    }
    await expect(editor).toBeEditable();
    await expect.poll(canLeave).toBe(true);
    await expect(editor).toHaveText(text);
    expect(batches).toBe(1);
  });
});

test("releases an undo during a failed save only after the server confirms the text", async ({
  page,
}) => {
  const report = createReport();
  report.conclusion = "Saved text";
  const { editor, panel, canLeave, fixture } = await openReportPanel(
    page,
    report,
  );
  let finishWrite = () => {};
  let finishRead = () => {};
  const write = new Promise<void>((resolve) => {
    finishWrite = resolve;
  });
  const read = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  await expect(editor).toHaveText(report.conclusion);
  await page.route(fixture.reportUrl, async (route) => {
    if (route.request().method() === "PUT") {
      await write;
      return route.fulfill({ status: 409, json: {} });
    }
    await read;
    return route.fulfill({ json: report });
  });
  try {
    await test.step("Undo while the write is pending", async () => {
      await editor.fill(faker.lorem.sentence());
      const sent = page.waitForRequest(fixture.reportUrl);
      await panel.getByRole("button", { name: "Save draft" }).click();
      await sent;
      await editor.fill(report.conclusion);
      await expect.poll(canLeave).toBe(false);
    });

    await test.step("Keep the guard until the failed save is reconciled", async () => {
      const refresh = page.waitForRequest(fixture.reportUrl);
      finishWrite();
      await refresh;
      await expect.poll(canLeave).toBe(false);
      finishRead();
      await expect.poll(canLeave).toBe(true);
      await expect(editor).toHaveText(report.conclusion);
    });
  } finally {
    finishWrite();
    finishRead();
  }
});

test("retries the panel attachment list", async ({ page }) => {
  await mockTestPlugin(page);
  const report = createReport();
  report.conclusion = "Saved conclusion";
  const fixture = await mockReviewPage(page, report);
  let failFiles = true;
  let releaseFiles = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseFiles = resolve;
  });
  await page.route("**/api/v1/files/?*", async (route) => {
    if (failFiles) return route.fulfill({ status: 503, json: {} });
    await gate;
    await route.fulfill({ json: { count: 0, results: [] } });
  });
  const panel = page.getByRole("dialog", {
    name: report.encounter.patient.name,
  });
  const preview = panel.getByRole("button", { name: "Preview", exact: true });
  const save = panel.getByRole("button", { name: "Save draft", exact: true });
  const editor = panel.getByRole("textbox", { name: "Report", exact: true });
  const retry = panel.getByRole("button", { name: "Try Again", exact: true });
  const text = faker.lorem.sentence();

  await test.step("Allow editing but block preview and saving on a failed check", async () => {
    await page.goto(fixture.url);
    await reportAction(page, report).click();
    await expect(retry).toBeVisible();
    await expect(preview).toBeDisabled();
    await editor.fill(text);
    await expect(save).toBeDisabled();
  });

  try {
    await test.step("Keep the draft while the attachment check retries", async () => {
      failFiles = false;
      await retry.click();
      await expect(
        panel.getByRole("status").filter({ hasText: "Loading..." }),
      ).toBeVisible();
      await expect(retry).toHaveCount(0);
      await expect(save).toBeDisabled();
      await expect(editor).toHaveText(text);
    });
  } finally {
    releaseFiles();
  }

  await test.step("Save the retained text and restore preview without reopening", async () => {
    await expect.poll(() => report.conclusion).toBe(text);
    await expect(preview).toBeEnabled();
    await expect(editor).toHaveText(text);
  });
});
