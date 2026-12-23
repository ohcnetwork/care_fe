import { expect, type Page, test } from "@playwright/test";
import { createSeededPatient } from "tests/helper/patientSeed";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The age in the patient profile's header: short units by age group, and the
// full years, months and days on hover. The browser's clock is fixed, so the
// ages don't depend on the day the spec runs (short months would otherwise
// add days to "18m").

const TODAY = "2026-06-15";

const AGES = [
  { dateOfBirth: "2026-06-05", shown: "10d", breakdown: "10 days" },
  { dateOfBirth: "2026-04-06", shown: "10w", breakdown: "2 months, 9 days" },
  { dateOfBirth: "2024-12-15", shown: "18m", breakdown: "1 year, 6 months" },
  { dateOfBirth: "2019-03-15", shown: "7y 3m", breakdown: "7 years, 3 months" },
];

async function openProfile(page: Page, patientId: string, name: string) {
  await page.goto(`/facility/${getFacilityId()}/patient/${patientId}`);
  await expect(
    page.locator("#general-info").getByText(name, { exact: true }),
  ).toBeVisible();
}

/** Hovers the header's age and returns the tooltip. */
async function hoverAge(page: Page, shown: string) {
  // The header keeps a hidden copy for small screens.
  const age = page.getByText(shown, { exact: true }).filter({ visible: true });
  await expect(age).toHaveCount(1);
  await age.hover();
  return page.locator('[data-slot="tooltip-content"]');
}

test.describe("Patient age in the profile header", () => {
  // The header counts the age in the browser's time zone; the dates below
  // are days in India.
  test.use({ timezoneId: "Asia/Kolkata" });

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00+05:30`));
  });

  for (const { dateOfBirth, shown, breakdown } of AGES) {
    test(`a patient born ${dateOfBirth} is ${shown} on ${TODAY}`, async ({
      page,
    }) => {
      await test.step("Open the patient's profile", async () => {
        const patient = await createSeededPatient({ dateOfBirth });
        await openProfile(page, patient.id, patient.name);
      });

      await test.step(`The header shows ${shown}, and hovering it the full age`, async () => {
        const tooltip = await hoverAge(page, shown);
        await expect(tooltip).toHaveText(breakdown);
      });
    });
  }

  test("a deceased patient's age is their age at death", async ({ page }) => {
    await test.step("Open the profile of a patient who has died", async () => {
      // Born 15 Jan 1990, died 5 Mar 2024 (at noon in India).
      const patient = await createSeededPatient({
        dateOfBirth: "1990-01-15",
        deceasedDatetime: "2024-03-05T06:30:00Z",
      });
      await openProfile(page, patient.id, patient.name);
    });

    await test.step("The header shows the age at death", async () => {
      const tooltip = await hoverAge(page, "34y");
      await expect(tooltip).toHaveText("34 years, 1 month, 19 days");
    });
  });
});
