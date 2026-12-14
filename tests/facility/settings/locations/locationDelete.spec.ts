import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Facility Location Delete", () => {
  let facilityId: string;
  let locationsPath: string;

  const uniqueName = (prefix: string) =>
    `${prefix} ${faker.string.alphanumeric({ length: 8, casing: "upper" })}`;

  /**
   * Seeds a location through the real "Add Location" sheet. Seeding through
   * the UI is deliberate: this spec must exercise the same list the delete
   * acts on.
   */
  const addLocation = async (page: Page, name: string, form?: string) => {
    await page.getByRole("button", { name: "Add Location" }).click();
    const sheet = page.getByRole("dialog", { name: "Add Location" });
    await expect(sheet).toBeVisible();
    if (form) {
      await page.getByRole("combobox", { name: "Location Form" }).click();
      await page.getByRole("option", { name: form, exact: true }).click();
    }
    await page.getByRole("textbox", { name: "Name" }).fill(name);
    await page.getByRole("button", { name: "Create" }).click();
    await expectToast(page, "Location Created");
    await expect(sheet).toHaveCount(0);
  };

  const searchFor = (page: Page, name: string) =>
    page.getByRole("textbox", { name: "Search by name" }).last().fill(name);

  const rowFor = (page: Page, name: string) =>
    page.getByRole("row").filter({ hasText: name });

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    locationsPath = `/facility/${facilityId}/settings/locations`;
    await page.goto(locationsPath);
    await expect(
      page.getByRole("heading", { name: "Locations", level: 1 }),
    ).toBeVisible();
  });

  test("cancelling the confirm dialog keeps the location", async ({ page }) => {
    const locationName = uniqueName("Keep");

    await test.step("Seed a location to delete", async () => {
      await addLocation(page, locationName);
    });

    await test.step("Open the delete confirmation from the row menu", async () => {
      await searchFor(page, locationName);
      await expect(rowFor(page, locationName)).toBeVisible();
      await page
        .getByRole("button", { name: `More options: ${locationName}` })
        .click();
      // While a search is active the move actions are withheld, so an empty
      // location offers Delete alone.
      await expect(page.getByRole("menuitem")).toHaveText(["Delete"]);
      await page.getByRole("menuitem", { name: "Delete" }).click();
    });

    const dialog = page.getByRole("alertdialog");

    await test.step("Verify the dialog names the location", async () => {
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(`Remove ${locationName}`);
      await expect(dialog).toContainText(
        `Are you sure you want to delete ${locationName}?`,
      );
    });

    await test.step("Cancel and verify the location survives", async () => {
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(rowFor(page, locationName)).toBeVisible();

      await page.reload();
      await searchFor(page, locationName);
      await expect(rowFor(page, locationName)).toBeVisible();
    });
  });

  test("confirming the row menu delete removes the location", async ({
    page,
  }) => {
    const locationName = uniqueName("Remove");

    await test.step("Seed a location to delete", async () => {
      await addLocation(page, locationName);
    });

    await test.step("Confirm the delete", async () => {
      await searchFor(page, locationName);
      await expect(rowFor(page, locationName)).toBeVisible();
      await page
        .getByRole("button", { name: `More options: ${locationName}` })
        .click();
      await page.getByRole("menuitem", { name: "Delete" }).click();

      const deleted = page.waitForResponse(
        (response) =>
          response.request().method() === "DELETE" &&
          response.url().includes(`/api/v1/facility/${facilityId}/location/`),
      );
      await page
        .getByRole("alertdialog")
        // The confirm button carries a keyboard-shortcut badge, so its
        // accessible name is more than "Remove".
        .getByRole("button", { name: /Remove/ })
        .click();
      expect((await deleted).ok()).toBe(true);
    });

    await test.step("Verify the outcome in the list", async () => {
      await expectToast(page, "Location removed successfully");
      await expect(rowFor(page, locationName)).toHaveCount(0);
      await expect(page.getByText("No locations found")).toBeVisible();
    });

    await test.step("Verify it stays deleted after a reload", async () => {
      await page.reload();
      await searchFor(page, locationName);
      await expect(rowFor(page, locationName)).toHaveCount(0);
      await expect(page.getByText("No locations found")).toBeVisible();
    });
  });

  test("deleting from the edit sheet returns to the locations list", async ({
    page,
  }) => {
    const locationName = uniqueName("Sheet");

    await test.step("Seed a location and open its detail page", async () => {
      await addLocation(page, locationName);
      await searchFor(page, locationName);
      await rowFor(page, locationName)
        .getByRole("link", { name: locationName })
        .click();
      await expect(
        page.getByRole("heading", { name: locationName, level: 3 }),
      ).toBeVisible();
    });

    const sheet = page.getByRole("dialog", { name: "Edit Location" });

    await test.step("Open the edit sheet and verify the delete card", async () => {
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText("Delete this location");
      await expect(sheet).toContainText("This action cannot be undone.");
    });

    await test.step("Confirm the delete", async () => {
      await sheet.getByRole("button", { name: "Delete", exact: true }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText(
        `Are you sure you want to delete ${locationName}?`,
      );

      const deleted = page.waitForResponse(
        (response) =>
          response.request().method() === "DELETE" &&
          response.url().includes(`/api/v1/facility/${facilityId}/location/`),
      );
      await dialog.getByRole("button", { name: /Remove/ }).click();
      expect((await deleted).ok()).toBe(true);
    });

    await test.step("Verify the redirect back to the list", async () => {
      await expectToast(page, "Location removed successfully");
      // The location had no parent, so deleting it returns to the list.
      await expect(page).toHaveURL(locationsPath);
      await expect(sheet).toHaveCount(0);

      await searchFor(page, locationName);
      await expect(rowFor(page, locationName)).toHaveCount(0);
      await expect(page.getByText("No locations found")).toBeVisible();
    });
  });

  test("a location holding a sub-location cannot be deleted", async ({
    page,
  }) => {
    const parentName = uniqueName("Parent");
    const childName = uniqueName("Child");

    await test.step("Seed a parent with one sub-location", async () => {
      await addLocation(page, parentName, "Building");
      await searchFor(page, parentName);
      await rowFor(page, parentName)
        .getByRole("link", { name: parentName })
        .click();
      await expect(
        page.getByRole("heading", { name: parentName, level: 3 }),
      ).toBeVisible();
      await addLocation(page, childName);
      await expect(rowFor(page, childName)).toBeVisible();
    });

    await test.step("The child itself can still be deleted", async () => {
      await searchFor(page, childName);
      await page
        .getByRole("button", { name: `More options: ${childName}` })
        .click();
      await expect(page.getByRole("menuitem")).toHaveText(["Delete"]);
      await page.keyboard.press("Escape");
    });

    await test.step("The parent offers no row actions at all", async () => {
      await page.goto(locationsPath);
      await searchFor(page, parentName);
      await expect(rowFor(page, parentName)).toBeVisible();
      // With Delete withheld and the move actions hidden by the search, the
      // whole menu is omitted rather than disabled.
      await expect(
        page.getByRole("button", { name: `More options: ${parentName}` }),
      ).toHaveCount(0);
    });

    await test.step("The parent's edit sheet offers no delete card", async () => {
      await rowFor(page, parentName)
        .getByRole("button", { name: "Edit Location" })
        .click();
      const sheet = page.getByRole("dialog", { name: "Edit Location" });
      await expect(sheet.getByRole("textbox", { name: "Name" })).toHaveValue(
        parentName,
      );
      await expect(sheet).not.toContainText("Delete this location");
      await expect(
        sheet.getByRole("button", { name: "Delete", exact: true }),
      ).toHaveCount(0);
    });
  });
});
