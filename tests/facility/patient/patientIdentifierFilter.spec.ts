import { faker } from "@faker-js/faker";
import { expect, type Locator, test } from "tests/test";

import {
  abhaConfig,
  appliedPatientChip,
  fullPatient,
  mockPatientSearchApis,
  partialPatient,
  patientSearchBox,
  phoneConfig,
  pickPatientByPhone,
  scanCode,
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
    apiPath: `/api/v1/facility/${searchFacility.id}/appointments/`,
    apiParam: "patient",
  },
  {
    name: "Queue board",
    path: `${locationPath}/queues/${queue.id}/ongoing`,
    urlParam: "patient",
    apiPath: `/api/v1/facility/${searchFacility.id}/token/queue/${queue.id}/token/`,
    apiParam: "patient",
  },
  {
    name: "Prescription queue",
    path: `${locationPath}/medication_requests`,
    urlParam: "patient_external_id",
    apiPath: `/api/v1/facility/${searchFacility.id}/medication_prescription/summary/`,
    apiParam: "patient_external_id",
  },
  {
    name: "Medication returns",
    path: `${locationPath}/medication_return`,
    urlParam: "patient_external_id",
    apiPath: `/api/v1/facility/${searchFacility.id}/order/delivery/`,
    apiParam: "patient",
  },
  {
    name: "Medication dispense",
    path: `${locationPath}/medication_dispense`,
    urlParam: "patientId",
    apiPath: `/api/v1/facility/${searchFacility.id}/order/dispense/`,
    apiParam: "patient",
  },
  {
    name: "Service requests",
    path: `${locationPath}/service_requests`,
    urlParam: "patient",
    apiPath: `/api/v1/facility/${searchFacility.id}/service_request/`,
    apiParam: "patient",
  },
  {
    name: "Accounts",
    path: `${facilityPath}/billing/account`,
    urlParam: "patient_filter",
    apiPath: `/api/v1/facility/${searchFacility.id}/account/`,
    apiParam: "patient",
  },
  {
    name: "Invoices",
    path: `${facilityPath}/billing/invoices`,
    urlParam: "patient",
    apiPath: `/api/v1/facility/${searchFacility.id}/invoice/`,
    apiParam: "patient",
  },
  {
    name: "Encounters of a class",
    path: `${facilityPath}/encounters/patients/imp`,
    urlParam: "patient_filter",
    apiPath: "/api/v1/encounter/",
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

test("Search Patients keeps the selected patient's appointment action after an identifier lookup", async ({
  page,
}) => {
  // Both identifiers match: explicitly choosing the phone row must keep its
  // lookup active after the suggestions close and focus moves to the table.
  await page.route(`**/api/v1/facility/${searchFacility.id}/`, (route) =>
    route.fulfill({
      json: {
        ...searchFacility,
        permissions: [],
        features: [],
        patient_instance_identifier_configs: [phoneConfig],
        patient_facility_identifier_configs: [
          { ...abhaConfig, config: { ...abhaConfig.config, regex: "\\d{10}" } },
        ],
      },
    }),
  );
  await page.goto(`${facilityPath}/patients`);
  const search = patientSearchBox(page);
  await expect(search).toBeFocused();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  const register = page.getByRole("link", { name: /add new patient/i });
  await expect(register).toHaveAttribute(
    "href",
    `${facilityPath}/patient/create`,
  );
  await search.fill(fullPatient.phone_number);
  await expect(
    page.getByRole("row", { name: new RegExp(fullPatient.name) }),
  ).toBeVisible();
  await search.fill("9876500000");
  await expect(
    page.getByRole("option", { name: /^ABHA Number/i }),
  ).toBeVisible();
  await search.press("Escape");
  await expect(register).toHaveAttribute(
    "href",
    `${facilityPath}/patient/create?${new URLSearchParams({ phone_number: partialPatient.phone_number })}`,
  );
  await search.press("ArrowDown");
  await page.getByRole("option", { name: /^phone number/i }).click();
  await page
    .getByRole("row", { name: new RegExp(partialPatient.name) })
    .getByRole("button", { name: "Schedule Appointment" })
    .click();

  const verification = page.getByRole("dialog");
  await verification.getByRole("textbox").fill("1990");
  await verification.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === `${facilityPath}/patients/home` &&
      url.searchParams.get("action") === "schedule" &&
      url.searchParams.get("partial_id") === partialPatient.partial_id &&
      url.searchParams.get("config") === phoneConfig.id &&
      url.searchParams.get("value") === partialPatient.phone_number,
  );
});

test("Search Patients starts from a linked phone number and uses the edited number for registration", async ({
  page,
}) => {
  await page.goto(
    `${facilityPath}/patients?${new URLSearchParams({ phone_number: fullPatient.phone_number })}`,
  );
  await expect(
    page.getByRole("row", { name: new RegExp(fullPatient.name) }),
  ).toBeVisible();
  const search = patientSearchBox(page);
  await expect(search).toHaveValue(fullPatient.phone_number);
  await search.fill(unknownPhone);
  await expect(
    page.getByRole("heading", { name: /no patient record/i }),
  ).toBeVisible();
  const register = page.getByRole("link", { name: /add new patient/i });
  await expect(register).toHaveCount(1);
  await expect(page.locator("#patient-search-results")).toContainText(
    "Add New Patient",
  );
  await search.press("Shift+Enter");
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === `${facilityPath}/patient/create` &&
      url.searchParams.get("phone_number") === unknownPhone,
  );
});

test("Search Patients keeps handheld scans working in a linked phone field", async ({
  page,
}) => {
  await page.goto(
    `${facilityPath}/patients?${new URLSearchParams({ phone_number: fullPatient.phone_number })}`,
  );
  await expect(
    page.getByRole("row", { name: new RegExp(fullPatient.name) }),
  ).toBeVisible();
  await patientSearchBox(page).focus();
  await scanCode(page, fullPatient.id);
  await expect(page).toHaveURL(`${facilityPath}/patient/${fullPatient.id}`);
});

test("Search Patients keeps registration secondary when lookup fails and lets staff retry", async ({
  page,
}) => {
  const api = "**/api/v1/patient/search/";
  await page.route(api, (route) =>
    route.fulfill({ status: 400, json: { detail: "Search unavailable" } }),
  );
  await page.goto(`${facilityPath}/patients`);
  // A phone is looked up as it's typed only once the facility's identifier
  // configs are in the filter (typed before, it waits to be picked from the
  // menu). They are listed as fields in the field selector.
  const field = page.getByRole("combobox", {
    name: "Search field",
    exact: true,
  });
  await field.click();
  await expect(
    page.getByRole("option", { name: phoneConfig.config.display, exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(field).toHaveText("Auto");
  await patientSearchBox(page).fill(fullPatient.phone_number);
  const results = page.locator("#patient-search-results");
  const retry = results.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await expect(
    results.getByRole("link", { name: /add new patient/i }),
  ).toHaveCount(0);
  await page.unroute(api);
  await retry.click();
  await expect(
    results.getByRole("row", { name: new RegExp(fullPatient.name) }),
  ).toBeVisible();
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
      // The list's own request, not any other, carries the patient.
      await expect
        .poll(() =>
          queries.some(
            ({ path, params }) =>
              path === list.apiPath &&
              params.get(list.apiParam) === fullPatient.id,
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
    await scanCode(page, scanned);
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
  const lookup = page.waitForRequest((request) =>
    request.url().endsWith("/api/v1/patient/search/"),
  );
  await patientSearchBox(page).pressSequentially(unknownPhone.slice(3), {
    delay: 50,
  });
  // The number is looked up by phone, normalized, and no one has it.
  expect((await lookup).postDataJSON()).toMatchObject({
    config: phoneConfig.id,
    value: unknownPhone,
  });
  await expect(
    page.getByRole("status").filter({ hasText: "No patient found" }),
  ).toHaveText("No patient found with this Phone Number");
  await expect(page.getByRole("option")).toHaveCount(0);
});

test("a failed lookup says so and can be retried", async ({ page }) => {
  // The first search fails; the next is answered as usual.
  let failed = false;
  await page.route("**/api/v1/patient/search/", (route) => {
    if (failed) return route.fallback();
    failed = true;
    return route.fulfill({ status: 500, json: { detail: "Server error" } });
  });
  await page.goto(`${facilityPath}/billing/account`);
  const failure = page
    .getByRole("status")
    .filter({ hasText: "Couldn't search for patients." });

  await test.step("The failure isn't shown as no patient found", async () => {
    await patientSearchBox(page).pressSequentially("9876543210", {
      delay: 50,
    });
    await expect(failure).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "No patient found" }),
    ).toHaveCount(0);
  });

  await test.step("Retry finds the patient", async () => {
    await failure.getByRole("button", { name: "Retry" }).click();
    await page.getByRole("option", { name: fullPatient.name }).click();
    await expect(appliedPatientChip(page)).toContainText(fullPatient.name);
  });
});

test("only a field picked from the selector is kept for the next search", async ({
  page,
}) => {
  const field = page.getByRole("combobox", { name: /^search field$/i });

  await test.step("A patient found in Auto leaves it on Auto", async () => {
    await page.goto(`${facilityPath}/billing/account`);
    await pickPatientByPhone(page);
    await appliedPatientChip(page)
      .getByRole("button", { name: "Remove patient" })
      .click();
    await expect(field).toHaveText(/^auto$/i);
  });

  await test.step("A field picked from the selector is kept", async () => {
    await field.click();
    await page.getByRole("option", { name: "ABHA Number" }).click();
    await expect(field).toHaveText(/^abha number$/i);
    await page.reload();
    await expect(field).toHaveText(/^abha number$/i);
  });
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

    await patientPicker(sheet).focus();
    await scanCode(page, scanned.id);

    // The record, not just the scanned id, names the return.
    await expect(appliedPatientChip(page)).toContainText(scanned.name);
    await expect(
      sheet.getByRole("textbox", { name: "Name", exact: true }),
    ).toHaveValue(`Medication Return - ${scanned.name}`);
  });
});
