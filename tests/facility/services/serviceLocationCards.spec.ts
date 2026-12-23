import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  linkCard,
  servicePaths,
} from "tests/facility/settings/services/serviceForm";
import { apiRequest } from "tests/helper/api";
import { createTestEncounter } from "tests/helper/encounter";
import {
  createDepartment,
  createFacility,
  createHealthcareService,
  createLocation,
} from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";

test.use({ storageState: "tests/.auth/user.json" });

// Open a service from Services
// (flows/facility/healthcare-service/open-a-service-from-services.mdx).

test.describe("Services location cards", () => {
  let facilityId: string;
  let paths: ReturnType<typeof servicePaths>;

  // A facility of its own for each test, so its locations, services and
  // department never show in the shared facility's lists.
  test.beforeEach(async ({ request }) => {
    facilityId = (await createFacility(request)).id;
    paths = servicePaths(facilityId);
  });

  test("each Internal Type opens its own location page", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    // The Prescription Queue and Items pages need a location that uses
    // inventory; Store also opens External Supply.
    const location = await createLocation(request, facilityId, {
      name: `Cards room ${suffix}`,
      inventoryUsage: "store",
    });
    const cases = [
      {
        type: "pharmacy",
        button: "View Prescriptions",
        path: "medication_requests",
        heading: "Prescription Queue",
      },
      {
        type: "store",
        button: "View Inventory",
        path: "inventory/summary",
        heading: "Inventory",
      },
      {
        type: "lab",
        button: "View Requests",
        path: "service_requests",
        heading: "Service Requests",
      },
      {
        type: "scheduling",
        button: "View appointments",
        path: "appointments",
        heading: "Appointments",
      },
      {
        type: undefined,
        button: "View appointments",
        path: "appointments",
        heading: "Appointments",
      },
    ] as const;

    for (const { type, button, path, heading } of cases) {
      await test.step(`${type ?? "No"} Internal Type → ${button}`, async () => {
        const service = await createHealthcareService(request, facilityId, {
          name: `Cards ${type ?? "untyped"} ${suffix}`,
          internalType: type,
          locations: [location.id],
        });
        await page.goto(paths.servicesList);
        await page
          .getByRole("textbox", { name: "Search healthcare services..." })
          .fill(service.name);
        await linkCard(page, service.name).click();
        await expect(page).toHaveURL(
          new RegExp(`${paths.services(service.id)}$`),
        );
        await expect(
          page.getByRole("heading", {
            level: 1,
            name: service.name,
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "Available Locations" }),
        ).toBeVisible();
        const card = linkCard(page, location.name);
        await expect(card).toHaveCount(1);
        await expect(card).toContainText(button);
        await card.click();
        await expect(page).toHaveURL(
          new RegExp(
            `/facility/${facilityId}/locations/${location.id}/${path}(\\?|$)`,
          ),
        );
        await expect(
          page.getByRole("heading", { name: heading, exact: true }).first(),
        ).toBeVisible();
      });
    }
  });

  test("a service without locations says so and keeps its shortcuts", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const department = await createDepartment(request, facilityId, {
      name: `Cards dept ${suffix}`,
      description: "Runs the service",
    });
    const service = await createHealthcareService(request, facilityId, {
      name: `Cards empty ${suffix}`,
      internalType: "pharmacy",
      managingOrganization: department.id,
    });

    await test.step("The service page shows its shortcuts and no locations", async () => {
      await page.goto(paths.servicesList);
      await page
        .getByRole("textbox", { name: "Search healthcare services..." })
        .fill(service.name);
      await linkCard(page, service.name).click();
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: service.name,
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText("No locations available", { exact: true }),
      ).toBeVisible();
      for (const [name, path] of [
        ["Schedule", "schedule"],
        ["Appointments", "appointments"],
        ["Queues", "queues"],
      ]) {
        await expect(
          page
            .getByRole("main")
            .getByRole("link", { name: new RegExp(`^${name}`) }),
        ).toHaveAttribute(
          "href",
          `/facility/${facilityId}/services/${service.id}/${path}`,
        );
      }
    });

    await test.step("It also names its managing department", async () => {
      await expect(
        page.getByRole("heading", { name: "Managing Organization" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: department.name, exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Runs the service")).toBeVisible();
    });

    await test.step("Back to Services returns to the list", async () => {
      await page.getByRole("button", { name: "Back to Services" }).click();
      await expect(page).toHaveURL(new RegExp(`${paths.servicesList}/?\\?`));
      await expect(linkCard(page, service.name)).toBeVisible();
    });
  });

  test("a missing service says Service Not Found", async ({ page }) => {
    await test.step("A missing service shows Service Not Found", async () => {
      await page.goto(paths.services(faker.string.uuid()));
      await expect(
        page.getByText("Service Not Found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Back to Services" }),
      ).toHaveCount(2);
      await expect(
        page.getByRole("heading", { name: "Service Details", level: 1 }),
      ).toBeVisible();
    });
  });

  test("View Prescriptions remembers the pharmacy for Dispense Medicine", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const location = await createLocation(request, facilityId, {
      name: `Dispense room ${suffix}`,
      inventoryUsage: "consumption",
    });
    const service = await createHealthcareService(request, facilityId, {
      name: `Dispense pharmacy ${suffix}`,
      internalType: "pharmacy",
      locations: [location.id],
    });
    const patientId = await createTestPatient("E2E Dispense");
    const encounterId = await createTestEncounter(facilityId, patientId);
    const patient = await apiRequest<{
      phone_number: string;
      year_of_birth: number;
    }>("GET", `/api/v1/patient/${patientId}/`);
    // The patient home in the dispense flow, as New Dispense opens it.
    const dispenseHome = `/facility/${facilityId}/patients/home?${new URLSearchParams(
      {
        phone_number: patient.phone_number,
        year_of_birth: String(patient.year_of_birth),
        partial_id: patientId.slice(0, 5),
        flow: "dispense",
      },
    )}`;
    const dispenseMedicine = page.getByRole("link", {
      name: "Dispense Medicine",
    });

    await test.step("Without a remembered pharmacy, no Dispense Medicine", async () => {
      await page.goto(dispenseHome);
      await expect(
        page.getByRole("link", { name: "View Encounter" }),
      ).toHaveAttribute(
        "href",
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
      );
      await expect(dispenseMedicine).toHaveCount(0);
    });

    await test.step("View Prescriptions opens the Prescription Queue", async () => {
      await page.goto(paths.services(service.id));
      const card = linkCard(page, location.name);
      await expect(card).toContainText("View Prescriptions");
      await card.click();
      await expect(page).toHaveURL(
        new RegExp(`/locations/${location.id}/medication_requests$`),
      );
      await expect(
        page.getByRole("heading", { name: "Prescription Queue" }),
      ).toBeVisible();
    });

    await test.step("Dispense Medicine now goes to that location", async () => {
      await page.goto(dispenseHome);
      await expect(dispenseMedicine).toHaveAttribute(
        "href",
        `/facility/${facilityId}/locations/${location.id}/medication_requests/patient/${patientId}/bill/dispense/${encounterId}`,
      );
      await dispenseMedicine.click();
      await expect(
        page.getByRole("heading", { name: "Bill Medications" }),
      ).toBeVisible();
      await expect(page).toHaveURL(
        new RegExp(`/locations/${location.id}/medication_requests/patient/`),
      );
    });
  });
});
