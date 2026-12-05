import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import { getFieldErrorMessage } from "tests/helper/error";
import { expectToast, selectFromLocationMultiSelect } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Healthcare Service Edit", () => {
  let facilityId: string;

  const listUrl = () => `/facility/${facilityId}/settings/healthcare_services`;

  const locationsTrigger = (page: Page) =>
    page
      .getByRole("combobox")
      .filter({ hasText: /Select locations|items selected/ });

  /**
   * Seeds a healthcare service through the UI (name + one location are the
   * only required fields), then opens its detail page and clicks Edit.
   * Returns the generated name and extra details so a test can assert the
   * edit form is prefilled with them.
   */
  async function createServiceAndOpenEditForm(page: Page) {
    const name = `Svc ${faker.string.alphanumeric(8)}`;
    const extraDetails = faker.lorem.sentence();

    await page.goto(listUrl());
    await expect(
      page.getByRole("heading", { name: "Healthcare Services" }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Add Healthcare Service" }).click();
    await expect(
      page.getByRole("heading", { name: "Create Healthcare Service" }),
    ).toBeVisible();

    await page.getByRole("textbox", { name: "Name" }).fill(name);
    await page
      .getByRole("textbox", { name: "Extra Details" })
      .fill(extraDetails);
    await selectFromLocationMultiSelect(page, locationsTrigger(page));
    await page.getByRole("button", { name: "Create", exact: true }).click();

    await expectToast(page, "Healthcare service created successfully");

    await page
      .getByRole("textbox", { name: "Search healthcare services..." })
      .fill(name);
    await page.getByRole("link", { name }).click();

    await expect(
      page.getByRole("heading", { name: "Healthcare Service Details" }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Edit Healthcare Service" }),
    ).toBeVisible();

    return { name, extraDetails };
  }

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("prefills the edit form with the saved service", async ({ page }) => {
    let name = "";
    let extraDetails = "";

    await test.step("Create a service and open its edit form", async () => {
      ({ name, extraDetails } = await createServiceAndOpenEditForm(page));
    });

    await test.step("Verify the existing values are prefilled", async () => {
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
        name,
      );
      await expect(
        page.getByRole("textbox", { name: "Extra Details" }),
      ).toHaveValue(extraDetails);
      // One location was selected at creation, so the trigger shows the
      // selected count instead of its "Select locations" placeholder.
      await expect(locationsTrigger(page)).toContainText(/items selected/);
    });

    await test.step("Verify Save is disabled until the form is dirty", async () => {
      await expect(
        page.getByRole("button", { name: "Save", exact: true }),
      ).toBeDisabled();
    });
  });

  test("renames a service and persists the change", async ({ page }) => {
    let extraDetails = "";
    const newName = `Renamed ${faker.string.alphanumeric(8)}`;

    await test.step("Create a service and open its edit form", async () => {
      ({ extraDetails } = await createServiceAndOpenEditForm(page));
    });

    await test.step("Change only the name and save", async () => {
      await page.getByRole("textbox", { name: "Name" }).fill(newName);

      const updateRequest = page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          response.url().includes("/healthcare_service/"),
      );
      await page.getByRole("button", { name: "Save", exact: true }).click();
      const update = await updateRequest;
      expect(update.status()).toBe(200);
    });

    await test.step("Verify the toast, the redirect and the saved value", async () => {
      await expectToast(page, "Healthcare service updated successfully");
      await page.waitForURL(/\/settings\/healthcare_services\/[0-9a-f-]+$/);
      await expect(
        page.getByRole("heading", { name: "Healthcare Service Details" }),
      ).toBeVisible();
      await expect(page.getByText(newName).first()).toBeVisible();
      // Editing the name must not clear the other fields.
      await expect(page.getByText(extraDetails)).toBeVisible();
    });

    await test.step("Verify the new name survives a reload of the detail page", async () => {
      await page.reload();
      await expect(page.getByText(newName).first()).toBeVisible();
    });
  });

  test("rejects a blank name on an existing service", async ({ page }) => {
    await test.step("Create a service and open its edit form", async () => {
      await createServiceAndOpenEditForm(page);
    });

    await test.step("Clear the name and save", async () => {
      const nameInput = page.getByRole("textbox", { name: "Name" });
      await nameInput.fill("   ");
      await page.getByRole("button", { name: "Save", exact: true }).click();

      const errorMessage = getFieldErrorMessage(nameInput);
      await expect(errorMessage).toBeVisible();
      await expect(errorMessage).toHaveText("Name is required");
    });

    await test.step("Verify the invalid save did not navigate away", async () => {
      await expect(
        page.getByRole("heading", { name: "Edit Healthcare Service" }),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/edit$/);
    });
  });

  test("discards changes when the edit is cancelled", async ({ page }) => {
    let name = "";

    await test.step("Create a service and open its edit form", async () => {
      ({ name } = await createServiceAndOpenEditForm(page));
    });

    await test.step("Type a new name, then cancel", async () => {
      await page
        .getByRole("textbox", { name: "Name" })
        .fill(`Discarded ${faker.string.alphanumeric(6)}`);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
    });

    await test.step("Verify the original name is unchanged", async () => {
      // goBack returns to the detail page the Edit link came from.
      await expect(
        page.getByRole("heading", { name: "Healthcare Service Details" }),
      ).toBeVisible();
      await expect(page.getByText(name).first()).toBeVisible();

      await page.goto(listUrl());
      await page
        .getByRole("textbox", { name: "Search healthcare services..." })
        .fill(name);
      await expect(page.getByRole("link", { name })).toBeVisible();
    });
  });
});
