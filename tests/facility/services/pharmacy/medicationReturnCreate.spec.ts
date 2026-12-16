import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { openServiceLocation } from "tests/facility/services/helpers";
import { createAccount } from "tests/helper/billing";
import { getFieldErrorMessage } from "tests/helper/error";
import { createTestPatient } from "tests/helper/patient";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Medication return create", () => {
  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    // The seeded patients' numbers are in a reserved UK range that phone
    // search rejects, so search for a patient with a valid +91 number.
    const patientId = await createTestPatient("Medication Return");
    // Without an open account, the sheet stops on a warning dialog.
    await createAccount(getFacilityId(), patientId, {
      name: faker.finance.accountName(),
    });
    const response = await page.request.get(
      `${getApiUrl()}/api/v1/patient/${patientId}/`,
      { headers: getApiHeaders() },
    );
    await expect(response).toBeOK();
    const patient: {
      name: string;
      phone_number: string;
      year_of_birth: number;
    } = await response.json();

    const pharmacyPath = await openServiceLocation(
      page,
      getFacilityId(),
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
        .pressSequentially(patient.phone_number.replace(/^\+91/, ""), {
          delay: 50,
        });
      await page.getByRole("option", { name: patient.name }).click();

      // A phone search finds a partial record: confirm the year of birth.
      await page
        .getByRole("textbox", { name: /year of birth/i })
        .fill(String(patient.year_of_birth));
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
