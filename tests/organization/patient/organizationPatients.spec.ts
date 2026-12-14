import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createSeededPatient,
  leafGovtOrganizationId,
  randomPhoneNumber,
  type SeededPatient,
} from "tests/helper/patientSeed";

test.use({ storageState: "tests/.auth/user.json" });

// Governance > an organization > Patients: the patients whose area is the
// organization, searched by name or phone number, each opening a profile
// outside any facility.

const nameSearch = (page: Page) =>
  page.getByRole("textbox", { name: "Search by patient name" });
const phoneSearch = (page: Page) =>
  page.getByPlaceholder("Search by phone number");
const patientRows = (page: Page) =>
  page.getByRole("row").filter({ has: page.getByRole("cell") });

async function openOrganizationPatients(page: Page, organizationId: string) {
  await page.goto(`/organization/${organizationId}/patients`);
  await expect(
    page.getByRole("heading", { name: "Patients", exact: true }),
  ).toBeVisible();
}

/** The phone numbers the page has sent to the patient list. */
function trackPhoneSearches(page: Page) {
  const searched: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    const phone = url.searchParams.get("phone_number");
    if (url.pathname === "/api/v1/patient/" && phone) searched.push(phone);
  });
  return searched;
}

test.describe("View an organization's patients", () => {
  let organizationId: string;
  let patient: SeededPatient;

  test.beforeEach(async () => {
    organizationId = await leafGovtOrganizationId();
    patient = await createSeededPatient();
  });

  test("lists the organization's patients and opens one without a facility", async ({
    page,
  }) => {
    await test.step("The list and its columns", async () => {
      await openOrganizationPatients(page, organizationId);
      await expect(
        page.getByText("View patients associated with this organization.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.getByRole("columnheader")).toHaveText([
        "Patient",
        "Phone",
        "Gender",
        "Last Modified",
        "Actions",
      ]);
    });

    await test.step("Part of the name, in any case, finds the patient", async () => {
      const namePart = patient.name.split(" ").at(-1)!;
      await nameSearch(page).fill(namePart.toUpperCase());
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("name") === namePart.toUpperCase(),
      );
      const rows = patientRows(page);
      await expect(rows).toHaveCount(1);
      await expect(rows.getByRole("cell").nth(0)).toHaveText(
        new RegExp(`${patient.name}$`),
      );
      await expect(rows.getByRole("cell").nth(1)).toHaveText(
        new RegExp(
          `^\\+${patient.phone_number.slice(1).split("").join("\\s?")}$`,
        ),
      );
      await expect(rows.getByRole("cell").nth(2)).toHaveText("Female");
    });

    await test.step("Open shows the profile outside any facility", async () => {
      await page
        .getByRole("link", { name: `Open ${patient.name}`, exact: true })
        .click();
      await expect(page).toHaveURL(`/patient/${patient.id}`);
      const generalInfo = page.locator("#general-info");
      await expect(generalInfo).toContainText(patient.name);
      // Changing the details and booking need a facility.
      await expect(
        generalInfo.getByRole("button", { name: "Edit" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Schedule Appointment" }),
      ).toHaveCount(0);
      // Tags can still be changed.
      await expect(
        page.locator("#tags").getByRole("button", { name: "Edit" }),
      ).toBeVisible();
    });

    await test.step("Requests offers no Create Request", async () => {
      await page.getByRole("tab", { name: "Requests", exact: true }).click();
      await expect(page).toHaveURL(`/patient/${patient.id}/resource_requests`);
      await expect(
        page.getByRole("heading", { name: "Requests", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Create Request" }),
      ).toHaveCount(0);
    });
  });

  test("phone search waits for the full number and matches it exactly", async ({
    page,
  }) => {
    const searched = trackPhoneSearches(page);
    await openOrganizationPatients(page, organizationId);
    await page
      .getByRole("combobox", { name: "Search by", exact: true })
      .click();
    await page
      .getByRole("option", { name: "Phone Number", exact: true })
      .click();

    await test.step("A partial number sends no search", async () => {
      const partial = patient.phone_number.slice(3, 9);
      await phoneSearch(page).fill(partial);
      // The input groups the digits as it formats the number.
      await expect
        .poll(async () =>
          (await phoneSearch(page).inputValue()).replace(/\D/g, ""),
        )
        .toBe(partial);
      await expect(page).not.toHaveURL(/phone_number=/);
      expect(searched).toEqual([]);
    });

    await test.step("The full number lists the patient", async () => {
      await phoneSearch(page).fill(patient.phone_number.slice(3));
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("phone_number") === patient.phone_number,
      );
      const rows = patientRows(page);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(patient.name);
      expect(searched).toContain(patient.phone_number);
    });

    await test.step("A number no patient has finds no one", async () => {
      let unknown = randomPhoneNumber();
      while (unknown === patient.phone_number) unknown = randomPhoneNumber();
      await phoneSearch(page).fill(unknown.slice(3));
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("phone_number") === unknown,
      );
      await expect(
        page.getByRole("cell", { name: "No Patients Found", exact: true }),
      ).toBeVisible();
      await expect(page.getByText(patient.name)).toHaveCount(0);
    });
  });

  // Expected no Patient Home link: Patient Home lives in a facility, and the
  // hover card on this route offers none. The Actions panel links
  // `/facility/undefined/patients/home?…` instead
  // (src/components/Patient/PatientProfile.tsx:171-181).
  test.fixme("the profile outside a facility offers no Patient Home link", async ({
    page,
  }) => {
    await page.goto(`/patient/${patient.id}`);
    await expect(page.locator("#general-info")).toContainText(patient.name);
    await expect(
      page.getByRole("link", { name: "Patient Home", exact: true }),
    ).toHaveCount(0);
  });

  test("a name no patient has finds no one", async ({ page }) => {
    await openOrganizationPatients(page, organizationId);
    await nameSearch(page).fill(
      `No Such Patient ${faker.string.alphanumeric(10)}`,
    );
    await expect(
      page.getByRole("cell", { name: "No Patients Found", exact: true }),
    ).toBeVisible();
  });
});
