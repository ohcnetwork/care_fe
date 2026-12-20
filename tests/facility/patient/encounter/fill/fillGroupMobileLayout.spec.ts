import { expect, type Page, test } from "@playwright/test";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

const leaf = (id: string, text: string) => ({
  id,
  link_id: id,
  text,
  type: "integer",
  required: false,
  questions: [],
});

const group = (id: string, text: string, questions: object[]) => ({
  id,
  link_id: id,
  text,
  type: "group",
  required: false,
  styling_metadata: { containerClasses: "grid grid-cols-2" },
  questions,
});

async function openVitalsGroup(page: Page) {
  const questionnaireId = crypto.randomUUID();
  await page.route(`**/api/v1/questionnaire/${questionnaireId}/`, (route) =>
    route.fulfill({
      json: {
        id: questionnaireId,
        version: "1",
        slug: `group-layout-${questionnaireId}`,
        title: "Group layout on phones",
        status: "active",
        subject_type: "encounter",
        questions: [
          group("vitals", "Vitals", [
            group("blood-pressure", "Blood Pressure", [
              leaf("systolic", "Systolic BP"),
              leaf("diastolic", "Diastolic BP"),
            ]),
            leaf("respiratory-rate", "Respiratory rate"),
            leaf("pulse-rate", "Pulse rate"),
          ]),
        ],
      },
    }),
  );
  await page.goto(
    `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`,
  );
  await expect(
    page.getByRole("button", { name: "Save Changes" }),
  ).toBeVisible();
  const block = (id: string) => page.locator(`[data-question-id="${id}"]`);
  const box = async (id: string) => {
    const target = block(id);
    await expect(target).toBeVisible();
    return (await target.boundingBox())!;
  };
  return { box };
}

test.describe("Group layout on phones", () => {
  test("two-column groups stack on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { box } = await openVitalsGroup(page);

    await test.step("sub-questions stack in one column", async () => {
      const respiratory = await box("respiratory-rate");
      const pulse = await box("pulse-rate");
      expect(Math.abs(respiratory.x - pulse.x)).toBeLessThanOrEqual(2);
      expect(pulse.y).toBeGreaterThan(respiratory.y);
    });

    await test.step("a nested group stacks its sub-questions too", async () => {
      const systolic = await box("systolic");
      const diastolic = await box("diastolic");
      expect(Math.abs(systolic.x - diastolic.x)).toBeLessThanOrEqual(2);
      expect(diastolic.y).toBeGreaterThan(systolic.y);
    });

    await test.step("the page does not scroll sideways", async () => {
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390);
    });
  });

  test("the fill header spans the full phone width", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openVitalsGroup(page);

    const header = page
      .getByRole("button", { name: "Close", exact: true })
      .locator("xpath=ancestor::div[contains(@class,'bg-gray-200')][1]");
    const bounds = (await header.boundingBox())!;
    expect(Math.abs(bounds.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(bounds.width - 390)).toBeLessThanOrEqual(1);
  });

  test("two-column groups keep their columns on desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const { box } = await openVitalsGroup(page);

    await test.step("sub-questions sit side by side", async () => {
      // Blood Pressure fills the first cell, so Respiratory rate is beside it
      // and Pulse rate starts the next row.
      const bloodPressure = await box("blood-pressure");
      const respiratory = await box("respiratory-rate");
      const pulse = await box("pulse-rate");
      expect(Math.abs(bloodPressure.y - respiratory.y)).toBeLessThanOrEqual(2);
      expect(respiratory.x).toBeGreaterThanOrEqual(
        bloodPressure.x + bloodPressure.width,
      );
      expect(Math.abs(pulse.x - bloodPressure.x)).toBeLessThanOrEqual(2);
      expect(pulse.y).toBeGreaterThanOrEqual(
        bloodPressure.y + bloodPressure.height,
      );
    });

    await test.step("a nested group keeps its columns too", async () => {
      const systolic = await box("systolic");
      const diastolic = await box("diastolic");
      expect(Math.abs(systolic.y - diastolic.y)).toBeLessThanOrEqual(2);
      expect(diastolic.x).toBeGreaterThanOrEqual(systolic.x + systolic.width);
    });
  });
});
