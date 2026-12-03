import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { format, subDays } from "date-fns";
import { submitAndExpectSuccess } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";
import {
  frequencies,
  instructions,
  medicineNames,
} from "./prescriptionTestData";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Edit Patient Prescription", () => {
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

  test("Remove medication from patient prescription", async ({ page }) => {
    const medicineName = faker.helpers.arrayElement(medicineNames);
    const dosage = faker.number.int({ min: 1, max: 100 }).toString();
    const frequencyData = faker.helpers.arrayElement(frequencies);
    const selectedInstruction = faker.helpers.arrayElement(instructions);
    const notes = "testing notes";

    await test.step("Open prescription form", async () => {
      await page.getByRole("link", { name: /Create/i }).click();
      await expect(
        page.getByText(/Add Medication|Add another Medication/i),
      ).toBeVisible();
    });

    await test.step("Add medication", async () => {
      await page.getByText(/Add Medication|Add another Medication/i).click();
    });

    await test.step("Select medicine from list", async () => {
      await page.getByRole("tab", { name: "Medication" }).click();
      await page.locator("input[data-slot='command-input']").fill(medicineName);
      await page.getByRole("option", { name: medicineName }).first().click();
      await expect(page.getByText(medicineName).first()).toBeVisible();
    });

    await test.step("Fill medication details", async () => {
      const dosageInput = page.getByPlaceholder("Enter a number...").first();
      await dosageInput.waitFor({ state: "visible" });
      await dosageInput.click();
      await dosageInput.fill(dosage);
      await expect(dosageInput).toHaveValue(dosage);
      await page.keyboard.press("Enter");

      await page.getByText("eg. 1-0-1").first().click();
      await page.getByPlaceholder("Type eg. 1-0-1").fill(frequencyData.input);
      await page
        .getByRole("option", { name: frequencyData.display })
        .nth(0)
        .click();

      // expand
      await page.getByTitle("Show Advanced Fields").first().click();

      await page
        .getByRole("button", { name: "No instructions selected" })
        .last()
        .click();
      await page.getByRole("option", { name: selectedInstruction }).click();

      // The medication's own notes field (as in prescriptionCreate.spec); a
      // bare "Notes" placeholder also matches inputs inside the instructions
      // picker, which then stays open over the Save button.
      await page
        .getByPlaceholder("Enter additional notes", { exact: true })
        .fill(notes);
    });

    await test.step("Submit prescription", async () => {
      // Prescriptions are authored on the v2 fill page — its primary action
      // is "Save Changes" (see fill/FillHeader.tsx).
      await submitAndExpectSuccess(page);
    });

    await test.step("Verify medication in prescriptions", async () => {
      // Wait for prescriptions API to respond after clicking tab
      await Promise.all([
        page.getByRole("tab", { name: "Medications" }).click(),
        page.waitForResponse(
          (resp) =>
            resp.url().includes("/medication/prescription/") &&
            resp.status() === 200,
        ),
      ]);
      await expect(
        page.getByRole("tabpanel", { name: "Prescriptions" }),
      ).toContainText(medicineName);
    });

    await test.step("Edit the prescription", async () => {
      // Prescriptions are listed newest first
      await page
        .getByRole("link", { name: "Edit", exact: true })
        .first()
        .click();
    });

    await test.step("Remove medication", async () => {
      await page
        .getByRole("button", { name: "Medication actions" })
        .first()
        .click();
      await page.getByRole("menuitem", { name: "Remove" }).click();
      await page.getByRole("button", { name: "Remove" }).click();
    });

    await test.step("Submit updated prescription", async () => {
      await submitAndExpectSuccess(page);
    });

    await test.step("Verify removed medication shows as entered in error", async () => {
      // Wait for prescriptions API to respond after clicking tab
      await Promise.all([
        page.getByRole("tab", { name: "Medications" }).click(),
        page.waitForResponse(
          (resp) =>
            resp.url().includes("/medication/prescription/") &&
            resp.status() === 200,
        ),
      ]);
      // A removed medicine is entered in error: hidden until asked for.
      // Prescriptions are listed newest first.
      const prescriptions = page.getByRole("tabpanel", {
        name: "Prescriptions",
      });
      await prescriptions
        .getByRole("button", { name: "More Actions" })
        .first()
        .click();
      await page
        .getByRole("menuitem", { name: /Show entered in error/ })
        .click();
      await expect(prescriptions).toContainText(medicineName);
      await expect(
        prescriptions.getByText("Entered in Error").first(),
      ).toBeVisible();
    });
  });
});
