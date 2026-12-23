import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { getFacilityId } from "tests/support/facilityId";

import {
  createDepartment,
  createHealthcareService,
  createLocation,
} from "tests/helper/facilitySeed";

import { linkCard, servicePaths } from "./serviceForm";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Healthcare Service details - managing organization", () => {
  let facilityId: string;
  let serviceWithoutOrg: { id: string; name: string };
  let serviceWithOrg: { id: string; name: string };
  let organizationName: string;

  test.beforeAll(async ({ playwright }) => {
    facilityId = getFacilityId();
    organizationName = `Org ${faker.string.alphanumeric(6)}`;

    const request = await playwright.request.newContext();
    const organization = await createDepartment(request, facilityId, {
      name: organizationName,
      description: "Healthcare service managing organization",
    });

    const serviceName = () => `Show ${faker.string.alphanumeric(8)}`;
    serviceWithoutOrg = await createHealthcareService(request, facilityId, {
      name: serviceName(),
    });
    serviceWithOrg = await createHealthcareService(request, facilityId, {
      name: serviceName(),
      managingOrganization: organization.id,
    });
    await request.dispose();
  });

  const detailsUrl = (serviceId: string) =>
    `/facility/${facilityId}/settings/healthcare_services/${serviceId}`;

  test("hides the managing organization section when none is set", async ({
    page,
  }) => {
    await page.goto(detailsUrl(serviceWithoutOrg.id));

    await expect(page.getByText(serviceWithoutOrg.name).first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Managing Organization" }),
    ).toHaveCount(0);
  });

  test("shows the managing organization section when one is set", async ({
    page,
  }) => {
    await page.goto(detailsUrl(serviceWithOrg.id));

    await expect(page.getByText(serviceWithOrg.name).first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Managing Organization" }),
    ).toBeVisible();
    await expect(page.getByText(organizationName)).toBeVisible();
  });
});

// View healthcare services
// (flows/facility/healthcare-service/view-healthcare-services.mdx).
test.describe("Healthcare Service details - empty and missing", () => {
  test("a bare service shows its empty sections and Back to List returns to the list", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const paths = servicePaths(facilityId);
    const service = await createHealthcareService(request, facilityId, {
      name: `Bare ${faker.string.alphanumeric(8)}`,
    });
    const search = page.getByRole("textbox", {
      name: "Search healthcare services...",
    });

    await test.step("Search the list and open the service", async () => {
      await page.goto(paths.list);
      await search.fill(`No such service ${faker.string.alphanumeric(10)}`);
      await expect(
        page.getByText("No healthcare services found"),
      ).toBeVisible();
      await search.fill(service.name);
      await linkCard(page, service.name).click();
    });

    await test.step("The details show the empty sections", async () => {
      await expect(
        page.getByRole("heading", { name: "Healthcare Service Details" }),
      ).toBeVisible();
      await expect(page.getByText(service.name, { exact: true })).toBeVisible();
      await expect(
        page.getByText("No additional details provided", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("No locations assigned to this service", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Managing Organization" }),
      ).toHaveCount(0);
    });

    await test.step("Back to List returns to the searched list", async () => {
      await page.getByRole("button", { name: "Back to List" }).click();
      await expect(page).toHaveURL(new RegExp(`${paths.list}\\?.*search=`));
      await expect(linkCard(page, service.name)).toBeVisible();
    });
  });

  test("a missing service says it was not found", async ({ page }) => {
    const paths = servicePaths(getFacilityId());

    await test.step("Open a service that does not exist", async () => {
      await page.goto(paths.details(faker.string.uuid()));
    });

    await test.step("It says not found and offers no Edit or Delete", async () => {
      await expect(
        page.getByText("Healthcare service not found", { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
    });
  });

  test("a location on the details page opens its Prescription Queue", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const suffix = faker.string.alphanumeric(8);
    // The Prescription Queue needs a location that uses inventory.
    const location = await createLocation(request, facilityId, {
      name: `Details room ${suffix}`,
      inventoryUsage: "consumption",
    });
    // Whatever the Internal Type, this page links to the Prescription Queue.
    const service = await createHealthcareService(request, facilityId, {
      name: `Details lab ${suffix}`,
      internalType: "lab",
      locations: [location.id],
    });

    await test.step("Open the location from the service details", async () => {
      await page.goto(servicePaths(facilityId).details(service.id));
      await page.getByRole("link", { name: location.name }).click();
    });

    await test.step("The location's Prescription Queue opens", async () => {
      await expect(page).toHaveURL(
        new RegExp(`/locations/${location.id}/medication_requests$`),
      );
      await expect(
        page.getByRole("heading", { name: "Prescription Queue" }),
      ).toBeVisible();
    });
  });
});
