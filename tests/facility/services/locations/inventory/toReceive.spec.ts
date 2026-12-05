import { faker } from "@faker-js/faker";
import { expect, Page, test } from "@playwright/test";
import { openFacilityService } from "tests/facility/services/helpers";
import { waitForOrderUpdate } from "tests/helper/inventory";

import { getFacilityId } from "tests/support/facilityId";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

let orderName: string;
let bioChemLabLocationId: string;
let bioChembasePath: string;
let isInitialized: boolean = false;

test.describe("Facility To-Receive Orders Inventory Flow", () => {
  async function setupInitialData(page: Page) {
    if (isInitialized) return;
    const facilityId = getFacilityId();
    const servicesUrl = `/facility/${facilityId}/services/`;
    await openFacilityService(page, servicesUrl, "Main Pharmacy");
    await page.getByRole("link", { name: "Pharmacy" }).click();
    await openFacilityService(page, servicesUrl, "Pathology Lab");
    await page.getByRole("link", { name: "Bio-Chemistry" }).click();
    bioChemLabLocationId =
      page
        .url()
        .match(
          new RegExp(
            `/facility/${facilityId}/locations/([^/]+)/service_requests`,
          ),
        )?.[1] ?? "";
    bioChembasePath = `/facility/${facilityId}/locations/${bioChemLabLocationId}`;
    isInitialized = true;
  }

  test.beforeEach(async ({ page }) => {
    await setupInitialData(page);
    // Navigate to the To-Receive Orders Inventory page before each test
    await page.goto(bioChembasePath + "/inventory/internal/receive");
  });

  test("raise new stock request and mark as approved", async ({ page }) => {
    orderName = faker.lorem.words(5);
    await expect(
      page.getByText(
        "These items have been requested from other stores and are pending dispatch.",
      ),
    ).toBeVisible();
    await page.getByRole("link", { name: "Raise Stock Request" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill(orderName);
    await page
      .getByRole("combobox")
      .filter({ hasText: "Select Location" })
      .click();
    await page.getByRole("option", { name: "Pharmacy" }).click();
    await page.getByRole("radio", { name: "Urgent" }).check();
    await page.getByRole("button", { name: "Create" }).click();
    const heading = page.getByRole("heading", { name: orderName });
    await expect(heading).toBeVisible();
    const approveButton = page.getByRole("button", {
      name: /^Mark as Approved/,
    });
    await page.getByRole("combobox").filter({ hasText: "Add Item" }).click();
    await page.getByRole("option", { name: "Medication" }).click();
    await page.getByRole("option", { name: "Paracetamol" }).click();
    await page.getByRole("spinbutton").fill("5");
    // A second row can be added and removed before saving; the request
    // cannot be approved while rows are unsaved.
    await page.getByRole("combobox").filter({ hasText: "Add Item" }).click();
    await page.getByRole("option", { name: "Medication" }).click();
    await page.getByRole("option", { name: "Ibuprofen" }).click();
    await expect(page.getByRole("spinbutton")).toHaveCount(2);
    await expect(approveButton).toHaveCount(0);
    await page
      .getByRole("row")
      .filter({ hasText: "Ibuprofen" })
      .getByRole("button", { name: "Remove" })
      .click();
    await expect(page.getByRole("spinbutton")).toHaveCount(1);
    await page.getByRole("button", { name: "Save List" }).click();
    await expect(
      page
        .locator("li[data-sonner-toast]")
        .filter({ hasText: "Supply requests created successfully" }),
    ).toBeVisible();
    let tableRow1 = page.locator("table tbody tr").nth(0);
    await expect(tableRow1).toContainText("Paracetamol");
    await expect(tableRow1).toContainText("5");
    await expect(tableRow1).toContainText("Active");
    await expect(page.locator("table tbody tr")).toHaveCount(1);
    await expect(
      page.getByText("Review and finalise this request order"),
    ).toBeVisible();
    await waitForOrderUpdate(page, "pending", () => approveButton.click());
    await expect(
      page
        .locator("li[data-sonner-toast]")
        .filter({ hasText: "Order updated successfully" }),
    ).toBeVisible();
    await expect(page.getByText("Pending", { exact: true })).toBeVisible();
    await page.goto(bioChembasePath + "/inventory/internal/receive");
    // verify item appears in table
    const orderRow = page
      .locator("table tbody tr")
      .filter({ hasText: orderName });
    await expect(orderRow.first()).toBeVisible();
    await expect(orderRow.first()).toContainText("Pharmacy");
  });

  test("mark stock request as completed", async ({ page }) => {
    orderName = faker.lorem.words(5);
    await page.getByRole("link", { name: "Raise Stock Request" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill(orderName);
    await page
      .getByRole("combobox")
      .filter({ hasText: "Select Location" })
      .click();
    await page.getByRole("option", { name: "Pharmacy" }).click();
    await page.getByRole("radio", { name: "Urgent" }).check();
    await page.getByRole("button", { name: "Create" }).click();
    const heading = page.getByRole("heading", { name: orderName });
    await expect(heading).toBeVisible();
    await page.getByRole("combobox").filter({ hasText: "Add Item" }).click();
    await page.getByRole("option", { name: "Medication" }).click();
    await page.getByRole("option", { name: "Paracetamol" }).click();
    await page.getByRole("spinbutton").fill("5");
    await page.getByRole("button", { name: "Save List" }).click();
    let tableRow1 = page.locator("table tbody tr").nth(0);
    await expect(tableRow1).toContainText("Paracetamol");
    await expect(tableRow1).toContainText("5");
    const approveButton = page.getByRole("button", {
      name: "Mark as Approved",
    });
    await expect(approveButton).toBeEnabled();
    await waitForOrderUpdate(page, "pending", () => approveButton.click());
    await page
      .locator('[data-slot="dropdown-menu-trigger"]:has(.care-l-ellipsis-v)')
      .click();
    await waitForOrderUpdate(page, "completed", () =>
      page.getByRole("menuitem", { name: "Mark as Completed" }).click(),
    );
    await page.goto(bioChembasePath + "/inventory/internal/receive");
    await page.getByRole("tab", { name: "Completed" }).click();
    // verify item appears in table
    const orderRow = page
      .locator("table tbody tr")
      .filter({ hasText: orderName });
    await expect(orderRow.first()).toBeVisible();
    await expect(orderRow.first()).toContainText("Pharmacy");
  });
});
