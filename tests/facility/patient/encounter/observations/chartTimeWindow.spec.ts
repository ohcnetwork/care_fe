import { expect, type Page, test } from "@playwright/test";
import { subDays } from "date-fns";
import { createTestEncounter } from "tests/helper/encounter";
import { VITAL_CODES } from "tests/helper/observations";
import { createTestPatient } from "tests/helper/patient";
import {
  createRoleUser,
  newSignedInPage,
  type RoleUser,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

import {
  chartCard,
  encounterPath,
  PER_MIN,
  recordObservation,
} from "./observationSeed";

// The time window the Observation charts tab opens on, against the real
// backend: an inpatient or observation stay charts the whole encounter,
// while another visit opens on the smallest window that holds its latest
// reading and says why. Each test has its own patient, so the readings are
// the ones it recorded; a doctor of the facility looks at them.

const AUTO_7D =
  "No readings in the last 72 hours, so this shows the last 7 days.";
const AUTO_ALL = "No readings in the last 7 days, so this shows all readings.";

let doctor: RoleUser;

test.beforeAll(async () => {
  doctor = await createRoleUser({ role: "Doctor" });
});

const windowTabs = (page: Page) =>
  page.getByRole("tablist", { name: "Time window", exact: true });

async function openCharts(page: Page, path: string) {
  await page.goto(`${path}/plots`);
  await expect(
    page.getByRole("tab", { name: "Observation charts", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(windowTabs(page)).toBeVisible();
}

async function expectWindow(page: Page, name: string) {
  await expect(
    windowTabs(page).getByRole("tab", { name, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
}

/** A new patient's encounter of `encounterClass` with a pulse reading taken `daysAgo`. */
async function encounterWithPulse(
  encounterClass: string,
  daysAgo: number,
  value: string,
) {
  const facilityId = getFacilityId();
  const patientId = await createTestPatient("Chart Window");
  const encounterId = await createTestEncounter(facilityId, patientId, {
    encounterClass,
    period: { start: subDays(new Date(), daysAgo + 1).toISOString() },
  });
  await recordObservation(
    { patientId, encounterId },
    {
      code: VITAL_CODES.heartRate,
      value,
      unit: PER_MIN,
      effectiveAt: subDays(new Date(), daysAgo),
    },
  );
  return encounterPath(facilityId, patientId, encounterId);
}

test.describe("Observation charts: the starting time window", () => {
  for (const { encounterClass, label } of [
    { encounterClass: "imp", label: "Inpatient" },
    { encounterClass: "obsenc", label: "Observation" },
  ]) {
    test(`an ${label} encounter starts on This encounter`, async ({
      browser,
    }) => {
      const path = await encounterWithPulse(encounterClass, 4, "76");
      const { context, page } = await newSignedInPage(browser, doctor);
      try {
        await test.step("Open the charts", () => openCharts(page, path));

        await test.step("The window is This encounter, with the reading", async () => {
          await expectWindow(page, "This encounter");
          await expect(
            chartCard(page, "Pulse").getByRole("group", {
              name: /^Pulse: 1 readings, latest 76 bpm/,
            }),
          ).toBeVisible();
          await expect(page.getByText(AUTO_7D)).toHaveCount(0);
          await expect(page.getByText(AUTO_ALL)).toHaveCount(0);
        });
      } finally {
        await context.close();
      }
    });
  }

  test("an Ambulatory visit whose latest reading is 4 days old starts on 7 days", async ({
    browser,
  }) => {
    const path = await encounterWithPulse("amb", 4, "82");
    const { context, page } = await newSignedInPage(browser, doctor);
    try {
      await test.step("Open the charts", () => openCharts(page, path));

      await test.step("The window is 7 days, with the reading", async () => {
        await expectWindow(page, "7 days");
        await expect(page.getByText(AUTO_7D, { exact: true })).toBeVisible();
        await expect(
          chartCard(page, "Pulse").getByRole("group", {
            name: /^Pulse: 1 readings, latest 82 bpm/,
          }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });

  test("an Ambulatory visit with only older readings starts on All", async ({
    browser,
  }) => {
    const path = await encounterWithPulse("amb", 10, "88");
    const { context, page } = await newSignedInPage(browser, doctor);
    try {
      await test.step("Open the charts", () => openCharts(page, path));

      await test.step("The window is All, with the reading", async () => {
        await expectWindow(page, "All");
        await expect(page.getByText(AUTO_ALL, { exact: true })).toBeVisible();
        await expect(
          chartCard(page, "Pulse").getByRole("group", {
            name: /^Pulse: 1 readings, latest 88 bpm/,
          }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });
});
