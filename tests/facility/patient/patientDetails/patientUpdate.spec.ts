import { faker } from "@faker-js/faker";
import { createTestEncounter } from "tests/helper/encounter";
import {
  addressInput,
  fieldError,
  nameInput,
  phoneInput,
  phoneValue,
  pincodeInput,
  updateButton,
} from "tests/helper/patientForm";
import {
  assignUserToPatient,
  createSeededPatient,
  getPatient,
  type SeededPatient,
} from "tests/helper/patientSeed";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

const UNSAVED_CHANGES =
  "You have unsaved changes. Are you sure you want to leave?";

const generalInfo = (page: Page) => page.locator("#general-info");

async function openProfile(page: Page, facilityId: string, patientId: string) {
  await page.goto(`/facility/${facilityId}/patient/${patientId}/demography`);
  await expect(
    generalInfo(page).getByRole("heading", { name: "General Info" }),
  ).toBeVisible();
}

async function openUpdateForm(page: Page) {
  await generalInfo(page).getByRole("button", { name: "Edit" }).click();
  await expect(page).toHaveURL(/\/update\?section=general-info/);
  await expect(
    page.getByRole("heading", { name: "Update Patient Details" }),
  ).toBeVisible();
}

test.describe("Update a patient's details", () => {
  let facilityId: string;
  let patient: SeededPatient;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patient = await createSeededPatient();
    await createTestEncounter(facilityId, patient.id);
  });

  test("shows the current details and saves the changes", async ({ page }) => {
    const newName = `E2E Updated ${faker.string.alphanumeric(8)}`;
    const newAddress = faker.location.streetAddress({ useFullAddress: true });
    const newPincode = `5${faker.string.numeric(5)}`;

    await openProfile(page, facilityId, patient.id);
    await openUpdateForm(page);

    await test.step("The form shows the patient's details", async () => {
      await expect(nameInput(page)).toHaveValue(patient.name);
      await expect(
        page.getByRole("radio", { name: "Female", exact: true }),
      ).toBeChecked();
      await expect(page.getByPlaceholder("DD", { exact: true })).toHaveValue(
        "15",
      );
      await expect(page.getByPlaceholder("MM", { exact: true })).toHaveValue(
        "01",
      );
      await expect(page.getByPlaceholder("YYYY", { exact: true })).toHaveValue(
        "1990",
      );
      await expect(
        page.getByRole("combobox", { name: "Blood Group" }),
      ).toHaveText("B+");
      await expect(addressInput(page)).toHaveValue(patient.address);
      await expect(pincodeInput(page)).toHaveValue(String(patient.pincode));
      await expect(
        page.getByRole("checkbox", {
          name: "Use a different emergency contact number",
        }),
      ).not.toBeChecked();
      // Tags are changed on the profile, not on this form.
      await expect(page.getByText("Patient Tags")).toHaveCount(0);
      await expect(updateButton(page)).toBeDisabled();
    });

    await test.step("Change the name, blood group, address and PIN code", async () => {
      await nameInput(page).fill(newName);
      await expect(updateButton(page)).toBeEnabled();
      await page.getByRole("combobox", { name: "Blood Group" }).click();
      await page.getByRole("option", { name: "A-", exact: true }).click();
      await addressInput(page).fill(newAddress);
      await pincodeInput(page).fill(newPincode);
      await updateButton(page).click();
    });

    await test.step("Care saves and returns to the profile", async () => {
      await expectToast(page, "Patient Updated Successfully");
      await expect(page).toHaveURL(
        new RegExp(`/patient/${patient.id}/demography$`),
      );
      await expect(generalInfo(page)).toContainText(newName);
      await expect(generalInfo(page)).toContainText("A Negative");
      await expect(generalInfo(page)).toContainText(newAddress);
    });

    await test.step("The changes are kept after a reload", async () => {
      await page.reload();
      await expect(generalInfo(page)).toContainText(newName);
      await expect(generalInfo(page)).toContainText("A Negative");
      await expect(generalInfo(page)).toContainText(newAddress);
      await openUpdateForm(page);
      await expect(pincodeInput(page)).toHaveValue(newPincode);
      // The unchanged details stay as they were.
      await expect(
        page.getByRole("radio", { name: "Female", exact: true }),
      ).toBeChecked();
      await expect(page.getByPlaceholder("YYYY", { exact: true })).toHaveValue(
        "1990",
      );
    });
  });

  test("an age replaces the date of birth with a year of birth", async ({
    page,
  }) => {
    const age = 40;
    const yearOfBirth = new Date().getFullYear() - age;

    await test.step("Open the form of a patient with a date of birth", async () => {
      await openProfile(page, facilityId, patient.id);
      await expect(generalInfo(page)).toContainText("Date of Birth");
      await openUpdateForm(page);
    });

    await test.step("An age shows its year of birth", async () => {
      await page.getByRole("tab", { name: "Age" }).click();
      await page.getByPlaceholder("Age").fill(String(age));
      await expect(
        page.getByText(`Year of Birth: ${yearOfBirth}`),
      ).toBeVisible();
    });

    await test.step("Shift+Enter saves the form, like Update", async () => {
      await page.getByPlaceholder("Age").press("Shift+Enter");
      await expectToast(page, "Patient Updated Successfully");
      await expect(page).toHaveURL(/\/demography$/);
    });

    await test.step("The year of birth replaces the date of birth", async () => {
      await expect(generalInfo(page)).toContainText(
        `Year of Birth${yearOfBirth} (${age}y)`,
      );
      await expect(generalInfo(page)).not.toContainText("Date of Birth");
      const saved = await getPatient(patient.id);
      expect(saved.date_of_birth).toBeNull();
      expect(saved.year_of_birth).toBe(yearOfBirth);
    });
  });

  for (const { part, placeholder, value, saved } of [
    { part: "day", placeholder: "DD", value: "16", saved: "1990-01-16" },
    { part: "year", placeholder: "YYYY", value: "1991", saved: "1991-01-15" },
  ]) {
    test(`does not save the old date of birth when the ${part} is cleared`, async ({
      page,
    }) => {
      const input = page.getByPlaceholder(placeholder, { exact: true });

      await openProfile(page, facilityId, patient.id);
      await openUpdateForm(page);

      await test.step("The form asks for the date and saves nothing", async () => {
        await nameInput(page).fill(
          `E2E Updated ${faker.string.alphanumeric(8)}`,
        );
        await input.clear();
        await updateButton(page).click();
        await expect(fieldError(page, "Date of Birth/Age")).toHaveText(
          "This field is required",
        );
        await expect(page.getByPlaceholder("MM", { exact: true })).toHaveValue(
          "01",
        );
        expect((await getPatient(patient.id)).name).toBe(patient.name);
      });

      await test.step("The completed date is saved", async () => {
        await input.fill(value);
        await updateButton(page).click();
        await expectToast(page, "Patient Updated Successfully");
        expect((await getPatient(patient.id)).date_of_birth).toBe(saved);
      });
    });
  }

  test("keeps the typed date of birth when the new month has no such day", async ({
    page,
  }) => {
    const day = page.getByPlaceholder("DD", { exact: true });
    const month = page.getByPlaceholder("MM", { exact: true });
    const year = page.getByPlaceholder("YYYY", { exact: true });

    await openProfile(page, facilityId, patient.id);
    await openUpdateForm(page);

    await test.step("31 February stays on screen", async () => {
      await day.fill("31");
      await month.fill("02");
      await expect(day).toHaveValue("31");
      await expect(month).toHaveValue("02");
      await expect(year).toHaveValue("1990");
    });

    await test.step("Only the day needs correcting", async () => {
      await day.fill("28");
      await updateButton(page).click();
      await expectToast(page, "Patient Updated Successfully");
      expect((await getPatient(patient.id)).date_of_birth).toBe("1990-02-28");
    });
  });

  test("an age can be saved after clearing part of the date of birth", async ({
    page,
  }) => {
    const age = 40;

    await openProfile(page, facilityId, patient.id);
    await openUpdateForm(page);
    await page.getByPlaceholder("YYYY", { exact: true }).clear();
    await page.getByRole("tab", { name: "Age" }).click();
    await page.getByPlaceholder("Age").fill(String(age));
    await updateButton(page).click();
    await expectToast(page, "Patient Updated Successfully");
    const saved = await getPatient(patient.id);
    expect(saved.date_of_birth).toBeNull();
    expect(saved.year_of_birth).toBe(new Date().getFullYear() - age);
  });

  test("keeps the form open on invalid input", async ({ page }) => {
    const nextYear = String(new Date().getFullYear() + 1);

    await openProfile(page, facilityId, patient.id);
    await openUpdateForm(page);

    await test.step("A phone number that is not valid", async () => {
      await phoneInput(page).fill("123");
      await updateButton(page).click();
      await expect(fieldError(page, "Phone Number")).toHaveText(
        "Entered phone number is not valid",
      );
    });

    await test.step("A date of birth in the future", async () => {
      await phoneInput(page).fill(patient.phone_number.slice(3));
      await page.getByPlaceholder("YYYY", { exact: true }).fill(nextYear);
      await updateButton(page).click();
      await expect(
        page.getByText("Date cannot be in the future"),
      ).toBeVisible();
      await expect(fieldError(page, "Phone Number")).toHaveCount(0);
    });

    await test.step("Nothing was saved", async () => {
      await expect(page).toHaveURL(/\/update\?/);
      await expect(page.getByText("Patient Updated Successfully")).toBeHidden();
      expect((await getPatient(patient.id)).date_of_birth).toBe("1990-01-15");
    });
  });

  test("refuses an empty emergency phone number", async ({ page }) => {
    const emergencyPhone = page.getByRole("textbox", {
      name: /^Emergency Phone Number/,
    });

    await test.step("Clear the emergency phone number", async () => {
      await openProfile(page, facilityId, patient.id);
      await openUpdateForm(page);
      await page
        .getByRole("checkbox", {
          name: "Use a different emergency contact number",
        })
        .check();
      // The field starts with the phone number.
      await expect(emergencyPhone).toHaveValue(
        phoneValue(patient.phone_number),
      );
      await emergencyPhone.clear();
    });

    await test.step("The form lets the empty number through; the server refuses it", async () => {
      const save = page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          new URL(response.url()).pathname === `/api/v1/patient/${patient.id}/`,
      );
      await updateButton(page).click();
      expect((await save).status()).toBe(400);
      await expectToast(page, "value is not a valid phone number");
    });

    await test.step("Nothing was saved", async () => {
      await expect(page).toHaveURL(/\/update\?/);
      await expect(page.getByText("Patient Updated Successfully")).toHaveCount(
        0,
      );
      expect((await getPatient(patient.id)).emergency_phone_number).toBe(
        patient.phone_number,
      );
    });
  });

  test("asks before leaving unsaved changes and does not look for duplicates", async ({
    page,
  }) => {
    const other = await createSeededPatient();

    await openProfile(page, facilityId, patient.id);
    await openUpdateForm(page);

    await test.step("Another patient's phone number opens no duplicate dialog", async () => {
      const search = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/patient/search/",
      );
      await phoneInput(page).fill(other.phone_number.slice(3));
      await search;
      await expect(
        page.getByRole("dialog", { name: "Patient Records Found" }),
      ).toHaveCount(0);
    });

    await test.step("Back asks before leaving; dismissing stays", async () => {
      const dialog = new Promise<string>((resolve) =>
        page.once("dialog", (prompt) => {
          resolve(prompt.message());
          void prompt.dismiss();
        }),
      );
      await page.getByRole("button", { name: "Back" }).click();
      expect(await dialog).toBe(UNSAVED_CHANGES);
      await expect(page).toHaveURL(/\/update\?/);
      await expect(phoneInput(page)).toHaveValue(
        phoneValue(other.phone_number),
      );
    });

    await test.step("Confirming leaves without saving", async () => {
      page.once("dialog", (prompt) => void prompt.accept());
      await page.getByRole("button", { name: "Back" }).click();
      await expect(page).toHaveURL(/\/demography$/);
      expect((await getPatient(patient.id)).phone_number).toBe(
        patient.phone_number,
      );
    });
  });

  test("General Info has no Edit without permission to update the patient", async ({
    page,
    browser,
  }) => {
    await test.step("A Volunteer assigned to the patient sees no Edit", async () => {
      // A Volunteer can open the profile once assigned to the patient, but
      // does not hold Can Update a Patient's data.
      const volunteer = await createRoleUser({ role: "Volunteer" });
      await assignUserToPatient(patient.id, volunteer.id, "Volunteer");
      const { context, page: volunteerPage } = await newSignedInPage(
        browser,
        volunteer,
      );
      try {
        await openProfile(volunteerPage, facilityId, patient.id);
        await expect(generalInfo(volunteerPage)).toContainText(patient.name);
        await expect(
          generalInfo(volunteerPage).getByRole("button", { name: "Edit" }),
        ).toHaveCount(0);
      } finally {
        await context.close();
      }
    });

    await test.step("The profile opened without a facility has no Edit", async () => {
      await page.goto(`/patient/${patient.id}/demography`);
      await expect(generalInfo(page)).toContainText(patient.name);
      await expect(
        generalInfo(page).getByRole("button", { name: "Edit" }),
      ).toHaveCount(0);
    });
  });
});
