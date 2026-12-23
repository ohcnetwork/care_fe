import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { openServiceLocation } from "tests/facility/services/helpers";
import { createAccount } from "tests/helper/billing";
import { getFieldErrorMessage } from "tests/helper/error";
import { createPharmacyPatient } from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Medication return create", () => {
  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    // A patient of its own with an open account. For a patient without one
    // (the shared fixture patient's account need not be open), the sheet
    // covers the form with the "No active account found" warning.
    const patient = await createPharmacyPatient();
    await createAccount(patient.facilityId, patient.id, {
      name: `E2E Return account ${faker.string.alphanumeric(8)}`,
    });

    const pharmacyPath = await openServiceLocation(
      page,
      patient.facilityId,
      "Main Pharmacy",
      "Pharmacy",
    );
    await page.goto(`${pharmacyPath}/medication_return`);
    await page
      .getByRole("button", { name: /Create Medication Return/ })
      .click();
    const sheet = page.getByRole("dialog", {
      name: "Create Medication Return",
    });

    await test.step("Select the patient", async () => {
      await sheet
        .getByRole("combobox", { name: "Select Patient", exact: true })
        .pressSequentially(patient.phoneNumber.replace(/^\+91/, ""), {
          delay: 50,
        });
      await page.getByRole("option", { name: patient.name }).click();

      // A phone search finds a partial record: confirm the year of birth.
      await page
        .getByRole("textbox", { name: /year of birth/i })
        .fill(String(patient.yearOfBirth));
      await page.getByRole("button", { name: "Verify" }).click();
    });

    const nameField = sheet.getByRole("textbox", { name: "Name", exact: true });
    await expect(nameField).toHaveValue(/Medication Return/);
    await nameField.fill("   ");

    await sheet.getByRole("button", { name: "Create Return" }).click();

    const errorMessage = getFieldErrorMessage(nameField);
    await expect(errorMessage).toBeVisible();
    await expect(errorMessage).toHaveText("Name is required");
  });
});
