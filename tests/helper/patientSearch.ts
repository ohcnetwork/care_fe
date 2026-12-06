import { faker } from "@faker-js/faker";
import { expect, type Page } from "@playwright/test";

/**
 * A facility, its identifier configs and the patients the patient search
 * finds, for specs that answer every API call themselves.
 */
export const searchFacility = {
  id: faker.string.uuid(),
  name: "Test facility",
};

const identifierConfig = (display: string, system: string, regex = "") => ({
  id: faker.string.uuid(),
  status: "active",
  config: {
    display,
    system,
    regex,
    use: "usual",
    description: "",
    required: false,
    unique: true,
    retrieve_config: {
      retrieve_with_dob: false,
      retrieve_with_year_of_birth: true,
      retrieve_with_otp: false,
    },
    auto_maintained: false,
  },
});

export const phoneConfig = identifierConfig(
  "Phone Number",
  "system.care.ohc.network/patient-phone-number",
);
export const abhaConfig = identifierConfig(
  "ABHA Number",
  "abdm.gov.in/abha-number",
  "\\d{14}",
);

export const fullPatient = {
  id: faker.string.uuid(),
  name: "Ravi Kumar",
  phone_number: "+919876543210",
  year_of_birth: 1985,
  gender: "male",
};
// Partial search results carry a temporary id; only search_retrieve returns
// the record's real one.
export const partialPatient = {
  id: faker.string.uuid(),
  partial_id: "a1b2c",
  name: "Meera S",
  gender: "female",
  phone_number: "+919876500000",
};
/** A phone number no patient has. */
export const unknownPhone = "+919000000000";

export const verifiedPatient = {
  id: faker.string.uuid(),
  name: "Meera Suresh",
  phone_number: partialPatient.phone_number,
  year_of_birth: 1990,
  gender: "female",
};

const user = {
  id: faker.string.uuid(),
  first_name: "Ada",
  last_name: "Clinician",
  username: "ada",
};

/**
 * Signs in a superuser of `searchFacility` and answers every API call: the
 * patient search and its year-of-birth check, and an empty list for
 * everything else. Routes added later take precedence.
 */
export async function mockPatientSearchApis(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("care_access_token", "patient-search-test"),
  );
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/v1/users/getcurrentuser/")
      return route.fulfill({
        json: {
          ...user,
          is_superuser: true,
          facilities: [searchFacility],
          organizations: [],
          permissions: [],
          flags: [],
          preferences: {},
        },
      });
    if (pathname === `/api/v1/facility/${searchFacility.id}/`)
      return route.fulfill({
        json: {
          ...searchFacility,
          permissions: [],
          features: [],
          patient_instance_identifier_configs: [phoneConfig, abhaConfig],
          patient_facility_identifier_configs: [],
        },
      });
    // Only a phone number search, normalized to E.164, finds anyone.
    if (pathname === "/api/v1/patient/search/") {
      const { config, value } = route.request().postDataJSON();
      const results =
        config !== phoneConfig.id
          ? []
          : value === fullPatient.phone_number
            ? [fullPatient]
            : value === partialPatient.phone_number
              ? [partialPatient]
              : [];
      return route.fulfill({
        json: { partial: results[0] === partialPatient, results },
      });
    }
    if (pathname === "/api/v1/patient/search_retrieve/") {
      const body = route.request().postDataJSON();
      return body.phone_number === partialPatient.phone_number &&
        body.year_of_birth === "1990" &&
        body.partial_id === partialPatient.partial_id
        ? route.fulfill({ json: verifiedPatient })
        : route.fulfill({ status: 400, json: { detail: "No match" } });
    }
    // The appointments page only queries practitioners with a schedule.
    if (
      pathname ===
      `/api/v1/facility/${searchFacility.id}/appointments/available_users/`
    )
      return route.fulfill({ json: { users: [user] } });
    if (pathname === "/api/v1/plug_config/")
      return route.fulfill({ json: { configs: [] } });
    return route.fulfill({ json: { count: 0, results: [] } });
  });
}

/** The path and query params of each API GET request the page sends. */
export function trackApiQueries(page: Page) {
  const queries: { path: string; params: URLSearchParams }[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname.startsWith("/api/"))
      queries.push({ path: url.pathname, params: url.searchParams });
  });
  return queries;
}

/** The patient search's input on a list page. */
export const patientSearchBox = (page: Page) =>
  page.getByRole("combobox", { name: /^Search (patients|visits)$/ });

/** The chip of the applied patient. */
export const appliedPatientChip = (page: Page) =>
  page.locator('[data-slot="patient-search-applied"]');

/** Looks up `fullPatient` by phone number and picks them. */
export async function pickPatientByPhone(page: Page) {
  const search = patientSearchBox(page);
  await expect(search).toBeEditable();
  await search.pressSequentially("9876543210", { delay: 50 });
  await page.getByRole("option", { name: fullPatient.name }).click();
}

/**
 * Stops the page clock a second ahead of the page's time. On a running clock
 * that second can pass before `pauseAt` arrives, and it then throws "Cannot
 * fast-forward to the past". The failed call has already stopped the clock,
 * so a second try from a fresh reading always succeeds.
 */
async function pauseClock(page: Page) {
  for (let attempt = 0; ; attempt++) {
    const now = await page.evaluate(() => Date.now());
    try {
      await page.clock.pauseAt(new Date(now + 1000));
      return;
    } catch (error) {
      const past = String(error).includes("Cannot fast-forward to the past");
      if (!past || attempt > 0) throw error;
    }
  }
}

/**
 * Types `code`, then Enter, into the focused field the way a handheld scanner
 * does: in one burst. The patient search tells a scan from typing by the
 * gaps between key events (`useScannerBurst`, 100 ms), and a busy CI runner
 * can stretch those gaps until the scan reads as typing. The page clock,
 * which also drives `event.timeStamp`, stands still while the keys go in.
 */
export async function scanCode(page: Page, code: string) {
  await pauseClock(page);
  await page.keyboard.type(code);
  await page.keyboard.press("Enter");
  await page.clock.resume();
}
