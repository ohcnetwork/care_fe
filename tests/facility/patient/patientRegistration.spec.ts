import { expect, type Page, test } from "@playwright/test";
import {
  addressInput,
  basicsSection,
  emergencyPhoneInput,
  expectPatientHome,
  fieldError,
  fillAdditionalDetails,
  fillBasicInfo,
  fillDateOfBirth,
  fillRequiredFieldsAndSubmit,
  formatPhone,
  generatePatientData,
  nameInput,
  phoneInput,
  phoneValue,
  pincodeInput,
  registerButton,
  selectBloodGroup,
  startRegistration,
  submitRegistration,
} from "tests/helper/patientForm";
import {
  archiveTagConfig,
  createPatientTagConfig,
  createSeededPatient,
  getPatient,
} from "tests/helper/patientSeed";
import { expectToast, selectComboboxOption } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

const UNSAVED_CHANGES =
  "You have unsaved changes. Are you sure you want to leave?";

const successToast = (page: Page) =>
  page
    .locator("li[data-sonner-toast]")
    .getByText(/patient registered successfully/i);

test.describe("Patient Registration", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`/facility/${getFacilityId()}/patients`);
  });

  test("should successfully register a new patient with all required fields", async ({
    page,
  }) => {
    const patientData = generatePatientData();
    await startRegistration(page);
    const patientId = await fillRequiredFieldsAndSubmit(page, patientData);

    await expectPatientHome(page, patientData.name);
    // With the box unticked, the phone number is the emergency number too.
    const saved = await getPatient(patientId);
    expect(saved.phone_number).toBe(`+91${patientData.phoneNumber}`);
    expect(saved.emergency_phone_number).toBe(saved.phone_number);
  });

  test("should handle emergency contact information", async ({ page }) => {
    const patientData = generatePatientData();
    const emergencyPhone = `+91${patientData.emergencyContact.phoneNumber}`;
    await startRegistration(page);
    await fillBasicInfo(page, patientData);
    await fillDateOfBirth(page, patientData.dateOfBirth);

    await test.step("Enter a different emergency number", async () => {
      await expect(emergencyPhoneInput(page)).toHaveCount(0);
      await page
        .getByRole("checkbox", { name: /use a different emergency/i })
        .check();
      // The field starts with the phone number.
      await expect(emergencyPhoneInput(page)).toHaveValue(
        phoneValue(patientData.phoneNumber),
      );
      await emergencyPhoneInput(page).fill(
        patientData.emergencyContact.phoneNumber,
      );
    });

    await selectBloodGroup(page, patientData.bloodGroup);
    await fillAdditionalDetails(page, patientData);
    const patientId = await submitRegistration(page);
    await expectPatientHome(page, patientData.name);

    await test.step("The profile shows the emergency number", async () => {
      expect((await getPatient(patientId)).emergency_phone_number).toBe(
        emergencyPhone,
      );
      await page.goto(
        `/facility/${getFacilityId()}/patient/${patientId}/demography`,
      );
      await expect(page.locator("#general-info")).toContainText(
        `Emergency Contact${formatPhone(emergencyPhone)}`,
      );
    });
  });

  test("should validate phone number format", async ({ page }) => {
    await startRegistration(page);

    await test.step("Test invalid phone number", async () => {
      await nameInput(page).fill("Test Patient");
      await phoneInput(page).fill("123");
      await page.getByRole("radio", { name: "Male", exact: true }).click();

      await page.getByPlaceholder("DD", { exact: true }).fill("16");
      await page.getByPlaceholder("MM", { exact: true }).fill("06");
      await page.getByPlaceholder("YYYY", { exact: true }).fill("2009");

      await registerButton(page).click();

      await expect(fieldError(page, "Phone Number")).toHaveText(
        "Entered phone number is not valid",
      );
    });
  });

  test("requires name, sex, date of birth and address and stays on the form", async ({
    page,
  }) => {
    const patientData = generatePatientData();
    await startRegistration(page);

    await test.step("Register Patient is available only after a change", async () => {
      await expect(registerButton(page)).toBeDisabled();
      await phoneInput(page).fill(patientData.phoneNumber);
      await expect(registerButton(page)).toBeEnabled();
    });

    await test.step("Name, sex and address are required", async () => {
      await registerButton(page).click();
      // A text field never typed in shows "Required" (src/lib/zod.ts), one
      // typed in and cleared "This field is required".
      await expect(fieldError(page, "Name")).toHaveText("Required");
      await expect(fieldError(page, "Address")).toHaveText("Required");
      await expect(fieldError(page, "Sex")).toHaveText(
        "This field is required",
      );
      await expect(fieldError(page, "Phone Number")).toHaveCount(0);
      await nameInput(page).fill(patientData.name);
      await nameInput(page).clear();
      await registerButton(page).click();
      await expect(fieldError(page, "Name")).toHaveText(
        "This field is required",
      );
    });

    await test.step("The date of birth or age is required", async () => {
      await fillBasicInfo(page, patientData);
      await fillAdditionalDetails(page, patientData);
      await registerButton(page).click();
      await expect(fieldError(page, "Date of Birth/Age")).toHaveText(
        "This field is required",
      );
      await expect(fieldError(page, "Name")).toHaveCount(0);
    });

    await expect(page).toHaveURL(/\/patient\/create$/);
    await expect(successToast(page)).toHaveCount(0);
  });

  test("flags a missing date of birth together with the other missing fields", async ({
    page,
  }) => {
    test.fixme(
      true,
      "A missing date of birth is flagged only once every other field is valid (expected with the first errors): the check is a superRefine, which zod skips while fields fail (PatientRegistration.tsx:1152-1167).",
    );
    await startRegistration(page);
    await phoneInput(page).fill(generatePatientData().phoneNumber);
    await registerButton(page).click();
    await expect(fieldError(page, "Name")).toBeVisible();
    await expect(fieldError(page, "Date of Birth/Age")).toHaveText(
      "This field is required",
    );
  });

  test("validates the PIN code and refuses an empty emergency number", async ({
    page,
  }) => {
    const patientData = generatePatientData();
    await startRegistration(page);
    await fillBasicInfo(page, patientData);
    await fillDateOfBirth(page, patientData.dateOfBirth);
    await fillAdditionalDetails(page, { ...patientData, pincode: "12345" });

    await test.step("A PIN code of five digits", async () => {
      await registerButton(page).click();
      await expect(fieldError(page, "PIN Code")).toHaveText(
        "Pincode must be 6 digits",
      );
    });

    await test.step("A ticked emergency box with an empty number", async () => {
      await pincodeInput(page).fill(patientData.pincode);
      await page
        .getByRole("checkbox", { name: /use a different emergency/i })
        .check();
      await emergencyPhoneInput(page).clear();
      const create = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/v1/patient/",
      );
      await registerButton(page).click();
      // The form lets the empty number through; the server refuses it.
      expect((await create).status()).toBe(400);
      await expectToast(page, "value is not a valid phone number");
    });

    await expect(page).toHaveURL(/\/patient\/create$/);
    await expect(successToast(page)).toHaveCount(0);
  });

  test("offers the existing record when the phone number is already registered", async ({
    page,
  }) => {
    const existing = await createSeededPatient();
    const patientData = {
      ...generatePatientData(),
      phoneNumber: existing.phone_number.slice(3),
    };
    await startRegistration(page);
    await phoneInput(page).fill(patientData.phoneNumber);

    const dialog = page.getByRole("dialog", { name: "Patient Records Found" });
    const continueButton = dialog.getByRole("button", { name: "Continue" });

    await test.step("The dialog lists the patient with that number", async () => {
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(
        "It appears that there are patient records that contain the same phone number as the one you just entered.",
      );
      await expect(dialog.getByRole("table")).toContainText(existing.name);
      await expect(continueButton).toBeDisabled();
    });

    await test.step("Escape does not close it", async () => {
      await page.keyboard.press("Escape");
      await expect(dialog).toBeVisible();
    });

    await test.step("Confirm the patient is not on the list", async () => {
      await dialog
        .getByRole("radio", {
          name: "I confirm that the patient I want to create is not on the list.",
        })
        .check();
      await expect(continueButton).toBeEnabled();
      await continueButton.click();
      await expect(dialog).toHaveCount(0);
    });

    await test.step("Finish the registration", async () => {
      await fillBasicInfo(page, patientData);
      await fillDateOfBirth(page, patientData.dateOfBirth);
      await fillAdditionalDetails(page, patientData);
      // The dialog is not shown again for this form.
      await expect(dialog).toHaveCount(0);
      await submitRegistration(page);
      await expectPatientHome(page, patientData.name);
    });
  });

  test("the duplicate dialog can open Search patients with the phone number", async ({
    page,
  }) => {
    const existing = await createSeededPatient();
    await startRegistration(page);
    await phoneInput(page).fill(existing.phone_number.slice(3));

    const dialog = page.getByRole("dialog", { name: "Patient Records Found" });
    await dialog
      .getByRole("radio", {
        name: "Admit the patient record to your facility by adding the year of birth",
      })
      .check();
    await dialog.getByRole("button", { name: "Continue" }).click();

    await expect(page).toHaveURL(
      new RegExp(
        `/facility/${getFacilityId()}/patients\\?phone_number=${encodeURIComponent(existing.phone_number).replace("+", "\\+")}$`,
      ),
    );
    await expect(
      page.locator("#patient-search-results").getByText(existing.name),
    ).toBeVisible();
  });

  test("registers with a tag and opens Patient Home", async ({ page }) => {
    // The form offers only deployment-wide tags.
    const tag = await createPatientTagConfig();
    try {
      const patientData = generatePatientData();
      await startRegistration(page);
      await expect(registerButton(page)).toBeDisabled();

      await test.step("Choose a patient tag", async () => {
        await basicsSection(page)
          .getByRole("button", { name: "Add Tags" })
          .click();
        await page
          .getByRole("menu")
          .getByPlaceholder("Search tags")
          .fill(tag.display);
        await page.getByRole("menuitemcheckbox", { name: tag.display }).click();
        await page.keyboard.press("Escape");
        await expect(
          basicsSection(page).locator('[data-slot="badge"]', {
            hasText: tag.display,
          }),
        ).toBeVisible();
      });

      await fillRequiredFieldsAndSubmit(page, patientData);

      await test.step("Patient Home shows the patient with the tag", async () => {
        await expectPatientHome(page, patientData.name);
        await expect(
          page.locator('[data-slot="badge"]', { hasText: tag.display }),
        ).toBeVisible();
        await expect(page.getByText("No tags assigned")).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Manage Tags" }),
        ).toBeVisible();
      });
    } finally {
      await archiveTagConfig(tag);
    }
  });

  test("asks before leaving with unsaved changes", async ({ page }) => {
    const patientData = generatePatientData();
    await startRegistration(page);
    await nameInput(page).fill(patientData.name);

    await test.step("Dismissing the prompt stays on the form", async () => {
      const message = new Promise<string>((resolve) =>
        page.once("dialog", (prompt) => {
          resolve(prompt.message());
          void prompt.dismiss();
        }),
      );
      await page.getByRole("button", { name: "Back" }).click();
      expect(await message).toBe(UNSAVED_CHANGES);
      await expect(page).toHaveURL(/\/patient\/create$/);
      await expect(nameInput(page)).toHaveValue(patientData.name);
    });

    await test.step("Confirming leaves the form", async () => {
      page.once("dialog", (prompt) => void prompt.accept());
      await page.getByRole("button", { name: "Back" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/facility/${getFacilityId()}/patients$`),
      );
      await expect(addressInput(page)).toHaveCount(0);
    });
  });

  test("should show validation error when only first geo org level is selected", async ({
    page,
  }) => {
    const patientData = generatePatientData();
    await startRegistration(page);
    await fillBasicInfo(page, patientData);
    await fillDateOfBirth(page, patientData.dateOfBirth);
    await selectBloodGroup(page, patientData.bloodGroup);

    await test.step("Open additional details and fill only first state", async () => {
      const additionalDetailsSection = page.getByRole("button", {
        name: "Additional Details",
      });
      const additionalDetailsSectionText =
        await additionalDetailsSection.textContent();

      if (additionalDetailsSectionText?.toLowerCase().includes("optional")) {
        await additionalDetailsSection.click();
      }

      await addressInput(page).fill(patientData.address);
      await pincodeInput(page).fill(patientData.pincode);

      await registerButton(page).scrollIntoViewIfNeeded();

      // Select only the first geo org level. Pick from that combobox's own
      // popup: the blood group options can still be in the page.
      const geoRegion = page.getByRole("region", {
        name: "Additional Details",
      });
      await selectComboboxOption(geoRegion.getByRole("combobox").first());
    });

    await test.step("Submit and verify validation error", async () => {
      await registerButton(page).click();

      await expect(
        page
          .getByText(/geo organization is required when nationality is india/i)
          .first(),
      ).toBeVisible();

      // Should NOT show success toast
      await expect(successToast(page)).toBeHidden();
    });
  });

  test("should register patient with age and verify year of birth calculation and profile display", async ({
    page,
  }) => {
    const currentYear = new Date().getFullYear();
    const patientAge = 25;
    const expectedYearOfBirth = currentYear - patientAge;

    const timestamp = Date.now();
    const patientName = `Age Test Patient ${timestamp}`;
    const phoneNumber = `9${Math.floor(Math.random() * 1000000000)
      .toString()
      .padStart(9, "0")}`;

    await startRegistration(page);

    await nameInput(page).fill(patientName);
    await phoneInput(page).fill(phoneNumber);
    await page.getByRole("radio", { name: "Male", exact: true }).click();

    await page.getByRole("tab", { name: "Age" }).click();
    await page.getByPlaceholder("Age").fill(patientAge.toString());

    await expect(
      page.getByText(`Year of Birth: ${expectedYearOfBirth}`),
    ).toBeVisible();

    await selectBloodGroup(page, "A+");
    await fillAdditionalDetails(page, {
      address: "123 Test Street",
      pincode: "302020",
    });

    await submitRegistration(page);

    await page.waitForURL("**/patients/**");

    const selector = page.getByRole("button", { name: patientName });
    await expect(selector).toContainText(
      `${expectedYearOfBirth} (${patientAge}y), Male`,
    );
  });
});

test.describe("DOB timezone validation", () => {
  test.use({ timezoneId: "Asia/Kolkata" });

  // 2024-06-15T19:10:00Z == 2024-06-16 00:40:00 IST
  const FROZEN_INSTANT = new Date("2024-06-15T19:10:00Z");
  const TODAY_IST = { day: "16", month: "06", year: "2024" };
  const TOMORROW_IST = { day: "17", month: "06", year: "2024" };

  test.beforeEach(async ({ page }) => {
    const facilityId = getFacilityId();

    // Must be installed before any navigation so the app's Date.now() is
    // overridden from first render.
    await page.clock.install({ time: FROZEN_INSTANT });
    await page.clock.setFixedTime(FROZEN_INSTANT);

    await page.goto(`/facility/${facilityId}/patient/create`);
  });

  test("allows registering a newborn with today's DOB in the IST early-morning window", async ({
    page,
  }) => {
    const patientData = generatePatientData();
    await fillBasicInfo(page, patientData);
    await fillDateOfBirth(page, TODAY_IST);
    await selectBloodGroup(page, patientData.bloodGroup);
    await fillAdditionalDetails(page, patientData);
    // Resume clock before submit so API calls and toast timers work normally
    await page.clock.resume();
    await submitRegistration(page);
  });

  test("rejects a DOB that is in the future in local time", async ({
    page,
  }) => {
    const patientData = generatePatientData();
    await fillBasicInfo(page, patientData);
    await fillDateOfBirth(page, TOMORROW_IST);
    await selectBloodGroup(page, patientData.bloodGroup);
    await fillAdditionalDetails(page, patientData);
    // Resume clock before submit so form submission and toast work
    await page.clock.resume();

    await registerButton(page).click();

    await expect(
      page.getByText(/date cannot be in the future/i).first(),
    ).toBeVisible();
    await expect(successToast(page)).toBeHidden();
  });
});
