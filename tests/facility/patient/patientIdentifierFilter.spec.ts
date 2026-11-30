import { faker } from "@faker-js/faker";
import { expect, type Locator, test } from "@playwright/test";

import {
  appliedPatientChip,
  fullPatient,
  mockPatientSearchApis,
  partialPatient,
  patientSearchBox,
  pickPatientByPhone,
  searchFacility,
  trackApiQueries,
  unknownPhone,
  verifiedPatient,
} from "tests/helper/patientSearch";

// Every list with a patient filter uses the shared patient search
// (`PatientIdentifierFilter`). Its behaviour is covered in depth by the All
// Encounters search specs; these check that each list applies the patient
// it finds, sends it to its API, and drops it when the chip is removed.

test.use({ storageState: { cookies: [], origins: [] } });

const facilityPath = `/facility/${searchFacility.id}`;
// A pharmacy: inventory pages need a location that keeps stock.
const location = {
  id: faker.string.uuid(),
  name: "Main Pharmacy",
  status: "active",
  operational_status: "O",
  form: "wa",
  inventory_usage: "store",
};
const queue = {
  id: faker.string.uuid(),
  name: "Morning queue",
  date: new Date().toISOString().slice(0, 10),
  is_primary: true,
  system_generated: false,
};
const locationPath = `${facilityPath}/locations/${location.id}`;

const lists = [
  {
    name: "Appointments",
    path: `${facilityPath}/appointments`,
    urlParam: "patient",
    apiParam: "patient",
  },
  {
    name: "Queue board",
    path: `${locationPath}/queues/${queue.id}/ongoing`,
    urlParam: "patient",
    apiParam: "patient",
  },
  {
    name: "Prescription queue",
    path: `${locationPath}/medication_requests`,
    urlParam: "patient_external_id",
    apiParam: "patient_external_id",
  },
  {
    name: "Medication returns",
    path: `${locationPath}/medication_return`,
    urlParam: "patient_external_id",
    apiParam: "patient",
  },
  {
    name: "Medication dispense",
    path: `${locationPath}/medication_dispense`,
    urlParam: "patientId",
    apiParam: "patient",
  },
  {
    name: "Service requests",
    path: `${locationPath}/service_requests`,
    urlParam: "patient",
    apiParam: "patient",
  },
  {
    name: "Accounts",
    path: `${facilityPath}/billing/account`,
    urlParam: "patient_filter",
    apiParam: "patient",
  },
  {
    name: "Invoices",
    path: `${facilityPath}/billing/invoices`,
    urlParam: "patient",
    apiParam: "patient",
  },
  {
    name: "Encounters of a class",
    path: `${facilityPath}/encounters/patients/imp`,
    urlParam: "patient_filter",
    apiParam: "patient_filter",
  },
];

test.beforeEach(async ({ page }) => {
  await mockPatientSearchApis(page);
  const api = `**/api/v1/facility/${searchFacility.id}`;
  await page.route(`${api}/location/${location.id}/`, (route) =>
    route.fulfill({ json: location }),
  );
  await page.route(`${api}/token/queue/${queue.id}/`, (route) =>
    route.fulfill({ json: queue }),
  );
});

for (const list of lists) {
  test(`${list.name} filters by a patient found by phone number`, async ({
    page,
  }) => {
    const queries = trackApiQueries(page);

    await test.step("Pick a patient found by phone number", async () => {
      await page.goto(list.path);
      await pickPatientByPhone(page);
    });

    await test.step("The list filters by the patient", async () => {
      await expect(page).toHaveURL(
        (url) =>
          url.searchParams.get(list.urlParam) === fullPatient.id &&
          url.searchParams.get("patient_name") === fullPatient.name,
      );
      await expect(appliedPatientChip(page)).toContainText(fullPatient.name);
      // One search at a time: the input stays off while the chip is applied.
      await expect(patientSearchBox(page)).not.toBeEditable();
      await expect
        .poll(() =>
          queries.some(
            (params) => params.get(list.apiParam) === fullPatient.id,
          ),
        )
        .toBe(true);
    });

    await test.step("Removing the chip drops the filter", async () => {
      await appliedPatientChip(page)
        .getByRole("button", { name: "Remove patient" })
        .click();
      await expect(page).toHaveURL(
        (url) => !url.searchParams.get(list.urlParam),
      );
      await expect(appliedPatientChip(page)).toHaveCount(0);
      await expect(patientSearchBox(page)).toBeEditable();
    });
  });
}

test("a list keeps a patient from a link and a scan replaces it", async ({
  page,
}) => {
  await test.step("Open the list with a patient in its link", async () => {
    await page.goto(
      `${facilityPath}/billing/account?patient_filter=${fullPatient.id}&patient_name=${encodeURIComponent(fullPatient.name)}`,
    );
    await expect(appliedPatientChip(page)).toContainText(fullPatient.name);
  });

  // A handheld scanner's burst into the locked input applies the scanned
  // patient instead.
  await test.step("Scan another patient", async () => {
    const scanned = faker.string.uuid();
    await patientSearchBox(page).focus();
    await page.keyboard.type(scanned);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(
      (url) => url.searchParams.get("patient_filter") === scanned,
    );
    await expect(appliedPatientChip(page)).toContainText("Scanned patient");
    await expect(appliedPatientChip(page)).toContainText("Unverified");
  });
});

test("a list filter offers no Add New Patient unless the page asks for it", async ({
  page,
}) => {
  await page.goto(`${facilityPath}/billing/account`);
  await patientSearchBox(page).pressSequentially(unknownPhone.slice(3), {
    delay: 50,
  });
  await expect(
    page.getByRole("status").filter({ hasText: "No patient found" }),
  ).toHaveText("No patient found with this Phone Number");
  await expect(page.getByRole("option")).toHaveCount(0);
});

test("a partial record is confirmed by year of birth before it filters", async ({
  page,
}) => {
  await test.step("Pick a partial record", async () => {
    await page.goto(`${facilityPath}/billing/invoices`);
    await patientSearchBox(page).pressSequentially("9876500000", {
      delay: 50,
    });
    await page.getByRole("option", { name: partialPatient.name }).click();
  });

  const year = page.getByRole("textbox", { name: /year of birth/i });

  await test.step("A wrong year of birth is refused", async () => {
    await year.fill("1985");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      /year of birth doesn't match/i,
    );
  });

  await test.step("The right year filters by the full record", async () => {
    await year.fill("1990");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get("patient") === verifiedPatient.id &&
        url.searchParams.get("patient_name") === verifiedPatient.name,
    );
    expect(page.url()).not.toContain(partialPatient.id);
  });
});

// The pharmacy sheets pick their patient with the same search.
test.describe("Pharmacy sheets", () => {
  const patientPicker = (sheet: Locator) =>
    sheet.getByRole("combobox", { name: "Select Patient", exact: true });

  test("New Dispense picks a patient and opens their Patient Home to dispense", async ({
    page,
  }) => {
    const sheet = page.getByRole("dialog", { name: "New Dispense" });

    await test.step("Open New Dispense", async () => {
      await page.goto(`${locationPath}/medication_dispense`);
      await page.getByRole("button", { name: /^new dispense/i }).click();
      await expect(
        sheet.getByRole("button", { name: "Add New Patient" }),
      ).toBeVisible();
    });

    await test.step("Pick a patient", async () => {
      await patientPicker(sheet).pressSequentially("9876543210", {
        delay: 50,
      });
      await page.getByRole("option", { name: fullPatient.name }).click();
      await expect(appliedPatientChip(page)).toContainText(fullPatient.name);
      await expect(
        sheet.getByRole("button", { name: "Add New Patient" }),
      ).toHaveCount(0);
    });

    await test.step("Proceed to their Patient Home", async () => {
      await sheet.getByRole("button", { name: "Proceed to Dispense" }).click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `${facilityPath}/patients/home` &&
          url.searchParams.get("phone_number") === fullPatient.phone_number &&
          url.searchParams.get("year_of_birth") ===
            String(fullPatient.year_of_birth) &&
          url.searchParams.get("partial_id") === fullPatient.id.slice(0, 5) &&
          url.searchParams.get("flow") === "dispense",
      );
    });
  });

  test("Create Medication Return confirms a partial record before using it", async ({
    page,
  }) => {
    // The patient has an open account, so no warning covers the sheet.
    await page.route(
      `**/api/v1/facility/${searchFacility.id}/account/**`,
      (route) =>
        route.fulfill({
          json: { count: 1, results: [{ id: faker.string.uuid() }] },
        }),
    );
    const sheet = page.getByRole("dialog", {
      name: "Create Medication Return",
    });
    const name = sheet.getByRole("textbox", { name: "Name", exact: true });

    await test.step("Pick and confirm a partial record", async () => {
      await page.goto(`${locationPath}/medication_return`);
      await page
        .getByRole("button", { name: /^create medication return/i })
        .click();
      await patientPicker(sheet).pressSequentially("9876500000", {
        delay: 50,
      });
      await page.getByRole("option", { name: partialPatient.name }).click();
      await page.getByRole("textbox", { name: /year of birth/i }).fill("1990");
      await page.getByRole("button", { name: "Verify" }).click();
    });

    // The full record, not the partial one, names the return.
    await test.step("The full record names the return", async () => {
      await expect(appliedPatientChip(page)).toContainText(
        verifiedPatient.name,
      );
      await expect(name).toHaveValue(
        `Medication Return - ${verifiedPatient.name}`,
      );
    });

    await test.step("Removing the chip clears the form", async () => {
      await appliedPatientChip(page)
        .getByRole("button", { name: "Remove patient" })
        .click();
      await expect(appliedPatientChip(page)).toHaveCount(0);
      await expect(name).toHaveCount(0);
      await expect(patientPicker(sheet)).toBeEditable();
    });
  });

  test("a scan loads the scanned patient's record", async ({ page }) => {
    const scanned = { ...fullPatient, id: faker.string.uuid() };
    await page.route(
      `**/api/v1/facility/${searchFacility.id}/account/**`,
      (route) =>
        route.fulfill({
          json: { count: 1, results: [{ id: faker.string.uuid() }] },
        }),
    );
    await page.route(`**/api/v1/patient/${scanned.id}/`, (route) =>
      route.fulfill({ json: scanned }),
    );
    await page.goto(`${locationPath}/medication_return`);
    await page
      .getByRole("button", { name: /^create medication return/i })
      .click();
    const sheet = page.getByRole("dialog", {
      name: "Create Medication Return",
    });

    // A handheld scanner types the whole code at once, then Enter.
    await patientPicker(sheet).focus();
    await page.keyboard.type(scanned.id);
    await page.keyboard.press("Enter");

    // The record, not just the scanned id, names the return.
    await expect(appliedPatientChip(page)).toContainText(scanned.name);
    await expect(
      sheet.getByRole("textbox", { name: "Name", exact: true }),
    ).toHaveValue(`Medication Return - ${scanned.name}`);
  });
});
