import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  createHealthcareService,
  createLocation,
} from "tests/helper/facilitySeed";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { linkCard, servicePaths } from "./serviceForm";

// Delete a healthcare service
// (flows/facility/healthcare-service/delete-healthcare-service.mdx).

async function seedService(request: Parameters<typeof createLocation>[0]) {
  const facilityId = getFacilityId();
  const suffix = faker.string.alphanumeric(8);
  const location = await createLocation(request, facilityId, {
    name: `Delete room ${suffix}`,
  });
  return createHealthcareService(request, facilityId, {
    name: `Delete service ${suffix}`,
    internalType: "lab",
    locations: [location.id],
  });
}

test.describe("Healthcare Services Management - Delete", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("Cancel keeps the service; Confirm deletes it from the list and from Services", async ({
    page,
    request,
  }) => {
    const paths = servicePaths(getFacilityId());
    const service = await seedService(request);
    const listSearch = page.getByRole("textbox", {
      name: "Search healthcare services...",
    });

    await test.step("Open the service from the list", async () => {
      await page.goto(paths.list);
      await listSearch.fill(service.name);
      await linkCard(page, service.name).click();
      await expect(
        page.getByRole("heading", { name: "Healthcare Service Details" }),
      ).toBeVisible();
      await expect(page.getByText(service.name, { exact: true })).toBeVisible();
    });

    await test.step("Cancel keeps the service", async () => {
      await page.getByRole("button", { name: "Delete" }).click();
      const dialog = page.getByRole("alertdialog", { name: "Are you sure?" });
      await expect(
        dialog.getByText(
          "Are you sure you want to delete this healthcare service?",
        ),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(new RegExp(`${paths.details(service.id)}$`));
      await page.reload();
      await expect(page.getByText(service.name, { exact: true })).toBeVisible();
    });

    await test.step("Confirm deletes it", async () => {
      await page.getByRole("button", { name: "Delete" }).click();
      await page
        .getByRole("alertdialog", { name: "Are you sure?" })
        .getByRole("button", { name: "Confirm" })
        .click();
      await expectToast(page, "Healthcare service deleted successfully");
      await expect(page).toHaveURL(new RegExp(`${paths.list}$`));
      await listSearch.fill(service.name);
      await expect(
        page.getByText("No healthcare services found"),
      ).toBeVisible();
      await expect(linkCard(page, service.name)).toHaveCount(0);
    });

    await test.step("Services no longer lists it", async () => {
      await page.goto(paths.servicesList);
      await page
        .getByRole("textbox", { name: "Search healthcare services..." })
        .fill(service.name);
      await expect(page.getByText("No services found")).toBeVisible();
    });
  });
});

test.describe("Healthcare Service Delete as Staff", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  test("staff sees the service but no Delete", async ({ page, request }) => {
    const paths = servicePaths(getFacilityId());
    const service = await seedService(request);

    await test.step("Open the service as staff", async () => {
      await page.goto(paths.details(service.id));
      await expect(page.getByText(service.name, { exact: true })).toBeVisible();
    });

    await test.step("Edit is shown but Delete is not", async () => {
      await expect(
        page.getByRole("link", { name: "Edit", exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
    });
  });
});
