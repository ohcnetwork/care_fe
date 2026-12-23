import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { openFacilityService } from "tests/facility/services/helpers";
import { createTestEncounter } from "tests/helper/encounter";
import {
  createFacility,
  createHealthcareService,
  createLocation,
  linkLocationToDepartment,
} from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";
import { submitAndExpectSuccess } from "tests/helper/questionnaire";
import {
  createRoleUser,
  facilityRootOrganizationId,
  newSignedInPage,
} from "tests/helper/roleUser";
import {
  expectToast,
  locationTrigger,
  selectFromCommand,
  selectFromLocationMultiSelect,
} from "tests/helper/ui";

import {
  createActivityDefinitionCategory,
  fillRequiredActivityDefinitionFields,
  newActivityDefinitionUrl,
  openActivityDefinitionPicker,
  searchActivityDefinitionPicker,
} from "./activityDefinition";

/**
 * An Active activity definition with its Locations set to one lab room and
 * a Healthcare Service, ordered from an encounter (Create Service Request):
 * the request is listed on that room's Service Requests page (Services >
 * the service > View Requests) and not on a lab room of another service,
 * and the request page names the healthcare service. A facility of the
 * test's own keeps its rooms, services and orders out of the shared
 * facility's lists; a disposable Facility Admin does the work.
 *
 * Not checked: the service's other lab room. The backend adds every
 * location of the request's healthcare service to the request, so it is
 * listed there too (reported as a bug against the expected behaviour).
 */

test("an order from a definition with one location lists on that room's Service Requests, not another service's room, and names its service", async ({
  browser,
  request,
}) => {
  test.slow();
  const stamp = faker.string.alphanumeric(8);
  const facility = await createFacility(request);
  const rootOrganization = await facilityRootOrganizationId(facility.id);
  const [labA, labB, labC] = await Promise.all(
    ["Lab Room A", "Lab Room B", "Lab Room C"].map((name) =>
      createLocation(request, facility.id, {
        name: `${name} ${stamp}`,
        form: "ro",
      }),
    ),
  );
  for (const room of [labA, labB, labC]) {
    await linkLocationToDepartment(
      request,
      facility.id,
      room.id,
      rootOrganization,
    );
  }
  const service = await createHealthcareService(request, facility.id, {
    name: `Haematology ${stamp}`,
    internalType: "lab",
    locations: [labA.id, labB.id],
  });
  const otherService = await createHealthcareService(request, facility.id, {
    name: `Microbiology ${stamp}`,
    internalType: "lab",
    locations: [labC.id],
  });
  const category = await createActivityDefinitionCategory(
    facility.id,
    `E2E Lab orders ${stamp}`,
  );
  const patientId = await createTestPatient("Located Order");
  const encounterId = await createTestEncounter(facility.id, patientId);
  const facilityAdmin = await createRoleUser({
    role: "Facility Admin",
    facilityId: facility.id,
  });
  const { context, page } = await newSignedInPage(browser, facilityAdmin);
  const requestRow = (scope: Page) =>
    scope.getByRole("row").filter({ hasText: patientId });

  try {
    const title =
      await test.step("Create an Active activity definition for Lab Room A and the service", async () => {
        await page.goto(newActivityDefinitionUrl(facility.id, category.slug));
        const data = await fillRequiredActivityDefinitionFields(page, {
          title: `CBC at Room A ${stamp}`,
        });
        await page.getByLabel(/^status$/i).click();
        await page.getByRole("option", { name: "Active", exact: true }).click();
        await page.getByLabel(/^kind$/i).click();
        await page.getByRole("option", { name: /service request/i }).click();
        await selectFromCommand(
          page,
          page
            .getByRole("combobox")
            .filter({ hasText: /select.*healthcare service/i }),
          { search: service.name, itemIndex: 0 },
        );
        await selectFromLocationMultiSelect(page, locationTrigger(page), {
          search: labA.name,
        });
        await page.getByRole("button", { name: /^create$/i }).click();
        await expectToast(page, /activity definition created successfully/i);
        return data.title;
      });

    await test.step("Order it from the patient's encounter", async () => {
      await openActivityDefinitionPicker(
        page,
        facility.id,
        patientId,
        encounterId,
      );
      const tree = await searchActivityDefinitionPicker(page, title);
      await tree.getByRole("checkbox", { name: title, exact: true }).check();
      await page.getByRole("button", { name: /^Done\b/ }).click();
      await submitAndExpectSuccess(page);
    });

    await test.step("Services > the service > Lab Room A > View Requests lists it", async () => {
      await openFacilityService(
        page,
        `/facility/${facility.id}/services`,
        service.name,
      );
      await page
        .getByRole("link", {
          name: new RegExp(`^${labA.name}.*View Requests`),
        })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/locations/${labA.id}/service_requests(\\?|$)`),
      );
      await expect(requestRow(page)).toHaveCount(1);
      await expect(requestRow(page)).toContainText(title);
    });

    await test.step("The request page names the healthcare service", async () => {
      await requestRow(page)
        .getByRole("button", { name: "See Details", exact: true })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/locations/${labA.id}/service_requests/[0-9a-f-]+$`),
      );
      await expect(page.getByText(title).first()).toBeVisible();
      await expect(
        page.getByText(service.name, { exact: true }).first(),
      ).toBeVisible();
    });

    await test.step("Another service's Lab Room C does not list it", async () => {
      await openFacilityService(
        page,
        `/facility/${facility.id}/services`,
        otherService.name,
      );
      const listed = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            `/api/v1/facility/${facility.id}/service_request/` && response.ok(),
      );
      await page
        .getByRole("link", {
          name: new RegExp(`^${labC.name}.*View Requests`),
        })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/locations/${labC.id}/service_requests(\\?|$)`),
      );
      await listed;
      await expect(
        page.getByRole("heading", { name: "Service Requests", level: 1 }),
      ).toBeVisible();
      // The heading shows while the list still loads; its empty state only
      // once the list has loaded.
      await expect(
        page.getByText("No service requests found", { exact: true }),
      ).toBeVisible();
      await expect(requestRow(page)).toHaveCount(0);
      await expect(page.getByText(title)).toHaveCount(0);
    });
  } finally {
    await context.close();
  }
});
