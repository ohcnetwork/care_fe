import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createFacility } from "tests/helper/facilitySeed";
import { scanCode } from "tests/helper/patientSearch";
import {
  createSeededPatient,
  type SeededPatient,
} from "tests/helper/patientSeed";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Search patients against the live backend: one search box with a field
// selector (Auto, or an identifier type) and a Scan button. The fixture
// phone number identifier asks for the year of birth before a record opens;
// an identifier without that check opens it directly.

const searchBox = (page: Page) =>
  page.getByRole("combobox", { name: "Search patients", exact: true });
const resultRow = (page: Page, name: string) =>
  page.getByRole("row").filter({ hasText: name });
const verifyDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Verify Patient Identity", exact: true });
const addNewPatient = (page: Page) =>
  page.getByRole("link", { name: /Add New Patient/ });
const resultsArea = (page: Page) => page.locator("#patient-search-results");
const patientCardName = (page: Page, name: string) =>
  page.getByRole("heading", { level: 5, name, exact: true });

/** The national number of an Indian E.164 number, as a user types it. */
const nationalNumber = (phone: string) => phone.slice(3);
/**
 * A phone number as the page shows it, grouped by its own pattern
 * ("+91 98765 43210", "+91 79 3747 5607"): the same digits, maybe spaced.
 */
const shownPhone = (phone: string) =>
  new RegExp(`^\\+${phone.slice(1).split("").join("\\s?")}$`);

/**
 * Opens Search patients and waits for the facility: the search recognises
 * a full phone number (and looks it up at once) only with the facility's
 * identifier configs loaded. Returns the names of the deployment-wide
 * identifiers the page got with the facility.
 */
async function openSearch(page: Page, facilityId: string) {
  const facilityLoaded = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/v1/facility/${facilityId}/` &&
      response.ok(),
  );
  await page.goto(`/facility/${facilityId}/patients`);
  const facility: {
    patient_instance_identifier_configs: { config: { display: string } }[];
  } = await (await facilityLoaded).json();
  await expect(
    page.getByRole("heading", { name: "Search patients", exact: true }),
  ).toBeVisible();
  return facility.patient_instance_identifier_configs.map(
    ({ config }) => config.display,
  );
}

async function searchByPhone(page: Page, patient: SeededPatient) {
  await searchBox(page).fill(nationalNumber(patient.phone_number));
  await expect(resultRow(page, patient.name)).toBeVisible();
}

test.describe("Search for a patient", () => {
  let facilityId: string;
  let patient: SeededPatient;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patient = await createSeededPatient();
  });

  test("finds a patient by phone, checks the year of birth and opens Patient Home", async ({
    page,
  }) => {
    await test.step("The page tells a user who can register patients what it does", async () => {
      await openSearch(page, facilityId);
      await expect(
        page.getByText(
          "Search for existing patients using their phone number or create a new patient record",
          { exact: true },
        ),
      ).toBeVisible();
    });

    await test.step("A full phone number lists the patient", async () => {
      await searchByPhone(page, patient);
      await expect(page.getByRole("columnheader")).toHaveText([
        "Patient Name",
        "Phone Number",
        "Gender",
        "Actions",
      ]);
      const row = resultRow(page, patient.name);
      await expect(row.getByRole("cell").nth(1)).toHaveText(
        shownPhone(patient.phone_number),
      );
      await expect(row.getByRole("cell").nth(2)).toHaveText("Female");
      // A partial record: the address stays hidden until the patient is verified.
      await expect(row).not.toContainText(patient.address);
    });

    await test.step("A year that is not 4 digits is refused", async () => {
      await resultRow(page, patient.name)
        .getByRole("button", { name: patient.name, exact: true })
        .click();
      const dialog = verifyDialog(page);
      await expect(dialog).toContainText(
        "Please enter the patient's year of birth to verify their identity",
      );
      await dialog.getByPlaceholder("Year of Birth (YYYY)").fill("19");
      await dialog.getByRole("button", { name: "Verify", exact: true }).click();
      await expectToast(page, "Please enter a valid year of birth (YYYY)");
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(`/facility/${facilityId}/patients`);
    });

    await test.step("A wrong year shows Verification Failed, and Go Back returns", async () => {
      const dialog = verifyDialog(page);
      await dialog.getByPlaceholder("Year of Birth (YYYY)").fill("1985");
      await dialog.getByRole("button", { name: "Verify", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Verification Failed" }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Please enter the correct birth year to verify the patient details.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(patientCardName(page, patient.name)).toHaveCount(0);
      await page.getByRole("button", { name: "Go Back", exact: true }).click();
      await expect(page).toHaveURL(`/facility/${facilityId}/patients`);
      await expect(searchBox(page)).toBeVisible();
    });

    await test.step("The right year opens the patient's Patient Home", async () => {
      await searchByPhone(page, patient);
      await resultRow(page, patient.name).click();
      const dialog = verifyDialog(page);
      await dialog.getByPlaceholder("Year of Birth (YYYY)").fill("1990");
      await dialog.getByRole("button", { name: "Verify", exact: true }).click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/facility/${facilityId}/patients/home` &&
          url.searchParams.get("year_of_birth") === "1990" &&
          url.searchParams.get("partial_id") === patient.id.slice(0, 5),
      );
      await expect(patientCardName(page, patient.name)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Create Encounter" }),
      ).toBeVisible();
    });
  });

  test("More Actions opens Schedule Appointment, Create Encounter and Patient Home", async ({
    page,
  }) => {
    /** Verifies the year of birth and waits for Patient Home's URL. */
    const verify = async (action: string | null) => {
      const dialog = verifyDialog(page);
      await dialog.getByPlaceholder("Year of Birth (YYYY)").fill("1990");
      await dialog.getByRole("button", { name: "Verify", exact: true }).click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/facility/${facilityId}/patients/home` &&
          url.searchParams.get("action") === action,
      );
    };
    const openMoreActions = async () => {
      await openSearch(page, facilityId);
      await searchByPhone(page, patient);
      await resultRow(page, patient.name)
        .getByRole("button", { name: "More Actions", exact: true })
        .click();
      const menu = page.getByRole("menu");
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Schedule Appointment",
        "Create Encounter",
        "Patient Home",
      ]);
      return menu;
    };

    await test.step("Create Encounter opens the encounter form on Patient Home", async () => {
      const menu = await openMoreActions();
      await menu.getByRole("menuitem", { name: "Create Encounter" }).click();
      await verify("create_encounter");
      const form = page.getByRole("dialog", {
        name: "Initiate Patient Encounter",
      });
      await expect(form).toBeVisible();
      await expect(form.getByText(patient.name, { exact: true })).toBeVisible();
    });

    await test.step("Schedule Appointment opens Book Appointment on Patient Home", async () => {
      const menu = await openMoreActions();
      await menu
        .getByRole("menuitem", { name: "Schedule Appointment" })
        .click();
      await verify("schedule");
      await expect(
        page.getByRole("dialog", { name: "Book Appointment" }),
      ).toBeVisible();
    });

    await test.step("Patient Home opens Patient Home with no form open", async () => {
      const menu = await openMoreActions();
      await menu.getByRole("menuitem", { name: "Patient Home" }).click();
      await verify(null);
      await expect(patientCardName(page, patient.name)).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });
  });

  test("the field selector searches a name once the patient has visited the facility", async ({
    page,
  }) => {
    // The facility keeps a name identifier (searched by part) for patients
    // with an encounter there.
    await createTestEncounter(facilityId, patient.id);
    const namePart = patient.name.split(" ").at(-1)!.toLowerCase();

    await openSearch(page, facilityId);
    const field = page.getByRole("combobox", {
      name: "Search field",
      exact: true,
    });
    await field.click();
    await page
      .getByRole("option", { name: "Patient Name", exact: true })
      .click();
    await expect(field).toHaveText("Patient Name");
    await expect(searchBox(page)).toHaveAttribute(
      "placeholder",
      "Type at least 3 letters",
    );

    await searchBox(page).fill(namePart);
    const row = resultRow(page, patient.name);
    await expect(row).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(2);
    // No year of birth check for a name: the full record opens directly.
    await expect(row).toContainText(patient.address);
    await row.click();
    await expect(verifyDialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(
      (url) => url.pathname === `/facility/${facilityId}/patients/home`,
    );
    await expect(patientCardName(page, patient.name)).toBeVisible();
  });

  test("a scan opens the scanned patient's profile", async ({ page }) => {
    await test.step("Scan takes the patient ID typed in the scan dialog", async () => {
      await openSearch(page, facilityId);
      await page
        .getByRole("button", { name: "Scan Patient QR Code", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Scan Patient QR Code",
        exact: true,
      });
      // The test browser has no camera, so the dialog falls back to typing.
      const idInput = dialog.getByPlaceholder("Enter the Patient ID");
      await expect(idInput).toBeVisible();
      await idInput.fill(patient.id);
      await dialog
        .getByRole("button", { name: "Continue", exact: true })
        .click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/patient/${patient.id}`,
      );
      await expectToast(page, "Patient details scanned successfully");
      await expect(
        page.locator("#general-info").getByText(patient.name, { exact: true }),
      ).toBeVisible();
    });

    await test.step("A handheld scanner's burst in the search box does the same", async () => {
      await openSearch(page, facilityId);
      await searchBox(page).focus();
      await scanCode(page, patient.id);
      await expect(page).toHaveURL(
        `/facility/${facilityId}/patient/${patient.id}`,
      );
      await expect(
        page.locator("#general-info").getByText(patient.name, { exact: true }),
      ).toBeVisible();
    });
  });

  test("a failed lookup says so, keeps registration secondary and Retry finds the patient", async ({
    page,
  }) => {
    const search = "**/api/v1/patient/search/";
    await page.route(search, (route) =>
      route.fulfill({ status: 500, json: { detail: "Server error" } }),
    );
    await openSearch(page, facilityId);
    await searchBox(page).fill(nationalNumber(patient.phone_number));
    const failure = page.getByRole("status").filter({
      hasText: "Couldn't search for patients.",
    });
    await expect(failure).toBeVisible();
    // No Add New Patient button in the results: only the plain link under the
    // search box, as while typing, so a failed search is not taken for "no
    // such patient".
    await expect(
      resultsArea(page).getByRole("link", { name: /Add New Patient/ }),
    ).toHaveCount(0);
    await expect(addNewPatient(page)).toHaveCount(1);
    await expect(resultRow(page, patient.name)).toHaveCount(0);

    await page.unroute(search);
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(resultRow(page, patient.name)).toBeVisible();
    await expect(failure).toHaveCount(0);
  });

  test("an unknown phone number offers Add New Patient with the number", async ({
    page,
  }) => {
    const unknown = `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`;
    await openSearch(page, facilityId);
    await searchBox(page).fill(nationalNumber(unknown));
    await expect(
      page.getByRole("heading", { name: "No Patient Records Found" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "No existing records found with this Patient Phone Number. Would you like to register a new patient?",
        { exact: true },
      ),
    ).toBeVisible();
    // Only the one under the empty result: the link below the box steps aside.
    await expect(addNewPatient(page)).toHaveCount(1);
    await expect(
      resultsArea(page).getByRole("link", { name: /Add New Patient/ }),
    ).toBeVisible();
    await addNewPatient(page).click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `/facility/${facilityId}/patient/create` &&
        url.searchParams.get("phone_number") === unknown,
    );
  });

  test("a user who cannot register patients sees search-only text and no Add New Patient", async ({
    browser,
  }) => {
    // A Volunteer lists patients but does not hold Can Create Patient.
    const volunteer = await createRoleUser({ role: "Volunteer" });
    const { context, page } = await newSignedInPage(browser, volunteer);
    try {
      await openSearch(page, facilityId);
      await expect(
        page.getByText(
          "Search for existing patients using their phone number",
          {
            exact: true,
          },
        ),
      ).toBeVisible();
      await expect(addNewPatient(page)).toHaveCount(0);

      await test.step("An unknown number offers no registration", async () => {
        const unknown = `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`;
        await searchBox(page).fill(nationalNumber(unknown));
        await expect(
          page.getByRole("heading", { name: "No Patient Records Found" }),
        ).toBeVisible();
        await expect(addNewPatient(page)).toHaveCount(0);
      });

      await test.step("The user still finds an existing patient", async () => {
        await searchBox(page).fill(nationalNumber(patient.phone_number));
        await expect(resultRow(page, patient.name)).toBeVisible();
        await expect(addNewPatient(page)).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });

  test("the header search (Ctrl+K) checks the year of birth and opens Patient Home", async ({
    page,
  }) => {
    const dialog = page.getByRole("dialog", { name: "Search", exact: true });
    const box = dialog.getByRole("combobox", {
      name: "Search patients and page actions",
    });

    await test.step("Open the search from any facility page", async () => {
      await page.goto(`/facility/${facilityId}/overview`);
      await expect(
        page.getByRole("button", { name: "Search patients and page actions" }),
      ).toBeVisible();
      // Tests run with a Windows user agent, so the app expects Ctrl.
      await page.keyboard.press("Control+k");
      await expect(box).toBeFocused();
    });

    await test.step("A phone number lists the patient", async () => {
      await box.pressSequentially(nationalNumber(patient.phone_number), {
        delay: 30,
      });
      await dialog.getByRole("option", { name: patient.name }).click();
    });

    const year = dialog.getByRole("textbox", { name: /year of birth/i });

    await test.step("A wrong year of birth is refused", async () => {
      await year.fill("1985");
      await dialog.getByRole("button", { name: "Verify", exact: true }).click();
      await expect(dialog.getByRole("alert")).toHaveText(
        "The year of birth doesn't match. Check it and try again.",
      );
      await expect(page).toHaveURL(`/facility/${facilityId}/overview`);
    });

    await test.step("The right year opens Patient Home", async () => {
      await year.fill("1990");
      await dialog.getByRole("button", { name: "Verify", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/facility/${facilityId}/patients/home` &&
          url.searchParams.get("partial_id") === patient.id.slice(0, 5),
      );
      await expect(patientCardName(page, patient.name)).toBeVisible();
    });
  });
});

test.describe("Search by another identifier", () => {
  test("the field selector searches an identifier that needs no year of birth", async ({
    page,
    request,
  }) => {
    // A facility of its own, so its identifier shows on no other spec's
    // registration form.
    const facility = await createFacility(request);
    const display = `E2E Hospital No ${faker.string.alphanumeric(6)}`;
    const config = await apiRequest<{ id: string }>(
      "/api/v1/patient_identifier_config/",
      {
        body: {
          facility: facility.id,
          status: "active",
          config: {
            use: "secondary",
            description: "E2E hospital number",
            system: `https://e2e.example.org/${faker.string.alphanumeric(12).toLowerCase()}`,
            required: false,
            unique: true,
            regex: "HN-[0-9]{6}",
            display,
            retrieve_config: {
              retrieve_with_dob: false,
              retrieve_with_year_of_birth: false,
              retrieve_with_otp: false,
            },
          },
        },
      },
    );
    const hospitalNumber = `HN-${faker.string.numeric(6)}`;
    const patient = await createSeededPatient();
    // A facility's identifier is set on its own, not on registration.
    await apiRequest(`/api/v1/patient/${patient.id}/update_identifier/`, {
      body: { config: config.id, value: hospitalNumber },
    });

    await test.step("Pick the identifier in the field selector", async () => {
      // The fixture's phone number is the only deployment-wide identifier,
      // but other specs make their own active for a while.
      const deploymentWide = await openSearch(page, facility.id);
      expect(deploymentWide).toContain("Patient Phone Number");
      const field = page.getByRole("combobox", {
        name: "Search field",
        exact: true,
      });
      await expect(field).toHaveText("Auto");
      await field.click();
      // The visit search's fields come first, then the identifiers.
      await expect(page.getByRole("option")).toHaveText([
        "Auto",
        "Name",
        "Visit ID",
        ...deploymentWide,
        display,
      ]);
      await page.getByRole("option", { name: display, exact: true }).click();
      await expect(field).toHaveText(display);
    });

    await test.step("An unknown value finds no one", async () => {
      await searchBox(page).fill(`HN-${faker.string.numeric(6)}`);
      await expect(
        page.getByText(
          `No existing records found with this ${display}. Would you like to register a new patient?`,
          { exact: true },
        ),
      ).toBeVisible();
    });

    await test.step("The patient's value lists the full record", async () => {
      await searchBox(page).fill(hospitalNumber);
      const row = resultRow(page, patient.name);
      await expect(row).toBeVisible();
      // A full record shows the address under the name.
      await expect(row).toContainText(patient.address);
    });

    await test.step("The row opens Patient Home without asking for the year", async () => {
      await resultRow(page, patient.name).click();
      await expect(verifyDialog(page)).toHaveCount(0);
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/facility/${facility.id}/patients/home` &&
          url.searchParams.get("year_of_birth") === "1990",
      );
      await expect(patientCardName(page, patient.name)).toBeVisible();
    });
  });
});
