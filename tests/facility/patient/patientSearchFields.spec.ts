import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import {
  createSeededPatient,
  type SeededPatient,
} from "tests/helper/patientSeed";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The Search field selector on Search patients: what each search field finds,
// and which results ask for the year of birth before they open.

const searchBox = (page: Page) =>
  page.getByRole("combobox", { name: "Search patients", exact: true });
const searchField = (page: Page) =>
  page.getByRole("combobox", { name: "Search field", exact: true });
const resultRow = (page: Page, name: string) =>
  page.getByRole("row").filter({ hasText: name });
const verifyDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Verify Patient Identity", exact: true });
const patientCardName = (page: Page, name: string) =>
  page.getByRole("heading", { level: 5, name, exact: true });

/** The national number of an Indian E.164 number, as a user types it. */
const nationalNumber = (phone: string) => phone.slice(3);

/** Opens Search patients and waits for the facility's identifier configs. */
async function openSearch(page: Page, facilityId: string) {
  const facilityLoaded = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/v1/facility/${facilityId}/` &&
      response.ok(),
  );
  await page.goto(`/facility/${facilityId}/patients`);
  await facilityLoaded;
  await expect(
    page.getByRole("heading", { name: "Search patients", exact: true }),
  ).toBeVisible();
}

async function pickSearchField(page: Page, name: string) {
  await searchField(page).click();
  await page.getByRole("option", { name, exact: true }).click();
  await expect(searchField(page)).toHaveText(name);
}

test.describe("Search patients by field", () => {
  test("a name search finds no one without an encounter here, but the phone number does", async ({
    browser,
  }) => {
    // A patient registered elsewhere: no encounter at the fixture facility,
    // so the facility keeps no name identifier for them.
    const patient = await createSeededPatient();
    const facilityId = getFacilityId();
    // The case is about the facility's Staff.
    const context = await browser.newContext({
      storageState: "tests/.auth/staff.json",
    });
    const page = await context.newPage();
    try {
      await openSearch(page, facilityId);

      await test.step("Patient Name with the full name finds no record", async () => {
        await pickSearchField(page, "Patient Name");
        await searchBox(page).fill(patient.name);
        await expect(
          page.getByRole("heading", { name: "No Patient Records Found" }),
        ).toBeVisible();
        await expect(resultRow(page, patient.name)).toHaveCount(0);
      });

      await test.step("The phone number still finds them, without the address", async () => {
        // The page keeps the picked field; Auto recognises a phone number.
        await openSearch(page, facilityId);
        await pickSearchField(page, "Auto");
        await searchBox(page).fill(nationalNumber(patient.phone_number));
        const row = resultRow(page, patient.name);
        await expect(row).toBeVisible();
        await expect(row).not.toContainText(patient.address);
      });

      await test.step("The row asks for the year of birth before it opens", async () => {
        await resultRow(page, patient.name).click();
        const dialog = verifyDialog(page);
        await expect(dialog).toBeVisible();
        await dialog.getByPlaceholder("Year of Birth (YYYY)").fill("1990");
        await dialog
          .getByRole("button", { name: "Verify", exact: true })
          .click();
        await expect(page).toHaveURL(
          (url) => url.pathname === `/facility/${facilityId}/patients/home`,
        );
        await expect(patientCardName(page, patient.name)).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });

  test("an identifier that retrieves with the year of birth asks for it before opening", async ({
    page,
    request,
  }) => {
    // A facility of its own, so its identifier shows on no other spec's
    // registration form or search.
    const facility = await createFacility(request);
    const display = `E2E Card ${faker.string.alphanumeric(6)}`;
    const config = await apiRequest<{ id: string }>(
      "/api/v1/patient_identifier_config/",
      {
        body: {
          facility: facility.id,
          status: "active",
          config: {
            use: "secondary",
            description: "E2E card number, retrieved with the year of birth",
            system: `https://e2e.example.org/${faker.string.alphanumeric(12).toLowerCase()}`,
            required: false,
            unique: true,
            // A full value matches the pattern, so it is looked up at once.
            regex: "CARD-[0-9]{8}",
            display,
            retrieve_config: {
              retrieve_with_dob: false,
              retrieve_with_year_of_birth: true,
              retrieve_with_otp: false,
            },
          },
        },
      },
    );
    const patient: SeededPatient = await createSeededPatient();
    const cardNumber = `CARD-${faker.string.numeric(8)}`;
    await apiRequest(`/api/v1/patient/${patient.id}/update_identifier/`, {
      body: { config: config.id, value: cardNumber },
    });

    await test.step("The identifier's full value lists the patient without the address", async () => {
      await openSearch(page, facility.id);
      await pickSearchField(page, display);
      await searchBox(page).fill(cardNumber);
      const row = resultRow(page, patient.name);
      await expect(row).toBeVisible();
      await expect(row).not.toContainText(patient.address);
    });

    await test.step("A wrong year shows Verification Failed", async () => {
      await resultRow(page, patient.name).click();
      const dialog = verifyDialog(page);
      await expect(dialog).toContainText(
        "Please enter the patient's year of birth to verify their identity",
      );
      await dialog.getByPlaceholder("Year of Birth (YYYY)").fill("1985");
      await dialog.getByRole("button", { name: "Verify", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Verification Failed" }),
      ).toBeVisible();
      await expect(patientCardName(page, patient.name)).toHaveCount(0);
      await page.getByRole("button", { name: "Go Back", exact: true }).click();
      await expect(page).toHaveURL(`/facility/${facility.id}/patients`);
    });

    await test.step("The right year opens Patient Home", async () => {
      await openSearch(page, facility.id);
      await pickSearchField(page, display);
      await searchBox(page).fill(cardNumber);
      await resultRow(page, patient.name).click();
      const dialog = verifyDialog(page);
      await dialog.getByPlaceholder("Year of Birth (YYYY)").fill("1990");
      await dialog.getByRole("button", { name: "Verify", exact: true }).click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/facility/${facility.id}/patients/home` &&
          url.searchParams.get("year_of_birth") === "1990" &&
          url.searchParams.get("partial_id") === patient.id.slice(0, 5),
      );
      await expect(patientCardName(page, patient.name)).toBeVisible();
    });
  });
});
