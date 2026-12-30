import { faker } from "@faker-js/faker";
import { adminDisplayName } from "tests/helper/appointments";
import { createTestEncounter } from "tests/helper/encounter";
import { createThreadViaApi } from "tests/helper/notes";
import {
  assignUserToPatient,
  createSeededPatient,
  type SeededPatient,
} from "tests/helper/patientSeed";
import {
  createRoleUser,
  facilityOrganizationIdByName,
  newSignedInPage,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Locator, type Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

// The patient's profile (`/facility/:id/patient/:id`): the Demography tab,
// the Actions panel, and the tabs each user's permissions on the patient
// allow.

const ALL_TABS = [
  "Demography",
  "Appointments",
  "Encounters",
  "Updates",
  "Referrals",
  "Requests",
  "Users",
  "Notes",
  "Files",
  "Accounts",
  "Clinical History",
];

const profileTabs = (page: Page) =>
  page.getByRole("navigation").getByRole("tab");
const section = (page: Page, id: string) => page.locator(`#${id}`);
/** The value under a label in a Demography section. */
const detail = (scope: Locator, label: string) =>
  scope
    .getByText(label, { exact: true })
    .locator("xpath=following-sibling::*[1]");
/**
 * A phone number as the page shows it, grouped by its own pattern
 * ("+91 98765 43210", "+91 79 3747 5607"): the same digits, maybe spaced.
 */
const shownPhone = (phone: string) =>
  new RegExp(`^\\+${phone.slice(1).split("").join("\\s?")}$`);

async function openProfile(page: Page, facilityId: string, patientId: string) {
  await page.goto(`/facility/${facilityId}/patient/${patientId}`);
}

test.describe("View a patient's profile", () => {
  let facilityId: string;
  let patient: SeededPatient;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patient = await createSeededPatient();
  });

  test("Demography and the Actions panel show the patient's details", async ({
    page,
    request,
  }) => {
    await openProfile(page, facilityId, patient.id);
    const generalInfo = section(page, "general-info");

    await test.step("The header, tabs and actions", async () => {
      await expect(
        generalInfo.getByRole("heading", { name: "General Info" }),
      ).toBeVisible();
      await expect(profileTabs(page)).toHaveText(ALL_TABS);
      await expect(
        page.getByRole("tab", { name: "Demography", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        page.getByRole("button", { name: "Schedule Appointment", exact: true }),
      ).toBeVisible();
    });

    await test.step("General Info lists the registered details", async () => {
      await expect(detail(generalInfo, "Full Name")).toHaveText(patient.name);
      const phone = detail(generalInfo, "Phone Number");
      await expect(
        phone.getByRole("link", { name: shownPhone(patient.phone_number) }),
      ).toHaveAttribute("href", `tel:${patient.phone_number}`);
      await expect(
        phone.getByRole("link", { name: "Chat on WhatsApp" }),
      ).toHaveAttribute(
        "href",
        `https://wa.me/${patient.phone_number.slice(1)}`,
      );
      await expect(detail(generalInfo, "Date of Birth")).toContainText(
        "15 Jan 1990",
      );
      await expect(detail(generalInfo, "Sex")).toHaveText("Female");
      await expect(detail(generalInfo, "Blood Group")).toHaveText("B Positive");
      await expect(
        detail(generalInfo, "Emergency Contact").getByRole("link", {
          name: shownPhone(patient.phone_number),
        }),
      ).toBeVisible();
      await expect(
        detail(generalInfo, "Current Address and Route to Home"),
      ).toContainText(patient.address);
      await expect(detail(generalInfo, "Permanent Address")).toContainText(
        patient.permanent_address,
      );
      await expect(
        generalInfo.getByRole("button", { name: "Edit" }),
      ).toBeVisible();
    });

    await test.step("Identifiers and tags", async () => {
      // Identifiers Care keeps up to date itself (the phone number) are not
      // listed; the patient has no other.
      const identifiers = section(page, "identifiers");
      await expect(
        identifiers.getByRole("heading", { name: "Identifiers" }),
      ).toBeVisible();
      await expect(
        identifiers.getByText("Patient Phone Number", { exact: true }),
      ).toHaveCount(0);
      const tags = section(page, "tags");
      await expect(
        tags.getByRole("heading", { name: "Patient Tags" }),
      ).toBeVisible();
      await expect(tags.getByRole("button", { name: "Edit" })).toBeVisible();
    });

    await test.step("The Actions panel links Patient Home and names the authors", async () => {
      const patientHome = page.getByRole("link", {
        name: "Patient Home",
        exact: true,
      });
      const href = new URL(
        (await patientHome.getAttribute("href"))!,
        "http://care.test",
      );
      expect(href.pathname).toBe(`/facility/${facilityId}/patients/home`);
      expect(Object.fromEntries(href.searchParams)).toEqual({
        phone_number: patient.phone_number,
        year_of_birth: "1990",
        partial_id: patient.id.slice(0, 5),
      });
      // Each label holds the author's name.
      const admin = await adminDisplayName(request);
      const authors = page.locator("#actions");
      await expect(authors).toContainText(`Last updated by${admin}`);
      await expect(authors).toContainText(`Patient profile created by${admin}`);
    });
  });

  test("a user with no role on the patient sees Patient Not Found", async ({
    browser,
  }) => {
    // A doctor of a department that has no part in the patient's care.
    await createTestEncounter(facilityId, patient.id);
    const doctor = await createRoleUser({
      role: "Doctor",
      facilityOrganizationId: await facilityOrganizationIdByName("Laboratory"),
    });
    const { context, page } = await newSignedInPage(browser, doctor);
    try {
      await test.step("The profile shows Patient Not Found and no details", async () => {
        await openProfile(page, facilityId, patient.id);
        await expect(
          page.getByText("Patient not found or not accessible", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(profileTabs(page)).toHaveCount(0);
        await expect(page.getByText(patient.name)).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });

  test("a staff user with an open encounter in their department sees the clinical tabs", async ({
    browser,
  }) => {
    const department = await facilityOrganizationIdByName("General Medicine");
    await createTestEncounter(facilityId, patient.id, {
      organizations: [department],
    });
    const discussion = `Discussion ${faker.string.alphanumeric(8)}`;
    await createThreadViaApi(patient.id, discussion);
    const staff = await createRoleUser({
      role: "Staff",
      facilityOrganizationId: department,
    });
    const { context, page } = await newSignedInPage(browser, staff);
    try {
      await test.step("The profile shows every tab", async () => {
        await openProfile(page, facilityId, patient.id);
        await expect(
          detail(section(page, "general-info"), "Full Name"),
        ).toHaveText(patient.name);
        await expect(profileTabs(page)).toHaveText(ALL_TABS);
      });

      await test.step("Notes shows the patient's discussion", async () => {
        await page.getByRole("tab", { name: "Notes", exact: true }).click();
        await expect(page).toHaveURL(
          new RegExp(`/patient/${patient.id}/notes$`),
        );
        await expect(
          page.getByRole("heading", {
            level: 2,
            name: discussion,
            exact: true,
          }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });

  test("a user without clinical access has no Notes, Files or Clinical History", async ({
    browser,
  }) => {
    // A Volunteer assigned to the patient opens the profile but holds no
    // clinical permission.
    const discussion = `Discussion ${faker.string.alphanumeric(8)}`;
    await createThreadViaApi(patient.id, discussion);
    const volunteer = await createRoleUser({ role: "Volunteer" });
    await assignUserToPatient(patient.id, volunteer.id, "Volunteer");
    const { context, page } = await newSignedInPage(browser, volunteer);
    try {
      await test.step("The profile has no Notes, Files or Clinical History tab", async () => {
        await openProfile(page, facilityId, patient.id);
        await expect(
          detail(section(page, "general-info"), "Full Name"),
        ).toHaveText(patient.name);
        await expect(profileTabs(page)).toHaveText([
          "Demography",
          "Encounters",
          "Updates",
          "Requests",
          "Users",
          "Accounts",
        ]);
      });

      await test.step("Opening Notes by URL shows no permission", async () => {
        await page.goto(`/facility/${facilityId}/patient/${patient.id}/notes`);
        await expect(
          page.getByText("You do not have permissions to view this page", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(page.getByText(discussion)).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});
