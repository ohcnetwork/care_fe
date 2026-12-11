import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { format, subDays } from "date-fns";
import {
  addMedicationFromCatalog,
  setDose,
  setFrequency,
  setInstruction,
} from "tests/helper/medicationRequest";
import { submitAndExpectSuccess } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";
import {
  frequencies,
  instructions,
  medicineNames,
} from "./prescriptionTestData";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Create Patient Prescription", () => {
  test.describe.configure({ mode: "serial" });
  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    const createdDateAfter = format(subDays(new Date(), 90), "yyyy-MM-dd");
    const createdDateBefore = format(new Date(), "yyyy-MM-dd");
    await page.goto(
      `/facility/${facilityId}/encounters/patients/all?created_date_after=${createdDateAfter}&created_date_before=${createdDateBefore}&status=in_progress`,
    );
    await page.getByText("View Encounter").first().click();
    await page.getByRole("tab", { name: "Medications" }).click();
  });

  test("Add medication to patient prescription", async ({ page }) => {
    const medicineName = faker.helpers.arrayElement(medicineNames);
    // Use a non-unit dose (value !== 1) so the dosage is highlighted
    const dosage = faker.number.int({ min: 2, max: 100 }).toString();
    const frequency = faker.helpers.arrayElement(frequencies);
    const selectedInstruction = faker.helpers.arrayElement(instructions);
    // Identify this attempt's medication even when the encounter contains
    // prescriptions for the same medicine from other tests or retries.
    const notes = `Highlighted dosage ${faker.string.uuid()}`;

    await test.step("Open prescription form", async () => {
      await page.getByRole("link", { name: /Create/i }).click();
      await expect(
        page.getByRole("combobox", { name: "Search Medication" }),
      ).toBeVisible();
    });

    let medicine = medicineName;

    await test.step("Add medication", async () => {
      medicine = await addMedicationFromCatalog(page, medicineName);
    });

    await test.step("Fill medication details", async () => {
      await setDose(page, medicine, dosage, "tablets");
      await setFrequency(page, medicine, frequency.input, frequency.display);
      await setInstruction(page, medicine, selectedInstruction);
      await page
        .getByRole("textbox", { name: `Note, ${medicine}` })
        .fill(notes);
    });

    await test.step("Submit prescription", async () => {
      // Prescriptions are authored on the v2 fill page — its primary action
      // is "Save Changes" (see fill/FillHeader.tsx).
      await submitAndExpectSuccess(page);
    });

    await test.step("Verify medication in table", async () => {
      // Wait for prescriptions API to respond after clicking tab
      await Promise.all([
        page.getByRole("tab", { name: "Medications" }).click(),
        page.waitForResponse(
          (resp) =>
            resp.url().includes("/medication/prescription/") &&
            resp.status() === 200,
        ),
      ]);
      const prescriptions = page.getByRole("tabpanel", {
        name: "Prescriptions",
      });
      await expect(prescriptions).toContainText(medicineName);
      // The cell with the dose, schedule, instructions and note of the medication
      const dosageCell = prescriptions
        .getByText(notes, { exact: true })
        .locator("..");
      await expect(dosageCell).toHaveCount(1);
      await expect(dosageCell).toBeVisible();
      await expect(dosageCell).toContainText(frequency.display);
      await expect(dosageCell).toContainText(selectedInstruction);
      await expect(dosageCell).toHaveText(new RegExp(`^${dosage} `));
      // Non-unit dosages (value !== 1) are visually highlighted
      const highlightedDosage = dosageCell.locator(".bg-yellow-100");
      await expect(highlightedDosage).toHaveCount(1);
      await expect(highlightedDosage).toBeVisible();
    });
  });

  test("Unit dosage is not highlighted in patient prescription", async ({
    page,
  }) => {
    const medicineName = faker.helpers.arrayElement(medicineNames);
    // Use a unit dose (value === 1) so the dosage is NOT highlighted
    const dosage = "1";
    const frequency = faker.helpers.arrayElement(frequencies);
    const selectedInstruction = faker.helpers.arrayElement(instructions);
    const notes = `Unit dosage ${faker.string.uuid()}`;

    await test.step("Open prescription form", async () => {
      await page.getByRole("link", { name: /Create/i }).click();
      await expect(
        page.getByRole("combobox", { name: "Search Medication" }),
      ).toBeVisible();
    });

    let medicine = medicineName;

    await test.step("Add medication", async () => {
      medicine = await addMedicationFromCatalog(page, medicineName);
    });

    await test.step("Fill medication details", async () => {
      await setDose(page, medicine, dosage, "tablets");
      await setFrequency(page, medicine, frequency.input, frequency.display);
      await setInstruction(page, medicine, selectedInstruction);
      await page
        .getByRole("textbox", { name: `Note, ${medicine}` })
        .fill(notes);
    });

    await test.step("Submit prescription", async () => {
      // Prescriptions are authored on the v2 fill page — its primary action
      // is "Save Changes" (see fill/FillHeader.tsx).
      await submitAndExpectSuccess(page);
    });

    await test.step("Verify medication is not highlighted in table", async () => {
      // Wait for prescriptions API to respond after clicking tab
      await Promise.all([
        page.getByRole("tab", { name: "Medications" }).click(),
        page.waitForResponse(
          (resp) =>
            resp.url().includes("/medication/prescription/") &&
            resp.status() === 200,
        ),
      ]);
      const prescriptions = page.getByRole("tabpanel", {
        name: "Prescriptions",
      });
      await expect(prescriptions).toContainText(medicineName);
      // The cell with the dose, schedule, instructions and note of the medication
      const dosageCell = prescriptions
        .getByText(notes, { exact: true })
        .locator("..");
      await expect(dosageCell).toHaveCount(1);
      await expect(dosageCell).toBeVisible();
      await expect(dosageCell).toContainText(frequency.display);
      await expect(dosageCell).toContainText(selectedInstruction);
      await expect(dosageCell).toHaveText(new RegExp(`^${dosage} `));
      // Unit dosages (value === 1) are NOT visually highlighted
      await expect(dosageCell.locator(".bg-yellow-100")).toHaveCount(0);
    });
  });
});
