import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  linkCard,
  pickServiceLocation,
  selectInternalType,
  servicePaths,
} from "tests/facility/settings/services/serviceForm";
import { createFacility } from "tests/helper/facilitySeed";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Set up a pharmacy (flows/facility/healthcare-service/set-up-a-pharmacy.mdx),
// through the UI only: a location with Inventory Usage Store, a Pharmacy
// service at it, and its Prescription Queue opened from Services.

function locationRow(page: Page, name: string) {
  return page.getByRole("row").filter({
    has: page.getByRole("cell", { name, exact: true }),
  });
}

test("sets up a pharmacy from a new location to its Prescription Queue", async ({
  baseURL,
  page,
  request,
}) => {
  // A facility of its own, so the new location, service and stock settings
  // never show in the shared facility's lists.
  const facilityId = (await createFacility(request)).id;
  const paths = servicePaths(facilityId);
  const suffix = faker.string.alphanumeric(8);
  const locationName = `Outpatient Dispensary ${suffix}`;
  const serviceName = `Pharmacy service ${suffix}`;
  const inventoryUsage = page.getByRole("combobox", {
    name: "Inventory Usage",
    exact: true,
  });
  // Keep the facility sidebar expanded, so its groups are visible.
  await page
    .context()
    .addCookies([{ name: "sidebar:state", value: "true", url: baseURL }]);

  await test.step("Create the location; it starts with Inventory Usage None", async () => {
    await page.goto(`/facility/${facilityId}/settings/locations`);
    await page.getByRole("button", { name: "Add Location" }).click();
    await expect(inventoryUsage).toContainText("None");
    await page.getByRole("textbox", { name: /^Name\b/ }).fill(locationName);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expectToast(page, "Location Created");
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  await test.step("Set its Inventory Usage to Store", async () => {
    await page
      .getByRole("textbox", { name: "Search by name" })
      .fill(locationName);
    await locationRow(page, locationName)
      .getByRole("button", { name: "Edit Location" })
      .click();
    await expect(inventoryUsage).toContainText("None");
    await inventoryUsage.click();
    await page.getByRole("option", { name: "Store", exact: true }).click();
    await page.getByRole("button", { name: "Update", exact: true }).click();
    await expectToast(page, "Location Updated");
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  await test.step("Create a Pharmacy service at the location", async () => {
    await page.goto(paths.list);
    await page.getByRole("link", { name: "Add Healthcare Service" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill(serviceName);
    await selectInternalType(page, "Pharmacy");
    await pickServiceLocation(page, locationName);
    await page.getByRole("button", { name: "Create" }).click();
    await expectToast(page, "Healthcare service created successfully");
    await expect(page).toHaveURL(new RegExp(`${paths.list}$`));
    await page
      .getByRole("textbox", { name: "Search healthcare services..." })
      .fill(serviceName);
    await expect(linkCard(page, serviceName)).toBeVisible();
  });

  await test.step("Services shows View Prescriptions on the location card", async () => {
    await page.goto(paths.servicesList);
    await page
      .getByRole("textbox", { name: "Search healthcare services..." })
      .fill(serviceName);
    await linkCard(page, serviceName).click();
    await expect(
      page.getByRole("heading", { level: 1, name: serviceName, exact: true }),
    ).toBeVisible();
    const card = linkCard(page, locationName);
    await expect(card).toContainText("View Prescriptions");
    await card.click();
    await expect(page).toHaveURL(/\/locations\/[^/]+\/medication_requests$/);
    await expect(
      page.getByRole("heading", { name: "Prescription Queue" }),
    ).toBeVisible();
  });

  await test.step("The location sidebar has Pharmacy, Inventory and External Supply", async () => {
    const sidebar = page.locator('[data-sidebar="sidebar"]');
    const expand = async (name: string) => {
      const group = sidebar.getByRole("button", { name, exact: true });
      if ((await group.getAttribute("aria-expanded")) !== "true") {
        await group.click();
      }
      await expect(group).toHaveAttribute("aria-expanded", "true");
    };
    await expand("Pharmacy");
    await expand("Inventory");
    for (const link of [
      "Prescription Queue",
      "℞ Dispense",
      "Medication Return",
      "Items",
      "To Receive",
      "To Dispatch",
      "Purchase Orders",
      "Purchase Deliveries",
    ]) {
      await expect(
        sidebar.getByRole("link", { name: link, exact: true }),
      ).toBeVisible();
    }
    await expect(sidebar.getByText("External Supply")).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Prescription Queue", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });
});
