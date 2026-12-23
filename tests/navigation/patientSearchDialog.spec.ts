import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import { expectDrawerBottomCoverage } from "tests/helper/drawer";
import {
  abhaConfig,
  fullPatient,
  mockPatientSearchApis,
  partialPatient,
  phoneConfig,
  scanCode,
  searchFacility,
  unknownPhone,
  verifiedPatient,
} from "tests/helper/patientSearch";

// In a facility, the header search (and Cmd/Ctrl+K) is a patient search first:
// it finds a patient as the list filters do and opens their Patient Home.
// The page's actions follow the patients.

test.use({ storageState: { cookies: [], origins: [] } });

const facilityPath = `/facility/${searchFacility.id}`;
const searchLabel = "Search patients and page actions";

const searchDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Search", exact: true });
const searchBox = (page: Page) =>
  searchDialog(page).getByRole("combobox", { name: searchLabel });

// The open dialog hides the page from the accessibility tree: read the
// header before opening it.
const headerSearch = (page: Page) =>
  page.getByRole("button", { name: searchLabel });

async function openSearch(page: Page, { navigate = true } = {}) {
  if (navigate) await page.goto(`${facilityPath}/overview`);
  await headerSearch(page).click();
  await expect(searchBox(page)).toBeFocused();
}

/** Patient Home's URL, which confirms the patient by these three values. */
function expectPatientHome(
  page: Page,
  patient: { id: string; phone_number: string; year_of_birth: number },
) {
  return expect(page).toHaveURL(
    (url) =>
      url.pathname === `${facilityPath}/patients/home` &&
      url.searchParams.get("phone_number") === patient.phone_number &&
      url.searchParams.get("year_of_birth") === String(patient.year_of_birth) &&
      url.searchParams.get("partial_id") === patient.id.slice(0, 5),
  );
}

test.beforeEach(async ({ page }) => {
  await mockPatientSearchApis(page);
});

test("finds a patient by phone number and opens their Patient Home", async ({
  page,
}) => {
  await test.step("Open the search from the header", async () => {
    await page.goto(`${facilityPath}/overview`);
    await expect(headerSearch(page)).toContainText("Search patients");
    await openSearch(page, { navigate: false });
    await expect(searchBox(page)).toHaveAttribute(
      "placeholder",
      "Patient phone or ID, or an action",
    );
  });

  // As in the list filters, Auto recognises a full phone number and lists
  // its patients at once.
  await test.step("Pick a patient found by phone number", async () => {
    await searchBox(page).pressSequentially("9876543210", { delay: 50 });
    await searchDialog(page)
      .getByRole("option", { name: fullPatient.name })
      .click();
  });

  await test.step("Their Patient Home opens", async () => {
    await expectPatientHome(page, fullPatient);
    await expect(searchDialog(page)).toBeHidden();
  });

  // The identifier that found them isn't kept for the next search.
  await test.step("The next search starts from Auto", async () => {
    await openSearch(page, { navigate: false });
    await expect(
      searchDialog(page).getByRole("combobox", { name: /^search field$/i }),
    ).toHaveText(/^auto$/i);
  });
});

test("confirms a partial record's year of birth before opening it", async ({
  page,
}) => {
  await test.step("Open the search with Cmd/Ctrl+K", async () => {
    await page.goto(`${facilityPath}/overview`);
    await expect(headerSearch(page)).toBeVisible();
    // Tests run with a Windows user agent, so the app expects Ctrl.
    await page.keyboard.press("Control+k");
    await expect(searchBox(page)).toBeFocused();
  });

  await test.step("Pick a partial record", async () => {
    await searchBox(page).pressSequentially("9876500000", { delay: 50 });
    await searchDialog(page)
      .getByRole("option", { name: partialPatient.name })
      .click();
  });

  const year = searchDialog(page).getByRole("textbox", {
    name: /year of birth/i,
  });

  await test.step("A wrong year of birth is refused", async () => {
    await year.fill("1985");
    await searchDialog(page).getByRole("button", { name: "Verify" }).click();
    await expect(searchDialog(page).getByRole("alert")).toHaveText(
      /year of birth doesn't match/i,
    );
  });

  await test.step("The right year opens the full record", async () => {
    await year.fill("1990");
    await searchDialog(page).getByRole("button", { name: "Verify" }).click();
    // The full record's id, never the partial one.
    await expectPatientHome(page, verifiedPatient);
    expect(page.url()).not.toContain(partialPatient.id);
  });
});

test("a handheld scan opens the scanned patient's page", async ({ page }) => {
  await openSearch(page);
  const scanned = faker.string.uuid();
  await scanCode(page, scanned);
  await expect(page).toHaveURL(`${facilityPath}/patient/${scanned}`);
  await expect(searchDialog(page)).toBeHidden();
});

test("a patient without a year of birth opens their page", async ({ page }) => {
  // Patient Home confirms a patient by their year of birth.
  const noYear = {
    ...fullPatient,
    id: faker.string.uuid(),
    year_of_birth: null,
  };
  await page.route("**/api/v1/patient/search/", (route) =>
    route.fulfill({ json: { partial: false, results: [noYear] } }),
  );
  await openSearch(page);
  await searchBox(page).pressSequentially("9876543210", { delay: 50 });
  await searchDialog(page).getByRole("option", { name: noYear.name }).click();
  await expect(page).toHaveURL(`${facilityPath}/patient/${noYear.id}`);
});

/**
 * Gives the facility an identifier without a format rule: it may be any
 * text, so it is offered for words too.
 */
async function addHospitalId(page: Page) {
  const hospitalId = {
    ...abhaConfig,
    id: faker.string.uuid(),
    config: { ...abhaConfig.config, display: "Hospital ID", regex: "" },
  };
  await page.route(`**/api/v1/facility/${searchFacility.id}/`, (route) =>
    route.fulfill({
      json: {
        ...searchFacility,
        permissions: [],
        features: [],
        patient_instance_identifier_configs: [phoneConfig, abhaConfig],
        patient_facility_identifier_configs: [hospitalId],
      },
    }),
  );
  return hospitalId;
}

test("a chosen identifier holds while more is typed", async ({ page }) => {
  const hospitalId = await addHospitalId(page);
  const lookups: { config: string; value: string }[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/patient/search/"))
      lookups.push(request.postDataJSON());
  });
  await openSearch(page);

  await test.step("Choose the Hospital ID row", async () => {
    await searchBox(page).pressSequentially("rith", { delay: 50 });
    await searchDialog(page)
      .getByRole("option", { name: /^hospital id rith/i })
      .click();
    await expect.poll(() => lookups.at(-1)?.value).toBe("rith");
  });

  // Not every identifier again: the same one, with the longer text.
  await test.step("More typing searches Hospital ID again", async () => {
    await searchBox(page).pressSequentially("vik", { delay: 50 });
    await expect(
      searchDialog(page).getByRole("combobox", { name: /^search field$/i }),
    ).toHaveText(/^hospital id$/i);
    await expect
      .poll(() => lookups.at(-1))
      .toMatchObject({ config: hospitalId.id, value: "rithvik" });
    await expect(
      searchDialog(page)
        .getByRole("status")
        .filter({ hasText: "No patient found" }),
    ).toHaveText("No patient found with this Hospital ID");
  });

  await test.step("The next search starts from Auto", async () => {
    await page.keyboard.press("Escape");
    await openSearch(page, { navigate: false });
    await expect(
      searchDialog(page).getByRole("combobox", { name: /^search field$/i }),
    ).toHaveText(/^auto$/i);
  });
});

test("a picked partial-search identifier searches after three letters", async ({
  page,
}) => {
  // A name has no format, so Auto can't detect it; picked, and with the
  // facility allowing partial matches, a few letters are looked up as typed.
  const patientName = {
    ...abhaConfig,
    id: faker.string.uuid(),
    config: {
      ...abhaConfig.config,
      display: "Patient Name",
      regex: "",
      retrieve_config: {
        ...abhaConfig.config.retrieve_config,
        retrieve_with_year_of_birth: false,
        retrieve_partial_search: true,
      },
    },
  };
  const rohit = { ...fullPatient, id: faker.string.uuid(), name: "Rohit John" };
  await page.route(`**/api/v1/facility/${searchFacility.id}/`, (route) =>
    route.fulfill({
      json: {
        ...searchFacility,
        permissions: [],
        features: [],
        patient_instance_identifier_configs: [phoneConfig, abhaConfig],
        patient_facility_identifier_configs: [patientName],
      },
    }),
  );
  await page.route("**/api/v1/patient/search/", (route) => {
    const { config, value } = route.request().postDataJSON();
    const results =
      config === patientName.id && /^roh/i.test(value) ? [rohit] : [];
    return route.fulfill({ json: { partial: false, results } });
  });
  const lookups: { config: string; value: string }[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/patient/search/"))
      lookups.push(request.postDataJSON());
  });
  await openSearch(page);

  await test.step("Pick Patient Name", async () => {
    await searchDialog(page)
      .getByRole("combobox", { name: /^search field$/i })
      .click();
    await page.getByRole("option", { name: "Patient Name" }).click();
    await expect(searchBox(page)).toHaveAttribute(
      "placeholder",
      "Type at least 3 letters",
    );
  });

  await test.step("Two letters still wait for a click", async () => {
    await searchBox(page).pressSequentially("ro", { delay: 50 });
    await expect(
      searchDialog(page).getByRole("option", { name: /^patient name ro$/i }),
    ).toBeVisible();
    expect(lookups).toHaveLength(0);
  });

  await test.step("The third letter lists the matching patients", async () => {
    await searchBox(page).pressSequentially("h", { delay: 50 });
    await expect
      .poll(() => lookups.at(-1))
      .toMatchObject({ config: patientName.id, value: "roh" });
    await expect(
      searchDialog(page).getByRole("option", { name: rohit.name }),
    ).toBeVisible();
  });

  await test.step("More typing searches again", async () => {
    await searchBox(page).pressSequentially("it", { delay: 50 });
    await expect.poll(() => lookups.at(-1)?.value).toBe("rohit");
    await expect(
      searchDialog(page).getByRole("option", { name: rohit.name }),
    ).toBeVisible();
  });

  // The floor holds on the way down too: no one- or two-letter query.
  await test.step("Deleting below three letters ends the lookup", async () => {
    for (let i = 0; i < 3; i++) await page.keyboard.press("Backspace");
    await expect(searchBox(page)).toHaveValue("ro");
    await expect(
      searchDialog(page).getByRole("option", { name: /^patient name ro$/i }),
    ).toBeVisible();
    await expect(
      searchDialog(page).getByRole("option", { name: rohit.name }),
    ).toBeHidden();
    expect(lookups.map((lookup) => lookup.value)).not.toContain("ro");
    expect(lookups.every((lookup) => lookup.value.length >= 3)).toBe(true);
  });
});

test("a long search stays inside the dialog", async ({ page }) => {
  await addHospitalId(page);
  await openSearch(page);
  const term = faker.string.alpha(200);
  await searchBox(page).fill(term);
  await expect(
    searchDialog(page).getByRole("option", { name: /^hospital id /i }),
  ).toBeVisible();

  // The row cuts the text short: the search keeps to the dialog's width,
  // so its Scan button stays in view.
  const dialog = (await searchDialog(page).boundingBox())!;
  const scan = (await searchDialog(page)
    .getByRole("button", { name: "Scan Patient QR Code" })
    .boundingBox())!;
  expect(scan.x + scan.width).toBeLessThanOrEqual(dialog.x + dialog.width);
});

test("lists the page's actions after the patients and runs them", async ({
  page,
}) => {
  await addHospitalId(page);
  await page.goto(`${facilityPath}/overview`);
  const sidebarToggle = page.getByRole("button", { name: "Toggle Sidebar" });
  const expanded = await sidebarToggle.getAttribute("aria-expanded");
  await openSearch(page, { navigate: false });

  const toggleSidebar = searchDialog(page).getByRole("option", {
    name: /^toggle sidebar/i,
  });

  await test.step("Before anything is typed, the actions are listed", async () => {
    await expect(toggleSidebar).toBeVisible();
  });

  await test.step("Typed text searches visits and patients before the actions", async () => {
    await searchBox(page).pressSequentially("toggle", { delay: 50 });
    const options = searchDialog(page).getByRole("option");
    await expect(options).toHaveCount(5);
    await expect(options.first()).toHaveText(/^name contains toggle/i);
    await expect(options.nth(1)).toHaveText(/^visit id contains toggle/i);
    await expect(options.nth(2)).toHaveText(/hospital id toggle/i);
    await expect(options.nth(3)).toHaveText(/^toggle sidebar/i);
    await expect(options.last()).toHaveText("Add New Patient");
  });

  await test.step("An action runs against the page", async () => {
    await toggleSidebar.click();
    await expect(searchDialog(page)).toBeHidden();
    await expect(sidebarToggle).not.toHaveAttribute(
      "aria-expanded",
      expanded ?? "",
    );
  });
});

test("always offers Add New Patient last, also when a lookup finds none", async ({
  page,
}) => {
  await openSearch(page);
  const options = searchDialog(page).getByRole("option");
  const addPatient = searchDialog(page).getByRole("option", {
    name: "Add New Patient",
  });

  await test.step("Before anything is typed, after the actions", async () => {
    await expect(options.last()).toHaveText("Add New Patient");
  });

  await test.step("After the patients found", async () => {
    await searchBox(page).pressSequentially("9876543210", { delay: 50 });
    await expect(
      searchDialog(page).getByRole("option", { name: fullPatient.name }),
    ).toBeVisible();
    await expect(options).toHaveCount(2);
    await expect(options.last()).toHaveText("Add New Patient");
  });

  await test.step("In their place when there are none", async () => {
    await searchBox(page).fill("");
    await searchBox(page).pressSequentially(unknownPhone.slice(3), {
      delay: 50,
    });
    await expect(
      searchDialog(page)
        .getByRole("status")
        .filter({ hasText: "No patient found" }),
    ).toHaveText("No patient found with this Phone Number");
    await expect(options).toHaveCount(1);
  });

  await test.step("The form starts with the number searched for", async () => {
    await addPatient.click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `${facilityPath}/patient/create` &&
        url.searchParams.get("phone_number") === unknownPhone,
    );
    await expect(searchDialog(page)).toBeHidden();
    await expect(
      page.getByRole("textbox", { name: /^phone number/i }).first(),
    ).toHaveValue(/90000\s?00000/);
  });

  await test.step("Without a phone number, the form starts empty", async () => {
    await openSearch(page);
    await searchBox(page).pressSequentially("Ravi", { delay: 50 });
    await addPatient.click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `${facilityPath}/patient/create` &&
        !url.searchParams.has("phone_number"),
    );
  });
});

test("Escape closes the search from its input or its list", async ({
  page,
}) => {
  await test.step("From the input", async () => {
    await openSearch(page);
    await page.keyboard.press("Escape");
    await expect(searchDialog(page)).toBeHidden();
  });

  await test.step("From the list", async () => {
    await openSearch(page, { navigate: false });
    const list = searchDialog(page).getByRole("listbox");
    await list.focus();
    await expect(list).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(searchDialog(page)).toBeHidden();
  });
});

test("opens as a drawer on mobile and finds a patient", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSearch(page);
  await searchBox(page).pressSequentially("9876543210", { delay: 50 });
  await searchDialog(page)
    .getByRole("option", { name: fullPatient.name })
    .click();
  await expectPatientHome(page, fullPatient);
});

test("keeps the mobile search drawer opaque below browser chrome and the keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSearch(page);
  const drawer = searchDialog(page);

  for (const { height, inset } of [
    { height: 844, inset: 0 },
    { height: 744, inset: 0 },
    { height: 744, inset: 300 },
    { height: 420, inset: 0 },
    { height: 844, inset: 0 },
  ]) {
    await page.setViewportSize({ width: 390, height });
    await expectDrawerBottomCoverage(drawer, inset);
    await expect(searchBox(page)).toBeInViewport();
    await expect(searchBox(page)).toBeFocused();
  }

  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await expectDrawerBottomCoverage(drawer, 300);
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await headerSearch(page).click();
  await expect(searchBox(page)).toBeFocused();
  await page.keyboard.press("Escape");
});

test("outside a facility, the search lists page actions only", async ({
  page,
}) => {
  await page.goto("/admin/questionnaires");
  await page.getByRole("button", { name: "Search page actions" }).click();
  await expect(page.getByPlaceholder("Search page actions")).toBeFocused();
  await expect(page.getByRole("combobox", { name: searchLabel })).toHaveCount(
    0,
  );
});

test("outside a facility, a page without actions doesn't open the search", async ({
  page,
}) => {
  const actionSearch = page.getByPlaceholder("Search page actions");

  await test.step("Cmd/Ctrl+K on the home page opens nothing", async () => {
    await page.goto("/");
    const adminDashboard = page.getByRole("link", { name: "Admin Dashboard" });
    await expect(adminDashboard).toBeVisible();
    await page.keyboard.press("Control+k");
    await expect(actionSearch).toBeHidden();
    // An open dialog would block this click.
    await adminDashboard.click();
    await expect(
      page.getByRole("button", { name: "Search page actions" }),
    ).toBeVisible();
    await expect(actionSearch).toBeHidden();
  });

  await test.step("A page with actions opens it", async () => {
    await page.keyboard.press("Control+k");
    await expect(actionSearch).toBeFocused();
  });
});
