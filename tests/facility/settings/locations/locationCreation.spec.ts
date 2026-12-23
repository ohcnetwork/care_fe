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
  addSheet,
  bedBoardTile,
  bedChip,
  bedGridTile,
  bedNames,
  locationTree,
  openBedBoard,
  openLocationSettings,
  savedChildNames,
  subLocationNames,
} from "./locationSettings";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Facility Location Creation", () => {
  let facilityId: string;

  const locationTypes = [
    "Building",
    "Ward",
    "Level",
    "Vehicle",
    "Virtual",
    "Site",
  ];
  const statusOptions = ["Active", "Inactive", "Unknown"];
  const operationalStatusOptions = [
    "Closed",
    "Housekeeping",
    "Isolated",
    "Contaminated",
    "Occupied",
    "Unoccupied",
  ];

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    await page.goto(`/facility/${facilityId}/settings/locations`);
  });

  test("Add a new location with mandatory fields", async ({
    page,
    request,
  }) => {
    // A facility of its own: the location is top-level, with a random status.
    facilityId = (await createFacility(request)).id;
    await page.goto(`/facility/${facilityId}/settings/locations`);
    const location = faker.helpers.arrayElement(locationTypes);
    const locationName = `${faker.company.name()} ${faker.string.alphanumeric(6)}`;
    const status = faker.helpers.arrayElement(statusOptions);
    const operationalStatus = faker.helpers.arrayElement(
      operationalStatusOptions,
    );

    await test.step("Create location with mandatory fields", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
      await page.getByRole("combobox", { name: "Location Form" }).click();
      await page.getByRole("option", { name: location }).click();
      await page.getByRole("textbox", { name: "Name" }).fill(locationName);
      await page.getByRole("combobox", { name: "Status", exact: true }).click();
      await page.getByRole("option", { name: status }).first().click();
      await page.getByRole("combobox", { name: "Operational Status" }).click();
      await page
        .getByRole("option", { name: operationalStatus })
        .first()
        .click();
      await page.getByRole("button", { name: "Create" }).click();
      await expectToast(page, "Location Created");
    });

    await test.step("Verify location in table", async () => {
      await page
        .getByRole("textbox", { name: "Search by name" })
        .fill(locationName);
      const tableBody = page.locator('[data-slot="table-body"]');
      await expect(tableBody).toContainText(locationName);
      // The list names a status only when it is not the usual "Active".
      if (status === "Active") {
        await expect(tableBody).not.toContainText("Active");
      } else {
        await expect(tableBody).toContainText(status);
      }
      await expect(tableBody).toContainText(location);
    });

    await test.step("Verify location in edit form", async () => {
      await page.locator("button[title='Edit Location']").first().click();

      // What a location is cannot change: the sheet names it, with no field.
      const sheet = page.getByRole("dialog", {
        name: "Edit Location",
        exact: true,
      });
      await expect(
        sheet.getByRole("combobox", { name: "Location Form" }),
      ).toHaveCount(0);
      await expect(sheet.locator('[data-slot="sheet-description"]')).toHaveText(
        location,
      );
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
        locationName,
      );
      await expect(
        page.getByRole("textbox", { name: "Description" }),
      ).toHaveValue("");
      await expect(
        page.getByRole("combobox", { name: "Status", exact: true }),
      ).toContainText(status);
      await expect(
        page.getByRole("combobox", { name: "Operational Status" }),
      ).toContainText(operationalStatus);
    });
  });

  test("Add a new location with all fields", async ({ page, request }) => {
    // A facility of its own: the location is top-level, with a random status.
    facilityId = (await createFacility(request)).id;
    await page.goto(`/facility/${facilityId}/settings/locations`);
    const location = faker.helpers.arrayElement(locationTypes);
    const locationName = `${faker.company.name()} ${faker.string.alphanumeric(6)}`;
    const locationDescription = faker.lorem.sentence();
    const status = faker.helpers.arrayElement(statusOptions);
    const operationalStatus = faker.helpers.arrayElement(
      operationalStatusOptions,
    );

    await test.step("Create location with all fields", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
      await page.getByRole("combobox", { name: "Location Form" }).click();
      await page.getByRole("option", { name: location }).click();
      await page.getByRole("textbox", { name: "Name" }).fill(locationName);
      await page
        .getByRole("textbox", { name: "Description" })
        .fill(locationDescription);
      await page.getByRole("combobox", { name: "Status", exact: true }).click();
      await page.getByRole("option", { name: status }).first().click();
      await page.getByRole("combobox", { name: "Operational Status" }).click();
      await page
        .getByRole("option", { name: operationalStatus })
        .first()
        .click();
      await page.getByRole("button", { name: "Create" }).click();
      await expectToast(page, "Location Created");
    });

    await test.step("Verify location in table", async () => {
      await page
        .getByRole("textbox", { name: "Search by name" })
        .fill(locationName);
      const tableBody = page.locator('[data-slot="table-body"]');
      await expect(tableBody).toContainText(locationName);
      // The list names a status only when it is not the usual "Active".
      if (status === "Active") {
        await expect(tableBody).not.toContainText("Active");
      } else {
        await expect(tableBody).toContainText(status);
      }
      await expect(tableBody).toContainText(location);
    });

    await test.step("Verify location in edit form", async () => {
      await page.locator("button[title='Edit Location']").first().click();

      // What a location is cannot change: the sheet names it, with no field.
      const sheet = page.getByRole("dialog", {
        name: "Edit Location",
        exact: true,
      });
      await expect(
        sheet.getByRole("combobox", { name: "Location Form" }),
      ).toHaveCount(0);
      await expect(sheet.locator('[data-slot="sheet-description"]')).toHaveText(
        location,
      );
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
        locationName,
      );
      await expect(
        page.getByRole("textbox", { name: "Description" }),
      ).toHaveValue(locationDescription);
      await expect(
        page.getByRole("combobox", { name: "Status", exact: true }),
      ).toContainText(status);
      await expect(
        page.getByRole("combobox", { name: "Operational Status" }),
      ).toContainText(operationalStatus);
    });
  });

  test("Validate location create button is disabled when mandatory fields are empty", async ({
    page,
  }) => {
    await test.step("Open add location dialog", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
    });

    await test.step("Verify create button is disabled", async () => {
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("");
      await expect(page.getByRole("button", { name: "Create" })).toBeDisabled();
    });
  });

  test("Add single bed as child location", async ({ page, request }) => {
    const parent = await createLocation(request, facilityId, { form: "wa" });
    const bedName = faker.company.name();

    await test.step("Open parent location", async () => {
      await openLocationSettings(page, facilityId, parent);
    });

    await test.step("Create bed location", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
      await page.getByRole("combobox", { name: "Location Form" }).click();
      await page.getByRole("option", { name: "Bed" }).click();
      await page.getByRole("textbox", { name: "Name" }).fill(bedName);
      await page.getByRole("button", { name: "Create" }).click();
    });

    await test.step("Verify bed created", async () => {
      await expect(
        page.locator("li[data-sonner-toast]").getByText("Location Created"),
      ).toBeVisible();
    });

    await test.step("Verify bed in the beds grid", async () => {
      await page
        .getByRole("textbox", { name: "Search by name" })
        .last()
        .fill(bedName);
      await expect(
        page
          .locator('[data-cy="location-beds"]')
          .getByRole("button", { name: bedName, exact: true }),
      ).toBeVisible();
    });
  });

  test("Add multiple beds as child location", async ({ page, request }) => {
    const parent = await createLocation(request, facilityId, { form: "wa" });
    const bedBaseName = faker.word.words(1);
    const bedCount = 2;

    await test.step("Open parent location", async () => {
      await openLocationSettings(page, facilityId, parent);
    });

    await test.step("Create multiple beds", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
      await page.getByRole("combobox", { name: "Location Form" }).click();
      await page.getByRole("option", { name: "Bed" }).click();
      await expect(page.getByRole("textbox", { name: "Name" })).toBeVisible();
      await page.getByRole("textbox", { name: "Name" }).fill(bedBaseName);
      await page
        .getByRole("checkbox", { name: "Create Multiple Beds" })
        .click();
      await page.getByRole("combobox", { name: "Number of beds" }).click();
      await page
        .getByRole("option", { name: `${bedCount} Beds` })
        .first()
        .click();
      await page.getByRole("button", { name: "Create" }).click();
    });

    await test.step("Verify multiple beds created", async () => {
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .getByText(`${bedCount} Beds created successfully`),
      ).toBeVisible();
    });

    await test.step("Verify each bed in the beds grid", async () => {
      const childSearchBox = page
        .getByRole("textbox", { name: "Search by name" })
        .last();
      const beds = page.locator('[data-cy="location-beds"]');

      for (let i = 1; i <= bedCount; i++) {
        await childSearchBox.fill(`${bedBaseName} ${i}`);
        await expect(
          beds.getByRole("button", {
            name: `${bedBaseName} ${i}`,
            exact: true,
          }),
        ).toBeVisible();
      }
    });
  });

  test("preserves a customized bed name when the bed count changes", async ({
    page,
    request,
  }) => {
    const parent = await createLocation(request, facilityId, { form: "wa" });
    const bedBaseName = faker.word.words(1);
    const customBedName = `ICU-${faker.string.alpha(5)}`;

    await test.step("Open parent location", async () => {
      await openLocationSettings(page, facilityId, parent);
    });

    await test.step("Set up bulk beds and customize the first bed name", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
      await page.getByRole("combobox", { name: "Location Form" }).click();
      await page.getByRole("option", { name: "Bed" }).click();
      await page.getByRole("textbox", { name: "Name" }).fill(bedBaseName);
      await page
        .getByRole("checkbox", { name: "Create Multiple Beds" })
        .click();
      await page.getByRole("combobox", { name: "Number of beds" }).click();
      await page.getByRole("option", { name: "3 Beds", exact: true }).click();
      await page
        .getByRole("checkbox", { name: "Customize individual bed names" })
        .click();
      await page
        .getByRole("textbox", { name: /^Bed Number 1\b/i })
        .fill(customBedName);
    });

    await test.step("Change the bed count; custom name must be kept", async () => {
      await page.getByRole("combobox", { name: "Number of beds" }).click();
      await page.getByRole("option", { name: "4 Beds", exact: true }).click();

      // Changing the count must not reset user-customized names to defaults.
      await expect(
        page.getByRole("textbox", { name: /^Bed Number 1\b/i }),
      ).toHaveValue(customBedName);
    });
  });

  test("should reject whitespace-only input in required text fields", async ({
    page,
    request,
  }) => {
    const parent = await createLocation(request, facilityId, { form: "wa" });
    const bedBaseName = faker.word.words(1);

    await test.step("Open parent location", async () => {
      await openLocationSettings(page, facilityId, parent);
    });

    await test.step("Set up bulk beds with customized names", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
      await page.getByRole("combobox", { name: "Location Form" }).click();
      await page.getByRole("option", { name: "Bed" }).click();
      await page.getByRole("textbox", { name: "Name" }).fill(bedBaseName);
      await page
        .getByRole("checkbox", { name: "Create Multiple Beds" })
        .click();
      await page
        .getByRole("checkbox", { name: "Customize individual bed names" })
        .click();
    });

    const bedNameInput = page.getByRole("textbox", {
      name: /^Bed Number 1\b/i,
    });
    const createButton = page.getByRole("button", { name: "Create" });

    await test.step("Whitespace-only bed name blocks creation", async () => {
      await bedNameInput.fill("   ");
      await expect(createButton).toBeDisabled();
    });

    await test.step("A real bed name allows creation again", async () => {
      await bedNameInput.fill(`${bedBaseName} 1`);
      await expect(createButton).toBeEnabled();
    });
  });

  test("Verify error when creating bed in root location", async ({ page }) => {
    await test.step("Attempt to create bed at root", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
      await page.getByRole("combobox", { name: "Location Form" }).click();
      await page.getByRole("option", { name: "Bed" }).click();
    });

    await test.step("Verify error message", async () => {
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .getByText(/Beds can only be created under a parent location/i),
      ).toBeVisible();
    });

    await test.step("The previous Location Form is kept", async () => {
      await expect(
        page.getByRole("combobox", { name: "Location Form" }),
      ).toHaveText("Room");
      await expect(
        page.getByRole("checkbox", { name: "Create Multiple Beds" }),
      ).toHaveCount(0);
    });
  });

  test("a sub-location is created at the end of its parent's list", async ({
    page,
    request,
  }) => {
    const { root, ward, rooms } = await createLocationHierarchy(
      request,
      facilityId,
      { rooms: 1 },
    );
    const name = `Room ${faker.string.alphanumeric(8)}`;
    await openLocationSettings(page, facilityId, root);
    await expect(page.getByText("Sub-locations · 2")).toBeVisible();

    await test.step("Add a room inside the location", async () => {
      await page.getByRole("button", { name: "Add Location" }).click();
      // A new location is a Room unless another form is picked.
      await expect(
        addSheet(page).getByRole("combobox", { name: "Location Form" }),
      ).toHaveText("Room");
      await addSheet(page).getByRole("textbox", { name: "Name" }).fill(name);
      await addSheet(page)
        .getByRole("button", { name: "Create", exact: true })
        .click();
      await expectToast(page, "Location Created");
      await expect(addSheet(page)).toBeHidden();
    });

    await test.step("It is last in the list and in the tree, also after a reload", async () => {
      await expect(subLocationNames(page)).toHaveText([
        ward.name,
        rooms[0].name,
        name,
      ]);
      await expect(page.getByText("Sub-locations · 3")).toBeVisible();
      await expect(
        locationTree(page).getByRole("button", { name, exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(subLocationNames(page)).toHaveText([
        ward.name,
        rooms[0].name,
        name,
      ]);
      expect(await savedChildNames(facilityId, root.id, "kind")).toEqual([
        ward.name,
        rooms[0].name,
        name,
      ]);
    });
  });

  test("previews and resets bed names, and new beds are Free on the bed board", async ({
    page,
    request,
  }) => {
    const parent = await createLocation(request, facilityId, { form: "wa" });
    const baseName = `Bay ${faker.string.alpha(6)}`;
    const names = [1, 2, 3].map((number) => `${baseName} ${number}`);
    const sheet = addSheet(page);
    const bedNumber = (number: number) =>
      sheet.getByRole("textbox", {
        name: new RegExp(`^Bed Number ${number}\\b`),
      });

    await test.step("Set up three beds", async () => {
      await openLocationSettings(page, facilityId, parent);
      await page.getByRole("button", { name: "Add Location" }).click();
      await sheet.getByRole("combobox", { name: "Location Form" }).click();
      await page.getByRole("option", { name: "Bed", exact: true }).click();
      await sheet
        .getByRole("checkbox", { name: "Create Multiple Beds" })
        .click();
      await sheet.getByRole("combobox", { name: "Number of beds" }).click();
      await page.getByRole("option", { name: "3 Beds", exact: true }).click();
      await sheet.getByRole("textbox", { name: "Name" }).fill(baseName);
    });

    await test.step("Preview Bed Names lists the default names", async () => {
      await expect(sheet.getByText("Preview Bed Names")).toBeVisible();
      for (const name of names) {
        await expect(sheet.getByText(name, { exact: true })).toBeVisible();
      }
    });

    await test.step("Reset to Default undoes a customized name", async () => {
      await sheet
        .getByRole("checkbox", { name: "Customize individual bed names" })
        .click();
      await expect(
        sheet.getByRole("heading", { name: "Individual Bed Names" }),
      ).toBeVisible();
      await expect(sheet.getByText("Preview Bed Names")).toHaveCount(0);
      await expect(bedNumber(1)).toHaveValue(names[0]);
      await bedNumber(1).fill(`ICU ${faker.string.alpha(5)}`);
      await sheet.getByRole("button", { name: "Reset to Default" }).click();
      for (const [index, name] of names.entries()) {
        await expect(bedNumber(index + 1)).toHaveValue(name);
      }
    });

    await test.step("Create adds three beds, not shown in the tree", async () => {
      await sheet.getByRole("button", { name: "Create", exact: true }).click();
      await expectToast(page, "3 Beds created successfully");
      await expect(sheet).toBeHidden();
      await expect(page.getByText("Beds · 3")).toBeVisible();
      await expect(bedNames(page)).toHaveText(names);
      for (const name of names) {
        await expect(bedGridTile(page, name)).toContainText("Unoccupied");
        await expect(locationTree(page).getByText(name)).toHaveCount(0);
      }
      expect(await savedChildNames(facilityId, parent.id, "instance")).toEqual(
        names,
      );
    });

    await test.step("The bed board shows the three beds as Free", async () => {
      await openBedBoard(page, facilityId, parent);
      await expect(bedChip(page, "All 3")).toBeVisible();
      await expect(bedChip(page, "Free 3")).toBeVisible();
      for (const name of names) {
        const tile = bedBoardTile(page, name);
        await expect(tile).toHaveAttribute("data-state", "free");
        await expect(tile.getByText("Free", { exact: true })).toBeVisible();
      }
    });
  });
});
