import { expect, type Page, test } from "@playwright/test";
import {
  fillAdditionalDetails,
  fillBasicInfo,
  generatePatientData,
  registerButton,
  submitRegistration,
} from "tests/helper/patientForm";
import { getPatient } from "tests/helper/patientSeed";
import { getFacilityId } from "tests/support/facilityId";

// The case is about the facility's Staff, who register patients.
test.use({ storageState: "tests/.auth/staff.json" });

const successToast = (page: Page) =>
  page
    .locator("li[data-sonner-toast]")
    .getByText(/patient registered successfully/i);

const ageInput = (page: Page) => page.getByPlaceholder("Age", { exact: true });

test.describe("Register a patient by age", () => {
  test("refuses an age above 120 or of 0, and registers a patient aged 120", async ({
    page,
  }) => {
    const data = generatePatientData();

    await test.step("Fill the form with the Age tab", async () => {
      await page.goto(`/facility/${getFacilityId()}/patient/create`);
      await expect(
        page.getByRole("heading", { name: "Register New Patient" }),
      ).toBeVisible();
      await fillBasicInfo(page, data);
      await page.getByRole("tab", { name: "Age", exact: true }).click();
      await fillAdditionalDetails(page, data);
    });

    // The age input's own min and max stop the submit: the browser shows
    // its message on the field, and nothing reaches the backend.
    const creates: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/v1/patient/"
      )
        creates.push(request.url());
    });
    const ageMessage = () =>
      ageInput(page).evaluate(
        (input) => (input as HTMLInputElement).validationMessage,
      );

    await test.step("121 is refused: the age must be 120 or less", async () => {
      await ageInput(page).fill("121");
      await registerButton(page).click();
      await expect(ageInput(page)).toBeFocused();
      expect(await ageMessage()).toBe(
        "Value must be less than or equal to 120.",
      );
      await expect(successToast(page)).toBeHidden();
      await expect(page).toHaveURL(/\/patient\/create$/);
    });

    await test.step("0 is refused: the age must be greater than 0", async () => {
      await ageInput(page).fill("0");
      await registerButton(page).click();
      await expect(ageInput(page)).toBeFocused();
      expect(await ageMessage()).toBe(
        "Value must be greater than or equal to 1.",
      );
      await expect(successToast(page)).toBeHidden();
      await expect(page).toHaveURL(/\/patient\/create$/);
      expect(creates).toEqual([]);
    });

    await test.step("120 is accepted", async () => {
      await ageInput(page).fill("120");
      const yearOfBirth = new Date().getFullYear() - 120;
      await expect(
        page.getByText(`Year of Birth: ${yearOfBirth}`, { exact: true }),
      ).toBeVisible();
      expect(await ageMessage()).toBe("");
      const patientId = await submitRegistration(page);
      expect((await getPatient(patientId)).year_of_birth).toBe(yearOfBirth);
    });
  });
});
