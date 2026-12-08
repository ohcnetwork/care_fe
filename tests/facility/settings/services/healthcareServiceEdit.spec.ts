import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  createHealthcareService,
  createLocation,
} from "tests/helper/facilitySeed";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  internalTypeSelect,
  itemsSelected,
  linkCard,
  locationsTrigger,
  pickServiceLocation,
  removeServiceLocation,
  selectInternalType,
  selectedLocationCard,
  servicePaths,
} from "./serviceForm";

test.use({ storageState: "tests/.auth/user.json" });

// Edit a healthcare service
// (flows/facility/healthcare-service/edit-healthcare-service.mdx).

test.describe("Healthcare Service Edit", () => {
  let facilityId: string;
  let paths: ReturnType<typeof servicePaths>;

  test.beforeEach(() => {
    facilityId = getFacilityId();
    paths = servicePaths(facilityId);
  });

  test("edits a service and its Services card follows the new type", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    // Store opens the location's Items page, which needs inventory usage.
    const [first, second] = [
      await createLocation(request, facilityId, {
        name: `Edit room A ${suffix}`,
        inventoryUsage: "store",
      }),
      await createLocation(request, facilityId, {
        name: `Edit room B ${suffix}`,
        inventoryUsage: "store",
      }),
    ];
    const service = await createHealthcareService(request, facilityId, {
      name: `Edit service ${suffix}`,
      internalType: "lab",
      locations: [first.id],
      extraDetails: "Before the edit",
    });
    const newName = `Edited store ${suffix}`;

    await test.step("Edit opens the form prefilled, with Save inactive", async () => {
      await page.goto(paths.details(service.id));
      await page.getByRole("link", { name: "Edit", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${paths.edit(service.id)}$`));
      await expect(
        page.getByRole("heading", { name: "Edit Healthcare Service" }),
      ).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
        service.name,
      );
      await expect(internalTypeSelect(page)).toHaveText("Lab");
      await expect(
        page.getByRole("textbox", { name: "Extra Details" }),
      ).toHaveValue("Before the edit");
      await expect(locationsTrigger(page)).toHaveText(itemsSelected(1));
      await expect(selectedLocationCard(page, first.name)).toBeVisible();
      await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    });

    await test.step("Rename, make it a Store and add a location", async () => {
      await page.getByRole("textbox", { name: "Name" }).fill(newName);
      await selectInternalType(page, "Store");
      await pickServiceLocation(page, second.name);
      await expect(locationsTrigger(page)).toHaveText(itemsSelected(2));
      await page.getByRole("button", { name: "Save" }).click();
      await expectToast(page, "Healthcare service updated successfully");
      await expect(page).toHaveURL(new RegExp(`${paths.details(service.id)}$`));
    });

    await test.step("The details page shows the new name and both locations", async () => {
      await expect(
        page.getByRole("heading", { name: "Healthcare Service Details" }),
      ).toBeVisible();
      await expect(page.getByText(newName, { exact: true })).toBeVisible();
      await expect(page.getByText("Before the edit")).toBeVisible();
      for (const location of [first, second]) {
        await expect(
          page.getByRole("link", { name: location.name }),
        ).toBeVisible();
      }
      await page.reload();
      await expect(page.getByText(newName, { exact: true })).toBeVisible();
      await page.getByRole("link", { name: "Edit", exact: true }).click();
      await expect(internalTypeSelect(page)).toHaveText("Store");
    });

    await test.step("Services shows View Inventory on the location card", async () => {
      await page.goto(paths.servicesList);
      await page
        .getByRole("textbox", { name: "Search healthcare services..." })
        .fill(newName);
      await linkCard(page, newName).click();
      await expect(
        page.getByRole("heading", { level: 1, name: newName, exact: true }),
      ).toBeVisible();
      const card = linkCard(page, first.name);
      await expect(card).toContainText("View Inventory");
      await expect(linkCard(page, second.name)).toContainText("View Inventory");
      await card.click();
      await expect(page).toHaveURL(
        new RegExp(`/locations/${first.id}/inventory/summary$`),
      );
      await expect(
        page.getByRole("heading", { name: "Inventory", exact: true }),
      ).toBeVisible();
    });
  });

  test("the last location cannot be removed and the type cannot be cleared", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const location = await createLocation(request, facilityId, {
      name: `Only room ${suffix}`,
    });
    const service = await createHealthcareService(request, facilityId, {
      name: `One location ${suffix}`,
      internalType: "pharmacy",
      locations: [location.id],
    });
    let updates = 0;
    page.on("request", (sent) => {
      if (
        sent.method() === "PUT" &&
        new URL(sent.url()).pathname.endsWith(
          `/healthcare_service/${service.id}/`,
        )
      )
        updates += 1;
    });

    await page.goto(paths.edit(service.id));
    await expect(selectedLocationCard(page, location.name)).toBeVisible();

    await test.step("The type select offers only the four types", async () => {
      await internalTypeSelect(page).click();
      const options = page.getByRole("option");
      await expect(options).toHaveText([
        "Pharmacy",
        "Lab",
        "Scheduling",
        "Store",
      ]);
      await page.keyboard.press("Escape");
      await expect(options).toHaveCount(0);
      await expect(internalTypeSelect(page)).toHaveText("Pharmacy");
    });

    await test.step("Removing the only location blocks Save", async () => {
      await removeServiceLocation(page, location.name);
      await expect(locationsTrigger(page)).toHaveText("Select locations");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(
        page.getByText("At least one location is required", { exact: true }),
      ).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${paths.edit(service.id)}$`));
      expect(updates).toBe(0);
    });

    await test.step("The service still has its location", async () => {
      await page.goto(paths.details(service.id));
      await expect(
        page.getByRole("link", { name: location.name }),
      ).toBeVisible();
    });
  });
});
