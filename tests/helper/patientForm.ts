/**
 * Helpers for the patient registration form (Register New Patient) and the
 * update form (Update Patient Details), which share one component
 * (`src/components/Patient/PatientRegistration.tsx`).
 */
import { faker } from "@faker-js/faker";
import {
  expect,
  type Locator,
  type Page,
  type Response,
  test,
} from "@playwright/test";
import { parsePhoneNumberWithError } from "libphonenumber-js";
import { selectComboboxOption } from "tests/helper/ui";

/** Random data for every field of the registration form. */
export function generatePatientData() {
  return {
    name: faker.person.fullName(),
    phoneNumber: `${faker.helpers.arrayElement([7, 8, 9])}${faker.string.numeric(9)}`,
    gender: faker.helpers.arrayElement([
      "Male",
      "Female",
      "Transgender",
      "Non-binary",
    ]),
    dateOfBirth: {
      day: faker.number.int({ min: 1, max: 28 }).toString().padStart(2, "0"),
      month: faker.number.int({ min: 1, max: 12 }).toString().padStart(2, "0"),
      year: faker.number.int({ min: 1950, max: 2009 }).toString(),
    },
    bloodGroup: faker.helpers.arrayElement([
      "A+",
      "A-",
      "B+",
      "B-",
      "O+",
      "O-",
      "AB+",
      "AB-",
    ]),
    pincode: `${faker.number.int({ min: 1, max: 9 })}${faker.string.numeric(5)}`,
    address: faker.location.streetAddress({ useFullAddress: true }),
    emergencyContact: {
      name: faker.person.fullName(),
      phoneNumber: `${faker.helpers.arrayElement([7, 8, 9])}${faker.string.numeric(9)}`,
    },
  };
}

export type PatientData = ReturnType<typeof generatePatientData>;

/** Opens Register New Patient from Search patients with Shift+Enter. */
export async function startRegistration(page: Page) {
  await page
    .getByRole("combobox", { name: "Search patients", exact: true })
    .press("Shift+Enter");
  await expect(
    page.getByRole("heading", { name: "Register New Patient" }),
  ).toBeVisible();
}

export function nameInput(page: Page): Locator {
  return page.getByRole("textbox", { name: /name.*\*/i });
}

export function phoneInput(page: Page): Locator {
  return page.getByRole("textbox", { name: /^phone number.*\*/i });
}

export function emergencyPhoneInput(page: Page): Locator {
  return page.getByRole("textbox", { name: /^emergency phone number/i });
}

export function addressInput(page: Page): Locator {
  return page.getByRole("textbox", { name: /^address/i });
}

export function pincodeInput(page: Page): Locator {
  return page.getByRole("spinbutton", { name: "PIN Code" });
}

export function registerButton(page: Page): Locator {
  return page.getByRole("button", { name: /register patient/i });
}

export function updateButton(page: Page): Locator {
  return page.getByRole("button", { name: /^update/i });
}

/**
 * The validation message of the form field whose label starts with
 * `label` ("Name", "Sex", "Date of Birth/Age", …): the message of that field
 * only, not of a field nested in it.
 */
export function fieldError(scope: Page | Locator, label: string): Locator {
  // A `has` locator is matched inside each candidate, so build it from the page.
  const page = "page" in scope ? scope.page() : scope;
  return scope
    .locator('[data-slot="form-item"]')
    .filter({
      has: page.locator('[data-slot="form-label"]', {
        hasText: new RegExp(`^${escapeRegExp(label)}`),
      }),
    })
    .locator(':scope > [data-slot="form-message"]');
}

/** The patient basics section (name, phone, sex, date of birth, …). */
export function basicsSection(page: Page): Locator {
  return page.getByRole("region", { name: /Patient Basics/ });
}

/** The additional details section (address, area, deceased status, …). */
export function additionalDetailsSection(page: Page): Locator {
  return page.getByRole("region", { name: /Additional Details/ });
}

/**
 * The "Mark as deceased" checkbox. It has no accessible name (its text is
 * not a label), so it is found in the Deceased Status box.
 */
export function deceasedCheckbox(page: Page): Locator {
  return page
    .getByText("Deceased Status", { exact: true })
    .locator("xpath=..")
    .getByRole("checkbox");
}

/** The "Date and Time of Death" input (a datetime-local input). */
export function deathTimeInput(page: Page): Locator {
  return page
    .getByText("Deceased Status", { exact: true })
    .locator("xpath=..")
    .locator('input[type="datetime-local"]');
}

export async function fillBasicInfo(
  page: Page,
  data: { name: string; phoneNumber: string; gender: string },
) {
  await test.step("Fill patient basic information", async () => {
    await nameInput(page).fill(data.name);
    await phoneInput(page).fill(data.phoneNumber);
    await page.getByRole("radio", { name: data.gender, exact: true }).click();
  });
}

export async function fillDateOfBirth(
  page: Page,
  dob: { day: string; month: string; year: string },
) {
  await test.step("Fill date of birth", async () => {
    await page.getByPlaceholder("DD", { exact: true }).fill(dob.day);
    await page.getByPlaceholder("MM", { exact: true }).fill(dob.month);
    await page.getByPlaceholder("YYYY", { exact: true }).fill(dob.year);
  });
}

export async function selectBloodGroup(page: Page, bloodGroup: string) {
  await test.step("Select blood group", async () => {
    await page.getByRole("combobox", { name: /blood group/i }).click();
    await page.getByRole("option", { name: bloodGroup, exact: true }).click();
  });
}

/**
 * Fills the "Additional Details" section: address, PIN code, and every
 * level of the area.
 */
export async function fillAdditionalDetails(
  page: Page,
  data: { address: string; pincode: string },
) {
  await test.step("Fill additional details", async () => {
    const additionalDetailsSection = page.getByRole("button", {
      name: "Additional Details",
    });
    const additionalDetailsSectionText =
      await additionalDetailsSection.textContent();

    if (additionalDetailsSectionText?.toLowerCase().includes("optional")) {
      await additionalDetailsSection.click();
    }

    await addressInput(page).fill(data.address);
    await pincodeInput(page).fill(data.pincode);

    await registerButton(page).scrollIntoViewIfNeeded();

    // Geo org levels cascade: selecting an organization with children adds
    // the next level's combobox in the same render, so once a pick's popup
    // has closed the count of comboboxes is final for that pick.
    const geoRegion = page.getByRole("region", { name: "Additional Details" });
    const comboboxes = geoRegion.getByRole("combobox");
    for (let filled = 0; filled < (await comboboxes.count()); filled++) {
      await selectComboboxOption(comboboxes.nth(filled));
    }
  });
}

const isPatientCreate = (response: Response) =>
  response.request().method() === "POST" &&
  new URL(response.url()).pathname === "/api/v1/patient/";

/** Waits for the patient create request; returns the new patient's id. */
export function waitForPatientCreate(page: Page): Promise<string> {
  return page.waitForResponse(isPatientCreate).then(async (response) => {
    expect(response.status(), "patient create response").toBe(200);
    return ((await response.json()) as { id: string }).id;
  });
}

/** Care's answer to a registration that meets another patient's. */
const PATIENT_CREATE_LOCKED =
  "Patient creation failed, try again after a while";

/**
 * Submits the registration form, checks the success message, and returns
 * the new patient's id.
 */
export async function submitRegistration(page: Page): Promise<string> {
  return test.step("Submit patient registration", async () => {
    // Care creates one patient at a time and refuses a registration that
    // meets another one with "try again after a while"; specs running in
    // parallel create patients all the time. The form keeps its answers, so
    // save again after a pause, as the message says.
    let created: Response | undefined;
    await expect(async () => {
      const response = page.waitForResponse(isPatientCreate);
      await registerButton(page).click();
      created = await response;
      if (created.status() === 400) {
        expect(await created.text()).not.toContain(PATIENT_CREATE_LOCKED);
      }
    }).toPass({ intervals: [500, 1_000, 2_000], timeout: 30_000 });
    expect(created!.status(), "patient create response").toBe(200);
    const patientId = ((await created!.json()) as { id: string }).id;
    await expect(
      page
        .locator("li[data-sonner-toast]")
        .getByText(/patient registered successfully/i),
    ).toBeVisible();
    return patientId;
  });
}

/**
 * Fills all standard required fields and submits. Returns the new patient's
 * id. Useful for tests where registration is setup, not the focus.
 */
export async function fillRequiredFieldsAndSubmit(
  page: Page,
  data: PatientData,
): Promise<string> {
  await fillBasicInfo(page, data);
  await fillDateOfBirth(page, data.dateOfBirth);
  await selectBloodGroup(page, data.bloodGroup);
  await fillAdditionalDetails(page, data);
  return submitRegistration(page);
}

/** A phone number in E.164 as the app shows it, e.g. "+91 98765 43210". */
export function formatPhone(phone: string): string {
  return parsePhoneNumberWithError(phone).formatInternational();
}

/**
 * Matches a phone input's value: the input formats the number, so allow
 * spaces between the digits of the national number ("9876543210" or
 * "+919876543210").
 */
export function phoneValue(phone: string): RegExp {
  return new RegExp(`${phone.slice(-10).split("").join("\\s*")}$`);
}

/** Escapes a string for use in a RegExp. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Asserts Patient Home opened for the patient after a registration. */
export async function expectPatientHome(page: Page, patientName: string) {
  await expect(page).toHaveURL(/\/patients\/home\?/);
  await expect(
    page.getByRole("button", {
      name: new RegExp(`^${escapeRegExp(patientName)}`),
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Create Encounter/ }),
  ).toBeVisible();
}
