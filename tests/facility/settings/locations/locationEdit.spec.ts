import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import {
  createLocation,
  createLocationHierarchy,
} from "tests/helper/locations";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  bedBoardTile,
  bedChip,
  bedGridTile,
  editSheet,
  expectEditSheetLoaded,
  getLocation,
  openBedBoard,
  openEditSheet,
  openLocationSettings,
} from "./locationSettings";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Facility Location Edit", () => {
  let facilityId: string;
  const operationalStatusOptions = [
    "Closed",
    "Housekeeping",
    "Isolated",
    "Contaminated",
    "Operational",
    "Unoccupied",
  ];

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    await page.goto(`/facility/${facilityId}/settings/locations`);
  });

  test("Modify an existing location and verify its updates", async ({
    page,
    request,
  }) => {
    // A facility of its own: the location is top-level, and turns Inactive.
    facilityId = (await createFacility(request)).id;
    await page.goto(`/facility/${facilityId}/settings/locations`);
    const locationName = `${faker.company.name()} ${faker.string.alphanumeric(6)}`;
    const updatedDescription = faker.lorem.sentence();
    let newStatus: string;
    let newOperationalStatus: string;

    await test.step("Create a new location", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
      await page.getByRole("textbox", { name: "Name" }).fill(locationName);
      await page.getByRole("button", { name: "Create" }).click();
      await expect(
        page.locator("li[data-sonner-toast]").getByText("Location Created"),
      ).toBeVisible();
    });

    await test.step("Search and open edit form", async () => {
      await page
        .getByRole("textbox", { name: "Search by name" })
        .fill(locationName);
      await page.locator("button[title='Edit Location']").first().click();
    });

    await test.step("Determine different values", async () => {
      const currentStatusText = await page
        .getByRole("combobox", { name: "Status", exact: true })
        .textContent();

      newStatus = currentStatusText?.includes("Active") ? "Inactive" : "Active";

      const currentOperationalStatusText = await page
        .getByRole("combobox", { name: "Operational Status" })
        .textContent();

      newOperationalStatus =
        operationalStatusOptions.find(
          (option) => !currentOperationalStatusText?.includes(option),
        ) || "Closed";
    });

    await test.step("Update location fields", async () => {
      await page
        .getByRole("textbox", { name: "Description" })
        .fill(updatedDescription);

      await page.getByRole("combobox", { name: "Status", exact: true }).click();
      await page.getByRole("option", { name: newStatus }).first().click();

      await page.getByRole("combobox", { name: "Operational Status" }).click();
      await page
        .getByRole("option", { name: newOperationalStatus })
        .first()
        .click();
    });

    await test.step("Submit updated location", async () => {
      await page
        .getByRole("dialog", { name: "Edit Location", exact: true })
        .getByRole("button", { name: "Update", exact: true })
        .click();
      await expectToast(page, "Location Updated");
    });

    await test.step("Verify updates in table", async () => {
      await page
        .getByRole("textbox", { name: "Search by name" })
        .fill(locationName);

      const tableBody = page.locator('[data-slot="table-body"]');
      await expect(tableBody).toContainText(locationName);
      await expect(tableBody).toContainText(newStatus);
    });

    await test.step("Verify updates in edit form", async () => {
      await page.locator("button[title='Edit Location']").first().click();

      await expect(
        page.getByRole("textbox", { name: "Description" }),
      ).toHaveValue(updatedDescription);

      await expect(
        page.getByRole("combobox", { name: "Status", exact: true }),
      ).toContainText(newStatus);

      await expect(
        page.getByRole("combobox", { name: "Operational Status" }),
      ).toContainText(newOperationalStatus);
    });
  });

  test("a bed set to Housekeeping shows as Unavailable on the bed board", async ({
    page,
    request,
  }) => {
    const { root, rootBed, beds } = await createLocationHierarchy(
      request,
      facilityId,
      { beds: 1 },
    );
    await openLocationSettings(page, facilityId, root);

    await test.step("Change the bed's operational status from its tile", async () => {
      await bedGridTile(page, rootBed.name)
        .getByRole("button", { name: rootBed.name, exact: true })
        .click();
      await expectEditSheetLoaded(page);
      await expect(
        editSheet(page).getByRole("textbox", { name: "Name" }),
      ).toHaveValue(rootBed.name);
      await expect(
        editSheet(page).getByRole("combobox", { name: "Operational Status" }),
      ).toHaveText("Unoccupied");
      await editSheet(page)
        .getByRole("combobox", { name: "Operational Status" })
        .click();
      await page.getByRole("option", { name: "Housekeeping" }).click();
      await editSheet(page)
        .getByRole("button", { name: "Update", exact: true })
        .click();
      await expectToast(page, "Location Updated");
      await expect(editSheet(page)).toBeHidden();
    });

    await test.step("The tile shows the new status, also after a reload", async () => {
      await expect(bedGridTile(page, rootBed.name)).toContainText(
        "Housekeeping",
      );
      await page.reload();
      await expect(bedGridTile(page, rootBed.name)).toContainText(
        "Housekeeping",
      );
      expect(
        (await getLocation(facilityId, rootBed.id)).operational_status,
      ).toBe("H");
    });

    await test.step("The bed board shows it as Unavailable, for Housekeeping", async () => {
      await openBedBoard(page, facilityId, root);
      await expect(bedChip(page, "All 2")).toBeVisible();
      await expect(bedChip(page, "Unavailable 1")).toBeVisible();
      await expect(bedChip(page, "Free 1")).toBeVisible();
      const tile = bedBoardTile(page, rootBed.name);
      await expect(tile).toHaveAttribute("data-state", "unavailable");
      await expect(
        tile.getByText("Unavailable", { exact: true }),
      ).toBeVisible();
      await expect(
        tile.getByText("Housekeeping", { exact: true }),
      ).toBeVisible();
      await expect(bedBoardTile(page, beds[0].name)).toHaveAttribute(
        "data-state",
        "free",
      );
    });
  });

  test("an empty name cannot be saved", async ({ page, request }) => {
    const location = await createLocation(request, facilityId, { form: "wa" });
    await openLocationSettings(page, facilityId, location);
    await openEditSheet(page, location.name);
    const name = editSheet(page).getByRole("textbox", { name: "Name" });
    const update = editSheet(page).getByRole("button", {
      name: "Update",
      exact: true,
    });
    await expect(name).toHaveValue(location.name);
    // Nothing has changed yet.
    await expect(update).toBeDisabled();

    await test.step("With the name cleared, Update stays disabled and Enter saves nothing", async () => {
      await name.fill("");
      await expect(update).toBeDisabled();
      await name.press("Enter");
      await expect(editSheet(page)).toBeVisible();
      await expect(page.getByText("Location Updated")).toHaveCount(0);
    });

    await test.step("A new name enables Update again", async () => {
      await name.fill(`${location.name} A`);
      await expect(update).toBeEnabled();
    });

    await test.step("Cancel keeps the saved name", async () => {
      await editSheet(page)
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      await expect(editSheet(page)).toBeHidden();
      await page.reload();
      await expect(
        page.getByRole("heading", { name: location.name, level: 3 }),
      ).toBeVisible();
      expect((await getLocation(facilityId, location.id)).name).toBe(
        location.name,
      );
    });
  });
});
