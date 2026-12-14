import { expect, test, type Page } from "@playwright/test";

import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import { setFacilityPublic } from "tests/helper/facilitySeed";
import {
  deleteOrganizationIfPresent,
  testDistrict,
} from "tests/helper/governmentOrganization";
import {
  createGovtOrganization,
  createPortalFacility,
  createPortalPatient,
  findGovtOrganization,
  signInAsPortalPatient,
} from "tests/helper/patientPortal";
import { randomPatientPhone } from "tests/helper/scheduling";

/**
 * Nearby Facilities in the patient portal: the public facility list of the
 * district of the selected patient's address.
 * Docs: flows/scheduling/patient-portal/find-nearby-facilities.mdx.
 *
 * The fixture areas are Kerala (state) and Ernakulam (district, no smaller
 * areas). Other specs rely on Ernakulam having no smaller areas, so the
 * tests use this worker's own district below Kerala (`testDistrict`), with
 * a corporation and a ward of their own. The district is shared by the
 * worker's tests, so each test makes its public facility private again and
 * deletes its areas when it ends.
 */

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: FACILITY_TIME_ZONE,
});

const nearbyFacilities = (page: Page) =>
  page.getByRole("link", { name: "Nearby Facilities", exact: true });

test.describe("Nearby Facilities", () => {
  test("lists the public facilities of the district of the patient's ward", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const district = await testDistrict();
    const corporation = await createGovtOrganization(district.id);
    const ward = await createGovtOrganization(corporation.id);
    const nearby = await createPortalFacility(request, {
      geoOrganizationId: corporation.id,
    });
    try {
      const phoneNumber = randomPatientPhone();
      await createPortalPatient({ phoneNumber, geoOrganizationId: ward.id });
      await signInAsPortalPatient(page, request, phoneNumber);

      await page.goto("/patient/home");
      await nearbyFacilities(page).click();

      await expect(page).toHaveURL(
        new RegExp(`/nearby_facilities/?\\?organization=${district.id}$`),
      );
      const cards = page.locator('[data-slot="card"]').filter({
        has: page.getByRole("link", { name: "View Facility" }),
      });
      await expect(cards).toHaveCount(1);
      await expect(cards).toContainText(nearby.name);

      await cards.getByRole("link", { name: "View Facility" }).click();
      await expect(page).toHaveURL(new RegExp(`/facility/${nearby.id}$`));
      await expect(
        page.getByRole("heading", { level: 1, name: nearby.name }),
      ).toBeVisible();
    } finally {
      await setFacilityPublic(request, nearby.id, false);
      await deleteOrganizationIfPresent(ward.id);
      await deleteOrganizationIfPresent(corporation.id);
    }
  });

  test("a patient whose address is above the ward level finds no facilities", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const district = await testDistrict();
    const corporation = await createGovtOrganization(district.id);
    const facility = await createPortalFacility(request, {
      geoOrganizationId: corporation.id,
    });
    try {
      const phoneNumber = randomPatientPhone();
      await createPortalPatient({
        phoneNumber,
        geoOrganizationId: corporation.id,
      });
      await signInAsPortalPatient(page, request, phoneNumber);

      await page.goto("/patient/home");
      await nearbyFacilities(page).click();

      await expect(page).toHaveURL(/\/nearby_facilities/);
      await expect(page.getByText("No facilities found")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "View Facility" }),
      ).toHaveCount(0);
    } finally {
      await setFacilityPublic(request, facility.id, false);
      await deleteOrganizationIfPresent(corporation.id);
    }
  });

  test("a patient in a top-level area chooses a location first", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const kerala = await findGovtOrganization("Kerala", 0);
    const phoneNumber = randomPatientPhone();
    await createPortalPatient({ phoneNumber, geoOrganizationId: kerala.id });
    await signInAsPortalPatient(page, request, phoneNumber);

    await page.goto("/patient/home");
    await nearbyFacilities(page).click();

    await expect(page).toHaveURL(
      /\/nearby_facilities\/?\?$|\/nearby_facilities\/?$/,
    );
    await expect(page.getByText("Select Location First")).toBeVisible();
  });

  test("a phone number with no patients has no sidebar items", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    await signInAsPortalPatient(page, request, randomPatientPhone());

    await page.goto("/patient/home");
    await expect(
      page.getByRole("link", { name: "Book Appointment" }),
    ).toBeVisible();
    await expect(page.getByText("No appointments found")).toBeVisible();
    await expect(nearbyFacilities(page)).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Appointments", exact: true }),
    ).toHaveCount(0);
  });
});
