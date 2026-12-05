import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { getFacilityId } from "tests/support/facilityId";

import {
  createDepartment,
  createHealthcareService,
} from "tests/helper/facilitySeed";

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
