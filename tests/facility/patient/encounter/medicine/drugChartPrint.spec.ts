import { apiRequest } from "tests/helper/api";
import { administerViaApi, prescribeViaApi } from "tests/helper/medication";
import {
  printCalls,
  readPrintedText,
  stubWindowPrint,
} from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Page, test } from "tests/test";

import {
  atTime,
  chartNow,
  installChartClock,
  MEDICINES,
  openAdministrationChart,
  setOrderStatusViaApi,
  timeValue,
} from "./administrationHelpers";

test.use({ storageState: "tests/.auth/user.json" });

const THREE_DAYS = { bounds_duration: { value: "3", unit: "d" } };

/** "03 Dec 2026", as the drug chart prints a date. */
function printedDate(date: Date) {
  return date
    .toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    })
    .replace("Sept", "Sep");
}

test.describe("Print the drug chart", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;
  // The browser's clock: 14:30 today. The encounter started yesterday at 08:00,
  // so the chart has two days.
  let now: Date;

  test.beforeEach(async () => {
    now = chartNow();
    facilityId = getFacilityId();
    ({ patientId, encounterId } = await createQuestionnaireEncounter(
      facilityId,
      { start: atTime(now, 8, 0, -1) },
    ));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
  });

  function order(
    medication: (typeof MEDICINES)[keyof typeof MEDICINES],
    options: Partial<Parameters<typeof prescribeViaApi>[0]> = {},
  ) {
    return prescribeViaApi({
      patientId,
      encounterId,
      medication,
      authoredOn: atTime(now, 10, 0, -1).toISOString(),
      bounds: THREE_DAYS,
      ...options,
    });
  }

  async function dose(
    requestId: string,
    at: Date,
    status: Parameters<typeof administerViaApi>[0]["status"] = "completed",
  ) {
    await administerViaApi({
      patientId,
      encounterId,
      requestId,
      status,
      start: at.toISOString(),
    });
  }

  /**
   * The printed text, or "" while the preview builds a new PDF after an
   * option changes (its iframe is gone until then).
   */
  async function currentPdfText(page: Page) {
    return readPrintedText(page).catch(() => "");
  }

  /** Opens the drug chart from the Administration sub-tab and waits for the PDF. */
  async function openDrugChart(page: Page) {
    await stubWindowPrint(page);
    await installChartClock(page, now);
    await openAdministrationChart(page, encounterUrl);
    await page.getByRole("link", { name: "View Drug Chart" }).click();
    await expect(page).toHaveURL(
      new RegExp(
        `/encounter/${encounterId}/type/medication/administrations/print$`,
      ),
    );
    await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
  }

  test("lists regular and PRN medicines and marks only the completed doses", async ({
    page,
  }) => {
    const senna = await order(MEDICINES.senna, { frequency: "BID" });
    const zinc = await order(MEDICINES.zinc, { asNeeded: true });
    const given = [atTime(now, 20, 45, -1), atTime(now, 9, 15)];
    for (const at of given) await dose(senna.id, at);
    await dose(senna.id, atTime(now, 11, 5), "not_done");
    await dose(senna.id, atTime(now, 13, 20), "in_progress");
    await dose(zinc.id, atTime(now, 10, 20));
    const patient = await apiRequest<{ name: string }>(
      "GET",
      `/api/v1/patient/${patientId}/`,
    );

    await openDrugChart(page);
    await expect(
      page.getByRole("heading", { name: `Drug Chart - ${patient.name}` }),
    ).toBeVisible();
    const text = await readPrintedText(page);

    await test.step("The heading names the patient and the encounter date", async () => {
      expect(text).toContain("MEDICATION ADMINISTRATION RECORD");
      expect(text).toContain(`PATIENT NAME ${patient.name}`);
      expect(text).toMatch(/AGE \/ SEX \d+y, Male/);
      expect(text).toContain(
        `ENCOUNTER DATE ${printedDate(atTime(now, 8, 0, -1))}`,
      );
    });

    await test.step("Regular and PRN medicines are in their own sections", async () => {
      const regular = text.indexOf("REGULAR MEDICATIONS");
      const prn = text.indexOf("PRN MEDICATIONS (AS NEEDED)");
      expect(regular).toBeGreaterThan(-1);
      expect(prn).toBeGreaterThan(regular);
      const regularPart = text.slice(regular, prn);
      const prnPart = text.slice(prn);
      expect(regularPart).toContain(MEDICINES.senna.display);
      expect(regularPart).not.toContain(MEDICINES.zinc.display);
      expect(prnPart).toContain(MEDICINES.zinc.display);
      expect(prnPart).toContain("As needed");
      // Two days of four slots each.
      expect(regularPart).toContain("00 06 12 18 00 06 12 18");

      // Completed doses are marked with their time; others are not counted.
      for (const at of given) expect(regularPart).toContain(timeValue(at));
      expect(prnPart).toContain(timeValue(atTime(now, 10, 20)));
      expect(text).not.toContain(timeValue(atTime(now, 11, 5)));
      expect(text).not.toContain(timeValue(atTime(now, 13, 20)));
    });

    await test.step("Print, or P, prints the chart", async () => {
      await page.getByRole("button", { name: /^Print/ }).click();
      await expect.poll(async () => (await printCalls(page)).length).toBe(1);
      await page.keyboard.press("p");
      await expect.poll(async () => (await printCalls(page)).length).toBe(2);
    });
  });

  test("shows discontinued medicines and fewer slots per day on request", async ({
    page,
  }) => {
    await order(MEDICINES.senna);
    const apixaban = await order(MEDICINES.apixaban);
    await dose(apixaban.id, atTime(now, 11, 30, -1));
    // Stopped after its dose.
    await setOrderStatusViaApi(patientId, apixaban.id, "ended");

    await openDrugChart(page);
    const showDiscontinued = page.getByRole("checkbox", {
      name: "Show discontinued medications",
    });

    await test.step("A stopped medicine is left out by default", async () => {
      await expect(showDiscontinued).not.toBeChecked();
      const text = await readPrintedText(page);
      expect(text).toContain(MEDICINES.senna.display);
      expect(text).not.toContain(MEDICINES.apixaban.display);
    });

    await test.step("Show discontinued medications adds it with its dose", async () => {
      await showDiscontinued.check();
      await expect
        .poll(() => currentPdfText(page))
        .toContain(MEDICINES.apixaban.display);
      await expect
        .poll(() => currentPdfText(page))
        .toContain(timeValue(atTime(now, 11, 30, -1)));
    });

    await test.step("Two slots per day halve the columns", async () => {
      await expect
        .poll(() => currentPdfText(page))
        .toContain("00 06 12 18 00 06 12 18");
      await page.getByRole("button", { name: "2", exact: true }).click();
      await expect.poll(() => currentPdfText(page)).toContain("00 12 00 12");
      expect(await currentPdfText(page)).not.toContain("00 06 12 18");
    });
  });

  test("View Drug Chart is unavailable without medicines, and the page says so", async ({
    page,
  }) => {
    await test.step("The chart without medicines disables View Drug Chart", async () => {
      await installChartClock(page, now);
      await openAdministrationChart(page, encounterUrl);
      await expect(
        page.getByText("No Medications", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("No medications to administer"),
      ).toBeVisible();
      // A medicine can be given without a prescription.
      await expect(
        page.getByRole("button", { name: "Administer Medicine" }),
      ).toBeEnabled();
      await expect(
        page.getByRole("link", { name: "View Drug Chart" }),
      ).toHaveAttribute("aria-disabled", "true");
    });

    await test.step("The print page says there are no medicines", async () => {
      await page.goto(`${encounterUrl}/type/medication/administrations/print`);
      await expect(
        page.getByText("No medications found for this encounter."),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: /^Print/ })).toHaveCount(0);
    });
  });
});
