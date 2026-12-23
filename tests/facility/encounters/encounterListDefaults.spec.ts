import { expect, type Page, test } from "@playwright/test";
import { format } from "date-fns";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { selectedMultiFilterBar } from "tests/helper/multiFilter";
import { createTestPatient } from "tests/helper/patient";
import { getFacilityId } from "tests/support/facilityId";

test.use({
  storageState: "tests/.auth/nurse.json",
  viewport: { width: 1920, height: 1080 },
});

// What the class lists of the facility's encounters (sidebar "Encounter
// Types") show by default, against the real backend: Inpatient lists the
// stays that are Planned or In Progress, from any date, so a discharged or
// completed admission is listed only after changing Status; Ambulatory lists
// today's visits (the instance's default date range, which is today unless
// REACT_ENCOUNTER_DEFAULT_DATE_FILTER says otherwise).

const cards = (page: Page) => page.locator('[data-cy="encounter-card"]');

async function openFromSidebar(page: Page, name: string) {
  await page.goto(`/facility/${getFacilityId()}/overview`);
  await page
    .locator('[data-sidebar="sidebar"]')
    .getByRole("button", { name: "Encounter Types", exact: true })
    .click();
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name, exact: true })
    .click();
}

test.describe("Encounter class lists: default filters", () => {
  test("Inpatient lists Planned and In Progress stays of any date; others need the Status filter", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Inpatient Defaults");
    const start = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const discharged = await createTestEncounter(facilityId, patientId, {
      encounterClass: "imp",
      period: { start },
    });
    await setEncounterStatus(discharged, "discharged");
    const completed = await createTestEncounter(facilityId, patientId, {
      encounterClass: "imp",
      period: { start },
    });
    await setEncounterStatus(completed, "completed");
    const inProgress = await createTestEncounter(facilityId, patientId, {
      encounterClass: "imp",
    });

    await test.step("From the sidebar, Status is preset to Planned and In Progress, with no date range", async () => {
      await openFromSidebar(page, "Inpatient");
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/facility/${facilityId}/encounters/patients/imp` &&
          url.searchParams.get("status") === "planned,in_progress" &&
          !url.searchParams.has("created_date_after") &&
          !url.searchParams.has("created_date_before"),
      );
      // The toolbar lists the applied filters under its Filters button.
      await page
        .getByRole("button", { name: "Filters 1", exact: true })
        .click();
      const status = selectedMultiFilterBar(page, /status/i);
      await expect(status).toContainText("Planned");
      await expect(status).toContainText("In Progress");
      await expect(
        page.getByRole("button", { name: "Date", exact: true }),
      ).toBeVisible();
    });

    await test.step("Only the stay in progress is listed for the patient", async () => {
      await page.goto(
        `/facility/${facilityId}/encounters/patients/imp?patient_filter=${patientId}`,
      );
      await expect(page).toHaveURL(/[?&]status=planned%2Cin_progress(&|$)/);
      await expect(cards(page)).toHaveCount(1);
      await expect(cards(page)).toContainText("In Progress");
      await expect(
        cards(page).getByRole("link", { name: "View Encounter" }),
      ).toHaveAttribute("href", new RegExp(`/encounter/${inProgress}/`));
    });

    await test.step("Adding Discharged and Completed to Status lists the closed stays", async () => {
      await page
        .getByRole("button", { name: "Filters 1", exact: true })
        .click();
      await selectedMultiFilterBar(page, /status/i).click();
      for (const name of ["Discharged", "Completed"]) {
        await page
          .getByRole("option", { name, exact: true })
          .or(page.getByRole("menuitemcheckbox", { name, exact: true }))
          .click();
      }
      await page.keyboard.press("Escape");
      await expect(cards(page)).toHaveCount(3);
      for (const id of [discharged, completed]) {
        await expect(
          page.locator(
            `[data-cy="encounter-card"] a[href*="/encounter/${id}/"]`,
          ),
        ).toHaveCount(1);
      }
    });
  });

  test("Ambulatory lists today's visits by default", async ({ page }) => {
    const facilityId = getFacilityId();
    const today = format(new Date(), "yyyy-MM-dd");
    const listRequest = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        url.pathname === "/api/v1/encounter/" &&
        url.searchParams.get("encounter_class") === "amb" &&
        url.searchParams.has("created_date_after")
      );
    });

    await openFromSidebar(page, "Ambulatory");

    await test.step("The date range is today, and no status is preset", async () => {
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/facility/${facilityId}/encounters/patients/amb` &&
          url.searchParams.get("created_date_after") === today &&
          url.searchParams.get("created_date_before") === today &&
          !url.searchParams.has("status"),
      );
      await expect(
        page.getByRole("button", { name: "Date Today", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Filters \d/ }),
      ).toHaveCount(0);
    });

    await test.step("The list asks only for visits created today", async () => {
      const params = new URL((await listRequest).url()).searchParams;
      // From today's local midnight to tomorrow's. A local day is 23 or 25
      // hours long when the clocks change, so compare the midnights.
      const startOfToday = new Date(`${today}T00:00:00`);
      const startOfTomorrow = new Date(startOfToday);
      startOfTomorrow.setDate(startOfToday.getDate() + 1);
      expect(params.get("created_date_after")).toBe(startOfToday.toISOString());
      expect(params.get("created_date_before")).toBe(
        startOfTomorrow.toISOString(),
      );
    });
  });
});
