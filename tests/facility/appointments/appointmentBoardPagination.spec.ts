import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";

import {
  appliedPatientChip,
  fullPatient,
  mockPatientSearchApis,
  pickPatientByPhone,
  searchFacility,
} from "tests/helper/patientSearch";

// A board column loads its bookings 10 at a time with limit-offset requests,
// so its pages only line up if the API puts the bookings in the same order
// for every page. All bookings of a slot share their start time. Ordered by
// that alone, the database may return them in a different order for each
// page: a booking repeats on a later page and another is never returned. The
// repeated booking's card then outlives a patient filter. The appointments
// API below orders the bookings the way the database would for the
// `ordering` the board sends.

test.use({ storageState: { cookies: [], origins: [] } });

const appointmentsApi = `/api/v1/facility/${searchFacility.id}/appointments/`;

interface BookingPatient {
  id: string;
  name: string;
  gender: string;
  year_of_birth: number;
}

const slot = {
  id: faker.string.uuid(),
  start_datetime: new Date().toISOString(),
};

// Fixed ids keep the order of tied bookings, and so the overlap of the
// pages, the same on every run.
const booking = (index: number, patient: BookingPatient) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  status: "fulfilled",
  resource_type: "practitioner",
  token: null,
  tags: [],
  created_date: new Date(Date.UTC(2026, 0, 1, 9, 0, index)).toISOString(),
  token_slot: slot,
  patient,
});

type Booking = ReturnType<typeof booking>;

// Three pages of fulfilled bookings in one slot, one of them the patient's.
const names = faker.helpers
  .uniqueArray(faker.person.fullName, 40)
  .filter((name) => name !== fullPatient.name);
const bookings = Array.from({ length: 30 }, (_, index) =>
  booking(
    index,
    index === 24
      ? fullPatient
      : {
          id: faker.string.uuid(),
          name: names[index],
          gender: "female",
          year_of_birth: 1990,
        },
  ),
);

// The fields the API orders by (`ordering_fields`). Like the API, ignore any
// other field in `ordering`.
const orderingFields: Partial<Record<string, (b: Booking) => string>> = {
  token_slot__start_datetime: (b) => b.token_slot.start_datetime,
  created_date: (b) => b.created_date,
};

/**
 * Orders the bookings for one page the way the database would. SQL leaves
 * the order of rows that tie on every ordering field undefined, and the
 * Postgres top-N sort behind LIMIT/OFFSET puts them in a different order
 * depending on how many rows the page needs. Rank tied bookings by a hash of
 * their id seeded with offset + limit to match.
 */
function orderForPage(rows: Booking[], params: URLSearchParams) {
  const ordering = (params.get("ordering") ?? "")
    .split(",")
    .flatMap((field) => {
      const value = orderingFields[field.replace(/^-/, "")];
      return value ? [{ value, desc: field.startsWith("-") }] : [];
    });
  const seed = Number(params.get("offset")) + Number(params.get("limit"));
  const tieRank = (id: string) => {
    let hash = 2166136261 ^ seed;
    for (let i = 0; i < id.length; i++)
      hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    return hash >>> 0;
  };
  return [...rows].sort((a, b) => {
    for (const { value, desc } of ordering) {
      const order = value(a).localeCompare(value(b));
      if (order) return desc ? -order : order;
    }
    return tieRank(a.id) - tieRank(b.id);
  });
}

test.beforeEach(async ({ page }) => {
  await mockPatientSearchApis(page);
  await page.route(
    (url) => url.pathname === appointmentsApi,
    (route) => {
      const params = new URL(route.request().url()).searchParams;
      const patient = params.get("patient");
      const rows =
        params.get("status") === "fulfilled"
          ? bookings.filter((b) => !patient || b.patient.id === patient)
          : [];
      const offset = Number(params.get("offset"));
      const limit = Number(params.get("limit"));
      return route.fulfill({
        json: {
          count: rows.length,
          results: orderForPage(rows, params).slice(offset, offset + limit),
        },
      });
    },
  );
});

/** The patient name of each booking listed on the board. */
const listedPatients = (page: Page) =>
  page.getByRole("listitem").getByRole("heading", { level: 3 });

/** Scrolls the fulfilled column to its end until every page is loaded. */
async function loadEveryPage(page: Page) {
  const count = page
    .getByRole("heading", { level: 2, name: "Fulfilled", exact: true })
    .locator("xpath=following-sibling::span");
  await expect(async () => {
    await listedPatients(page).last().scrollIntoViewIfNeeded();
    await expect(count).toHaveText(String(bookings.length), { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
}

test("a board column lists every booking of its pages once", async ({
  page,
}) => {
  await page.goto(`/facility/${searchFacility.id}/appointments`);
  await loadEveryPage(page);
  const listed = await listedPatients(page).allTextContents();
  expect([...listed].sort()).toEqual(
    bookings.map((b) => b.patient.name).sort(),
  );
});

test("filtering the board by a patient again shows only their bookings", async ({
  page,
}) => {
  await page.goto(`/facility/${searchFacility.id}/appointments`);
  const filterByPatient = async () => {
    await pickPatientByPhone(page);
    await expect(appliedPatientChip(page)).toContainText(fullPatient.name);
    await expect(listedPatients(page)).toHaveText([fullPatient.name]);
  };

  await test.step("Load every page of the fulfilled column", () =>
    loadEveryPage(page));

  await test.step("Filter by the patient", filterByPatient);

  await test.step("Remove the patient", async () => {
    await appliedPatientChip(page)
      .getByRole("button", { name: "Remove patient" })
      .click();
    await expect(listedPatients(page)).toHaveCount(bookings.length);
  });

  // The patient's bookings are cached now, so they replace the column's
  // bookings at once, without an empty column in between.
  await test.step("Filter by the same patient again", filterByPatient);
});

test("an unscheduled user sees a practitioner prompt without board or list requests", async ({
  page,
}) => {
  await page.route("**/appointments/available_users/", (route) =>
    route.fulfill({ json: { users: [] } }),
  );
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === appointmentsApi)
      requests.push(request.url());
  });
  await page.goto(`/facility/${searchFacility.id}/appointments`);
  const prompt = page.getByText("Select a practitioner to view appointments.");
  await expect(prompt).toBeVisible();
  await page.getByRole("tab", { name: "List", exact: true }).click();
  await expect(prompt).toBeVisible();
  await expect(page.getByText("No appointments found")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("a failed column offers a retry before showing an empty result", async ({
  page,
}) => {
  let fail = true;
  await page.route(
    (url) =>
      url.pathname === appointmentsApi &&
      url.searchParams.get("status") === "booked",
    (route) =>
      fail
        ? route.fulfill({
            status: 400,
            json: { detail: "No schedules found for this resource" },
          })
        : route.fallback(),
  );
  await page.goto(`/facility/${searchFacility.id}/appointments`);
  const retry = page.getByRole("button", { name: "Try Again" });
  await expect(retry).toBeVisible();
  await expect(page.getByText("No appointments found")).toHaveCount(3);
  fail = false;
  await retry.click();
  await expect(retry).toBeHidden();
  await expect(page.getByText("No appointments found")).toHaveCount(4);
});

test("the view preference follows changes and removal in another tab", async ({
  page,
  context,
}) => {
  await page.goto(`/facility/${searchFacility.id}/appointments`);
  const board = page.getByRole("tab", { name: "Board", exact: true });
  const list = page.getByRole("tab", { name: "List", exact: true });
  await expect(board).toHaveAttribute("aria-selected", "true");
  const other = await context.newPage();
  await mockPatientSearchApis(other);
  await other.goto(`/facility/${searchFacility.id}/appointments`);
  await other.getByRole("tab", { name: "List", exact: true }).click();
  await expect(list).toHaveAttribute("aria-selected", "true");
  await other.evaluate(() => localStorage.removeItem("appointments"));
  await expect(board).toHaveAttribute("aria-selected", "true");
  await other.close();
});
