import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import { createFacility } from "tests/helper/facilitySeed";
import {
  PORTAL_PRACTITIONER,
  createPortalFacility,
  findGovtOrganization,
  practitionerCard,
} from "tests/helper/patientPortal";
import { createSchedule } from "tests/helper/scheduling";

/**
 * Finding a facility and a practitioner without signing in: the landing
 * page search, the public facility list and a facility page.
 * Docs: flows/scheduling/patient-portal/find-a-facility.mdx.
 *
 * Every test lists a facility of its own. The fixture facilities are in the
 * state (Kerala); the landing page offers districts, so the listed facility
 * is in the district Ernakulam.
 */

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: FACILITY_TIME_ZONE,
});

/** A facility card of the public facility list, by the facility's name. */
const facilityCard = (page: Page, name: string) =>
  page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name, exact: true }),
  });

test.describe("Find a facility", () => {
  test("finds a public facility from the landing page and lists its practitioners", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const ernakulam = await findGovtOrganization("Ernakulam", 1);
    const facility = await createPortalFacility(request, {
      geoOrganizationId: ernakulam.id,
    });
    await createSchedule(request, { facilityId: facility.id, isPublic: true });

    await test.step("Search Facilities waits for an area", async () => {
      await page.goto("/");
      await expect(
        page.getByText(
          "Search for available facilities to book an appointment (for new patients)",
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Search Facilities" }),
      ).toBeDisabled();
    });

    await test.step("Choose the district and search", async () => {
      await page.getByRole("combobox").fill("Ernak");
      await page
        .getByRole("option", { name: "Ernakulam", exact: true })
        .click();
      await page.getByRole("link", { name: "Search Facilities" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/facilities\\?organization=${ernakulam.id}$`),
      );
    });

    await test.step("Narrow the list by name", async () => {
      await page
        .getByPlaceholder("Search by facility name")
        .fill(facility.name);
      const card = facilityCard(page, facility.name);
      await expect(card).toBeVisible();
      await expect(card).toContainText("Private Hospital");
      await expect(card).toContainText("12 Example Road");

      await page
        .getByPlaceholder("Search by facility name")
        .fill(faker.string.uuid());
      await expect(page.getByText("No facilities found")).toBeVisible();
      await page
        .getByPlaceholder("Search by facility name")
        .fill(facility.name);
      await expect(card).toBeVisible();
    });

    await test.step("Open the facility page", async () => {
      await facilityCard(page, facility.name)
        .getByRole("link", { name: "View Facility" })
        .click();
      await expect(page).toHaveURL(new RegExp(`/facility/${facility.id}$`));
      await expect(
        page.getByRole("heading", { level: 1, name: facility.name }),
      ).toBeVisible();
      await expect(page.getByText("12 Example Road")).toBeVisible();
      await expect(page.getByText("E2E facility")).toBeVisible();
      await expect(
        practitionerCard(page, PORTAL_PRACTITIONER).getByRole("button", {
          name: "Book Appointment",
        }),
      ).toBeVisible();
    });

    await test.step("Sign in in the header opens the Patient sign-in", async () => {
      await page.getByRole("link", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/login\?mode=patient$/);
      await expect(
        page.getByRole("tab", { name: "Patient sign-in", selected: true }),
      ).toBeVisible();
    });
  });

  test("a facility without practitioners shows No Users Found", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const facility = await createPortalFacility(request);

    await page.goto(`/facility/${facility.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: facility.name }),
    ).toBeVisible();
    await expect(page.getByText("No Users Found")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Book Appointment" }),
    ).toHaveCount(0);
  });

  test("a facility that is not public shows Facility Not Found", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const facility = await createFacility(request, { isPublic: false });

    await page.goto(`/facility/${facility.id}`);
    await expect(
      page.getByRole("heading", { name: "Facility Not Found" }),
    ).toBeVisible();
    await expect(page.getByText(facility.name)).toHaveCount(0);

    await page.getByRole("button", { name: "Back to Facilities" }).click();
    await expect(page).toHaveURL(/\/facilities$/);
    await expect(page.getByText("Select Location First")).toBeVisible();
  });

  test.describe("signed in as staff", () => {
    test.use({ storageState: "tests/.auth/user.json" });

    test("the public facility list sends staff to their home", async ({
      page,
    }) => {
      await page.goto("/facilities");

      await expect(page).toHaveURL(/\/$/);
      await expect(
        page.getByRole("heading", {
          name: /^Good (Morning|Afternoon|Evening)/,
        }),
      ).toBeVisible();
    });
  });
});
