import { faker } from "@faker-js/faker";
import { jsPDF } from "jspdf";
import { readPrintedPages, readPrintedText } from "tests/helper/printPdf";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";
import { expect, Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

const LOAD_ERROR =
  "Unable to load all reports and attachments. Please reload the page and try again.";

function createIdentifier(autoMaintained = false, use = "official") {
  return {
    config: {
      id: faker.string.uuid(),
      config: {
        display: `Patient ID ${faker.string.alphanumeric(8)}`,
        use,
        auto_maintained: autoMaintained,
      },
    },
    value: faker.string.alphanumeric(12),
  };
}

function createReport(
  patientId: string,
  serviceRequestId: string,
  identifiers: {
    instance_identifiers?: ReturnType<typeof createIdentifier>[];
    facility_identifiers?: ReturnType<typeof createIdentifier>[];
  } = {},
) {
  return {
    id: faker.string.uuid(),
    status: "final",
    code: { system: "test", code: "panel", display: faker.word.words(3) },
    category: { system: "test", code: "lab", display: "Laboratory" },
    encounter: {
      patient: {
        id: patientId,
        name: faker.person.fullName(),
        gender: "male",
        date_of_birth: "1990-01-01",
        instance_identifiers: identifiers.instance_identifiers ?? [],
        facility_identifiers: identifiers.facility_identifiers ?? [],
      },
    },
    service_request: { id: serviceRequestId, title: faker.word.words(3) },
    observations: [],
    conclusion: "",
    created_date: new Date().toISOString(),
  };
}

async function mockReport(
  page: Page,
  patientId: string,
  report: ReturnType<typeof createReport>,
) {
  await page.route(
    `**/api/v1/patient/${patientId}/diagnostic_report/${report.id}/`,
    (route) => route.fulfill({ json: report }),
  );
}

/**
 * The reports whose attachment list the page has loaded. Start it before the
 * navigation that loads them, so no response is missed.
 */
function trackAttachmentLists(page: Page): Set<string> {
  const loaded = new Set<string>();
  page.on("response", (response) => {
    const url = new URL(response.url());
    const reportId = url.searchParams.get("associating_id");
    if (url.pathname === "/api/v1/files/" && reportId) loaded.add(reportId);
  });
  return loaded;
}

/**
 * Waits for the print preview's PDF in its two steps: the reports and their
 * attachment lists load, then the PDF is built from them (Print turns on).
 * On a busy runner the two together can take longer than one wait allows.
 */
async function expectPrintReady(
  page: Page,
  attachmentLists: Set<string>,
  reportIds: string[],
) {
  await expect
    .poll(() => reportIds.every((id) => attachmentLists.has(id)))
    .toBe(true);
  await expect(page.getByRole("button", { name: /^print/i })).toBeEnabled();
}

test.describe("Diagnostic report printing", () => {
  let patientId: string;
  let serviceRequestId: string;
  let printUrl: string;

  test.beforeEach(() => {
    patientId = getPatientId();
    serviceRequestId = faker.string.uuid();
    printUrl = `/facility/${getFacilityId()}/patient/${patientId}/service_request/${serviceRequestId}/diagnostic_reports/print`;
  });

  test("does not offer a blank printout when there are no final reports", async ({
    page,
  }) => {
    await page.route(
      `**/api/v1/patient/${patientId}/diagnostic_report/?*`,
      (route) => route.fulfill({ json: { count: 0, results: [] } }),
    );

    await page.goto(printUrl);

    await expect(page.getByText("No Diagnostic Reports Found")).toBeVisible();
    await expect(page.getByRole("button", { name: /^print/i })).toHaveCount(0);
  });

  test("does not silently omit a report that fails to load", async ({
    page,
  }) => {
    const firstReport = createReport(patientId, serviceRequestId);
    const secondReport = createReport(patientId, serviceRequestId);
    await page.route(
      `**/api/v1/patient/${patientId}/diagnostic_report/?*`,
      (route) =>
        route.fulfill({
          json: { count: 2, results: [firstReport, secondReport] },
        }),
    );
    await mockReport(page, patientId, firstReport);
    await page.route(
      `**/api/v1/patient/${patientId}/diagnostic_report/${secondReport.id}/`,
      (route) => route.fulfill({ status: 503, json: {} }),
    );
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );

    await page.goto(printUrl);

    await expect(
      page.getByRole("alert").filter({ hasText: LOAD_ERROR }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^print/i })).toHaveCount(0);
  });

  test("prints only final reports belonging to the requested service request", async ({
    page,
  }) => {
    const instanceIdentifier = createIdentifier();
    const facilityIdentifier = createIdentifier();
    const automaticInstanceIdentifier = createIdentifier(true);
    const automaticFacilityIdentifier = createIdentifier(true);
    const secondaryIdentifier = createIdentifier(false, "secondary");
    const report = createReport(patientId, serviceRequestId, {
      instance_identifiers: [
        instanceIdentifier,
        automaticInstanceIdentifier,
        secondaryIdentifier,
      ],
      facility_identifiers: [facilityIdentifier, automaticFacilityIdentifier],
    });
    report.conclusion =
      "## **Clinical interpretation**\n\n<u>Underlined detail</u> and ==Highlighted detail==\n\n- First finding\n- Second finding\n\n- [ ] Follow up\n- [x] Sample reviewed\n\nValues <left> and <medication> remain visible.";
    const anotherRequestReport = createReport(patientId, faker.string.uuid());
    const preliminaryReport = {
      ...createReport(patientId, serviceRequestId),
      status: "preliminary",
    };
    await page.route(
      `**/api/v1/patient/${patientId}/diagnostic_report/?*`,
      (route) =>
        route.fulfill({
          json: {
            count: 3,
            results: [report, anotherRequestReport, preliminaryReport],
          },
        }),
    );
    await mockReport(page, patientId, report);
    await mockReport(page, patientId, anotherRequestReport);
    await mockReport(page, patientId, preliminaryReport);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );

    const attachmentLists = trackAttachmentLists(page);
    await page.goto(printUrl);

    await expectPrintReady(page, attachmentLists, [report.id]);
    await expect(page.locator(".react-pdf__Page__canvas")).toHaveCount(1);
    const text = await readPrintedText(page);
    expect(text).toContain(report.code.display);
    expect(text).not.toContain(anotherRequestReport.code.display);
    expect(text).not.toContain(preliminaryReport.code.display);
    for (const identifier of [instanceIdentifier, facilityIdentifier]) {
      expect(text).toContain(identifier.config.config.display);
      expect(text).toContain(identifier.value);
    }
    for (const identifier of [
      automaticInstanceIdentifier,
      automaticFacilityIdentifier,
      secondaryIdentifier,
    ]) {
      expect(text).not.toContain(identifier.config.config.display);
      expect(text).not.toContain(identifier.value);
    }
    for (const line of [
      "Clinical interpretation",
      "First finding",
      "Second finding",
      "Follow up",
      "Sample reviewed",
      "Values <left> and <medication> remain visible.",
    ]) {
      expect(text).toContain(line);
    }
  });

  test("prints who prepared a report, and no such row when nobody is recorded", async ({
    page,
  }) => {
    const preparer = {
      id: faker.string.uuid(),
      username: faker.internet.username(),
      first_name: faker.person.firstName(),
      last_name: faker.person.lastName(),
    };
    const report = {
      ...createReport(patientId, serviceRequestId),
      created_by: preparer,
    };
    const unattributedRequestId = faker.string.uuid();
    const unattributedReport = createReport(patientId, unattributedRequestId);
    await page.route(
      `**/api/v1/patient/${patientId}/diagnostic_report/?*`,
      (route) =>
        route.fulfill({
          json: { count: 2, results: [report, unattributedReport] },
        }),
    );
    await mockReport(page, patientId, report);
    await mockReport(page, patientId, unattributedReport);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ json: { count: 0, results: [] } }),
    );
    const attachmentLists = trackAttachmentLists(page);

    await test.step("The report names the user who created it", async () => {
      await page.goto(printUrl);
      await expectPrintReady(page, attachmentLists, [report.id]);
      const text = await readPrintedText(page);
      expect(text).toContain(report.code.display);
      expect(text).toContain("Prepared by");
      expect(text).toContain(`${preparer.first_name} ${preparer.last_name}`);
    });

    await test.step("A report with no recorded creator has no Prepared by row", async () => {
      await page.goto(
        printUrl.replace(serviceRequestId, unattributedRequestId),
      );
      await expectPrintReady(page, attachmentLists, [unattributedReport.id]);
      const text = await readPrintedText(page);
      expect(text).toContain(unattributedReport.code.display);
      expect(text).not.toContain("Prepared by");
    });
  });

  test("prints the reports ticked in the encounter's reports tab", async ({
    page,
  }) => {
    const reports = [1, 2, 3].map(() =>
      createReport(patientId, faker.string.uuid()),
    );
    const [first, skipped, last] = reports;
    last.status = "preliminary";
    await page.route(
      `**/api/v1/patient/${patientId}/diagnostic_report/?*`,
      (route) =>
        route.fulfill({ json: { count: reports.length, results: reports } }),
    );
    for (const report of reports) {
      await mockReport(page, patientId, report);
    }
    const fileId = faker.string.uuid();
    const scanUrl = `/print-test-${fileId}.pdf`;
    const scan = new jsPDF();
    scan.text("Attached scan", 20, 20);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({
        json:
          new URL(route.request().url()).searchParams.get("associating_id") ===
          first.id
            ? {
                count: 1,
                results: [
                  {
                    id: fileId,
                    name: "scan",
                    extension: "pdf",
                    is_archived: false,
                    upload_completed: true,
                    created_date: new Date().toISOString(),
                    uploaded_by: {
                      username: "lab",
                      first_name: "Lab",
                      last_name: "",
                    },
                  },
                ],
              }
            : { count: 0, results: [] },
      }),
    );
    await page.route(`**/api/v1/files/${fileId}/?*`, (route) =>
      route.fulfill({ json: { id: fileId, read_signed_url: scanUrl } }),
    );
    await page.route(`**${scanUrl}`, (route) =>
      route.fulfill({
        contentType: "application/pdf",
        body: Buffer.from(scan.output("arraybuffer")),
      }),
    );

    await page.goto(
      `/facility/${getFacilityId()}/patient/${patientId}/encounter/${getEncounterId()}/diagnostic_reports`,
    );
    // Ticked out of order; printed in list order
    for (const report of [last, first]) {
      await page
        .getByRole("checkbox", { name: report.service_request.title })
        .click();
    }
    const attachmentLists = trackAttachmentLists(page);
    await page.getByRole("button", { name: "Print Selected" }).click();

    await expect(page).toHaveURL(
      new RegExp(`/diagnostic_reports/${first.id},${last.id}/print$`),
    );
    await expectPrintReady(page, attachmentLists, [first.id, last.id]);
    const pages = await readPrintedPages(page);
    const text = pages.join(" ");
    expect(text).toContain(first.code.display);
    expect(text).toContain(last.code.display);
    expect(text.indexOf(first.code.display)).toBeLessThan(
      text.indexOf(last.code.display),
    );
    expect(text).not.toContain(skipped.code.display);
    // Mixed requests get the generic heading
    expect(text.toLowerCase()).toContain("diagnostic reports");
    expect(text).toContain("Preliminary");
    // Last page is the scan, captioned with its report
    const scanPage = pages.at(-1);
    expect(pages.length).toBeGreaterThan(1);
    expect(scanPage).toContain(first.code.display);
    expect(scanPage).not.toContain(last.code.display);
  });

  test("does not print a single report when its attachment list fails", async ({
    page,
  }) => {
    const report = createReport(patientId, serviceRequestId);
    await mockReport(page, patientId, report);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({ status: 503, json: {} }),
    );

    await page.goto(
      `/facility/${getFacilityId()}/patient/${patientId}/diagnostic_reports/${report.id}/print`,
    );

    await expect(
      page.getByRole("alert").filter({ hasText: LOAD_ERROR }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^print/i })).toHaveCount(0);
  });

  test("waits for all PDF pages before enabling print", async ({ page }) => {
    const report = createReport(patientId, serviceRequestId);
    const fileId = faker.string.uuid();
    const pdfUrl = `/print-test-${fileId}.pdf`;
    const pdf = new jsPDF();
    pdf.text("First diagnostic report page", 20, 20);
    pdf.addPage();
    pdf.text("Second diagnostic report page", 20, 20);

    await page.route(
      `**/api/v1/patient/${patientId}/diagnostic_report/?*`,
      (route) => route.fulfill({ json: { count: 1, results: [report] } }),
    );
    await mockReport(page, patientId, report);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({
        json: {
          count: 1,
          results: [
            {
              id: fileId,
              extension: "pdf",
              is_archived: false,
              upload_completed: true,
            },
          ],
        },
      }),
    );
    await page.route(`**/api/v1/files/${fileId}/?*`, (route) =>
      route.fulfill({ json: { id: fileId, read_signed_url: pdfUrl } }),
    );

    let releasePdf = () => {};
    const pdfGate = new Promise<void>((resolve) => {
      releasePdf = resolve;
    });
    await page.route(`**${pdfUrl}`, async (route) => {
      await pdfGate;
      await route.fulfill({
        contentType: "application/pdf",
        body: Buffer.from(pdf.output("arraybuffer")),
      });
    });

    try {
      const pdfRequest = page.waitForRequest(`**${pdfUrl}`, { timeout: 15000 });
      await page.goto(printUrl, { waitUntil: "domcontentloaded" });
      await pdfRequest;

      const printButton = page.getByRole("button", { name: /^print/i });
      await expect(printButton).toBeDisabled();

      releasePdf();
      await expect(page.locator(".react-pdf__Page__canvas")).toHaveCount(3);
      await expect(printButton).toBeEnabled();
      for (const canvas of await page
        .locator(".react-pdf__Page__canvas")
        .all()) {
        await expect(canvas).toBeVisible();
      }
    } finally {
      releasePdf();
    }
  });

  test("shows the report but blocks printing when one attachment fails", async ({
    page,
  }) => {
    const report = createReport(patientId, serviceRequestId);
    const pdfFileId = faker.string.uuid();
    const brokenFileId = faker.string.uuid();
    const brokenFileName = `broken-scan-${faker.string.alphanumeric(6)}`;
    const pdfUrl = `/print-test-${pdfFileId}.pdf`;
    const brokenUrl = `/print-test-${brokenFileId}.png`;
    const pdf = new jsPDF();
    pdf.text("Attached diagnostic report page", 20, 20);

    await page.route(
      `**/api/v1/patient/${patientId}/diagnostic_report/?*`,
      (route) => route.fulfill({ json: { count: 1, results: [report] } }),
    );
    await mockReport(page, patientId, report);
    await page.route("**/api/v1/files/?*", (route) =>
      route.fulfill({
        json: {
          count: 2,
          results: [
            {
              id: pdfFileId,
              name: "lab-result",
              extension: "pdf",
              is_archived: false,
              upload_completed: true,
            },
            {
              id: brokenFileId,
              name: brokenFileName,
              extension: "png",
              is_archived: false,
              upload_completed: true,
            },
          ],
        },
      }),
    );
    for (const [fileId, url] of [
      [pdfFileId, pdfUrl],
      [brokenFileId, brokenUrl],
    ]) {
      await page.route(`**/api/v1/files/${fileId}/?*`, (route) =>
        route.fulfill({ json: { id: fileId, read_signed_url: url } }),
      );
    }
    await page.route(`**${pdfUrl}`, (route) =>
      route.fulfill({
        contentType: "application/pdf",
        body: Buffer.from(pdf.output("arraybuffer")),
      }),
    );
    await page.route(`**${brokenUrl}`, (route) =>
      route.fulfill({ status: 404, body: "" }),
    );

    await page.goto(printUrl);

    const alert = page.getByRole("alert").filter({ hasText: LOAD_ERROR });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(brokenFileName);
    // The report page and the attachment that did load are still shown.
    await expect(page.locator(".react-pdf__Page__canvas")).toHaveCount(2);
    expect(await readPrintedText(page)).toContain(report.code.display);
    await expect(page.getByRole("button", { name: /^print/i })).toBeDisabled();
  });
});
