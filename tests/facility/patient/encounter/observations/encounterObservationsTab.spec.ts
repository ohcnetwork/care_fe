import { expect, test, type Page } from "@playwright/test";
import { subDays } from "date-fns";
import {
  listObservations,
  submitObservationAnswers,
  VITAL_CODES,
} from "tests/helper/observations";
import { getFacilityId } from "tests/support/facilityId";

import {
  createReportViaApi,
  saveResultsViaApi,
} from "../serviceRequests/diagnosticReport";
import { LAB_TESTS, orderLabTest } from "../serviceRequests/specimen";
import {
  adminDisplayName,
  historySheet,
  LOINC,
  newObservationEncounter,
  observationEntries,
  recordObservation,
} from "./observationSeed";

test.use({ storageState: "tests/.auth/user.json" });

/** A date heading of the Observations tab: "Today (December 5, 2026)", … */
function dateHeading(date: Date, relative?: "Today" | "Yesterday") {
  const formatted = date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  return relative ? `${relative} (${formatted})` : formatted;
}

/** The time label in front of an entry: "04:05 PM:". */
function entryTime(isoDate: string) {
  return `${new Date(isoDate).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  })}:`;
}

const DATE_HEADINGS = /^(Today \(|Yesterday \()?[A-Z][a-z]+ \d{1,2}, \d{4}\)?$/;

async function openObservationsTab(page: Page, path: string) {
  await page.goto(`${path}/observations`);
  await expect(page.getByRole("tab", { name: "Observations" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

test.describe("Encounter Observations tab", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("shows No Observations and opens with g o and from Encounter Actions", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const observationsTab = page.getByRole("tab", { name: "Observations" });

    await test.step("g then o opens the tab, which has nothing to list yet", async () => {
      await page.goto(`${encounter.path}/updates`);
      await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await page.keyboard.press("g");
      await page.keyboard.press("o");
      await expect(page).toHaveURL(`${encounter.path}/observations`);
      await expect(observationsTab).toHaveAttribute("aria-selected", "true");
      await expect(
        page.getByText("No Observations", { exact: true }),
      ).toBeVisible();
      await expect(observationEntries(page)).toHaveCount(0);
    });

    await test.step("Encounter Actions → Go to → Observations opens it too", async () => {
      await page.getByRole("tab", { name: "Overview" }).click();
      await expect(page).toHaveURL(`${encounter.path}/updates`);
      await page
        .getByRole("button", { name: "Encounter Actions", exact: true })
        .click();
      await page
        .getByRole("group", { name: "Go to", exact: true })
        .getByRole("option", { name: /^Observations/ })
        .click();
      await expect(page).toHaveURL(`${encounter.path}/observations`);
      await expect(observationsTab).toHaveAttribute("aria-selected", "true");
      await expect(
        page.getByText("No Observations", { exact: true }),
      ).toBeVisible();
    });
  });

  test("lists observations under Today (date), newest first, with value, note, name and filed by", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const admin = await adminDisplayName();
    await submitObservationAnswers(
      encounter,
      { heartRate: 72, clinicalNote: "Uncoded answers record nothing" },
      { notes: { heartRate: "After a short walk" } },
    );
    await submitObservationAnswers(encounter, { temperature: 37.4 });
    const [temperature, heartRate] = await listObservations(
      encounter.patientId,
      { encounter: encounter.encounterId },
    ).then((list) =>
      ["8310-5", "8867-4"].map((code) =>
        list.find((item) => item.main_code?.code === code)!,
      ),
    );

    await openObservationsTab(page, encounter.path);

    await test.step("One date heading for today", async () => {
      await expect(page.getByText(DATE_HEADINGS)).toHaveText([
        dateHeading(new Date(), "Today"),
      ]);
    });

    await test.step("The coded answers are listed newest first; the uncoded one is not", async () => {
      const entries = observationEntries(page);
      await expect(entries).toHaveCount(2);
      await expect(entries.nth(0)).toHaveText(
        `37.4${VITAL_CODES.temperature.display}filed by ${admin}`,
      );
      await expect(entries.nth(1)).toHaveText(
        `72After a short walk${VITAL_CODES.heartRate.display}filed by ${admin}`,
      );
      await expect(
        page.getByText("Uncoded answers record nothing"),
      ).toHaveCount(0);
    });

    await test.step("Each entry shows the time of its observation", async () => {
      for (const observation of [temperature, heartRate]) {
        await expect(
          page
            .getByText(entryTime(observation.effective_datetime), {
              exact: true,
            })
            .first(),
        ).toBeVisible();
      }
    });
  });

  test("opens the history panel from an entry", async ({ page }) => {
    const encounter = await newObservationEncounter(facilityId);
    await submitObservationAnswers(encounter, { heartRate: 88 });

    await test.step("Open the heart rate entry", async () => {
      await openObservationsTab(page, encounter.path);
      await observationEntries(page)
        .filter({ hasText: VITAL_CODES.heartRate.display })
        .click();
    });

    const sheet = historySheet(page, VITAL_CODES.heartRate.display);

    await test.step("The history panel opens on all encounters, with charts", async () => {
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText("All Encounters");
      await expect(sheet).toContainText("1 recording");
      await expect(
        sheet.getByRole("checkbox", {
          name: "Show current encounter recordings",
        }),
      ).not.toBeChecked();
      await expect(
        sheet.getByRole("tab", { name: "Charts", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
    });

    await test.step("The Table tab lists the recording", async () => {
      await sheet.getByRole("tab", { name: "Table", exact: true }).click();
      await expect(
        sheet.getByRole("heading", { name: "Observation History" }),
      ).toBeVisible();
      await expect(sheet.getByText("Showing all 1 record")).toBeVisible();
      await expect(
        sheet
          .getByRole("row")
          .filter({ hasText: VITAL_CODES.heartRate.display })
          .getByRole("cell")
          .nth(1),
      ).toHaveText("88per minute");
    });

    await test.step("Escape closes the panel", async () => {
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    });
  });

  test("loads 20 observations at a time", async ({ page }) => {
    const encounter = await newObservationEncounter(facilityId);
    // Four fills of the six vitals: 24 observations.
    for (let fill = 0; fill < 4; fill++) {
      await submitObservationAnswers(encounter, {
        systolic: 120 + fill,
        diastolic: 80 + fill,
        heartRate: 70 + fill,
        temperature: 36.5,
        respiratoryRate: 16,
        spo2: 97,
      });
    }

    await test.step("Open the Observations tab", async () => {
      await openObservationsTab(page, encounter.path);
    });

    const entries = observationEntries(page);
    const loadMore = page.getByText("Load More", { exact: true });

    await test.step("The first 20 observations show, with Load More", async () => {
      await expect(entries).toHaveCount(20);
      await expect(loadMore).toBeVisible();
    });

    await test.step("Scrolling to Load More loads the rest", async () => {
      await loadMore.scrollIntoViewIfNeeded();
      await expect(entries).toHaveCount(24);
      await expect(loadMore).toHaveCount(0);
    });
  });

  test("groups older dates, names unnamed entries by code or Unknown, and test results have no filed-by line", async ({
    page,
  }) => {
    const encounter = await newObservationEncounter(facilityId);
    const admin = await adminDisplayName();
    const now = new Date();
    const yesterday = subDays(now, 1);
    const threeDaysAgo = subDays(now, 3);
    await recordObservation(encounter, {
      code: VITAL_CODES.heartRate,
      value: "76",
      effectiveAt: yesterday,
    });
    await recordObservation(encounter, {
      code: { system: LOINC, code: "8310-5" },
      value: "36.9",
      effectiveAt: threeDaysAgo,
    });
    await recordObservation(encounter, {
      code: { system: "", code: "" },
      value: "Seen by the night team",
      valueType: "string",
    });
    const order = await orderLabTest(
      facilityId,
      encounter.encounterId,
      LAB_TESTS.fastingBloodGlucose,
    );
    const report = await createReportViaApi(encounter.patientId, order);
    await saveResultsViaApi(report, { value: "94" });
    const testResult = (
      await listObservations(encounter.patientId, {
        encounter: encounter.encounterId,
      })
    ).find((item) => item.value.value === "94")!;
    const testResultName = testResult.main_code!.display!;

    await openObservationsTab(page, encounter.path);

    await test.step("Dates are grouped, newest date first", async () => {
      await expect(page.getByText(DATE_HEADINGS)).toHaveText([
        dateHeading(now, "Today"),
        dateHeading(yesterday, "Yesterday"),
        dateHeading(threeDaysAgo),
      ]);
    });

    await test.step("An entry without a name shows its code", async () => {
      await expect(
        observationEntries(page).filter({ hasText: "36.9" }),
      ).toHaveText(`36.98310-5filed by ${admin}`);
      await expect(
        observationEntries(page).filter({ hasText: "76" }),
      ).toHaveText(`76${VITAL_CODES.heartRate.display}filed by ${admin}`);
    });

    await test.step("An uncoded entry shows Unknown and does not open", async () => {
      const uncoded = page.getByText("Seen by the night team", {
        exact: true,
      });
      await expect(uncoded).toBeVisible();
      await expect(
        page.getByRole("button", { name: /Seen by the night team/ }),
      ).toHaveCount(0);
      await expect(
        page
          .locator("div")
          .filter({ has: uncoded })
          .filter({ hasText: "Unknown" })
          .last(),
      ).toHaveText(`Seen by the night teamUnknownfiled by ${admin}`);
    });

    await test.step("A test result shows its value and name without filed by", async () => {
      const result = page
        .getByRole("button")
        .filter({ hasText: testResultName });
      await expect(result).toBeVisible();
      await expect(result).toHaveText(`94${testResultName}`);
    });
  });
});
